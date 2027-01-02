import assert from "node:assert/strict";
import test from "node:test";
import { companyVerdict, noticeConditions } from "./company-verdict.ts";
import { matchProgram } from "./matching.ts";
import { customerEntityMatchProfile } from "./profiles.ts";

const 모름 = { repYouth: null, priorBenefits: null, makeTypes: null, exportUsd: null, unwantedSupport: null };
const f = (value, evidence = "", confidence = "clear") => ({ value, evidence, confidence });
const 판정 = (회사, 조건, rules) => companyVerdict({ ...모름, ...회사 }, noticeConditions(조건, rules));
const 청년 = (evidence, confidence) => ({ rep_youth_required: f(true, evidence, confidence) });

test("청년 필수가 분명하고 만 39세 기준이면 청년이 아닌 대표만 제외한다", () => {
  for (const 문장 of ["대표자가 만 39세 이하인 청년창업기업", "만 18세 이상 ~ 만 40세 미만", "19세 이상 39세 이하 청년"]) {
    assert.equal(판정({ repYouth: "no" }, 청년(문장)).mismatches.length, 1, 문장);
    assert.deepEqual(판정({ repYouth: "all" }, 청년(문장)).positives, ["확인된 청년 대표 요건 일치"]);
    for (const repYouth of [null, "some"]) {
      const out = 판정({ repYouth }, 청년(문장));
      assert.equal(out.mismatches.length, 0); assert.equal(out.unknowns.length, 1);
    }
  }
});

test("나이 기준이 다르거나 예외가 있거나 추출이 불확실하면 제외하지 않고 확인으로 남긴다", () => {
  for (const [문장, 확신] of [
    ["청년(18세~45세)"], ["만 19세 ~ 34세 청년(군 복무기간 합산 시 만 39세까지 가능)"],
    ["만 39세 이하 창업자 / 모집규모 30% 이내 나이 제한 없이 지원 가능"],
    ["39세 이하 예비창업자 또는 로컬 관심자"], ["1987년 이후 출생자"], ["대표자가 만 39세 이하", "likely"], [""],
  ]) for (const repYouth of ["no", "all"]) {
    const out = 판정({ repYouth }, 청년(문장, 확신));
    assert.deepEqual([out.mismatches.length, out.unknowns.length, out.positives.length], [0, 1, 0], `${repYouth} ${문장}`);
  }
  assert.deepEqual(판정({ repYouth: "no" }, { rep_youth_required: f(false) }).unknowns, []);
});

test("지원이 전부 원하지 않는 종류일 때만 제외한다", () => {
  const 융자 = { unwantedSupport: ["융자"] };
  assert.deepEqual(판정(융자, { support_type: f("융자") }).mismatches, ["원하지 않는 지원: 융자"]);
  const 섞임 = 판정(융자, { support_type: f("보조금; 융자") });
  assert.equal(섞임.mismatches.length, 0); assert.equal(섞임.unknowns.length, 1);
  assert.equal(판정({}, { support_type: f("융자") }).mismatches.length, 0);
  // 공동개발처럼 모르는 말이 섞이면 제외하지 않는다.
  assert.equal(판정({ unwantedSupport: ["교육"] }, { support_type: f("교육; 공동개발") }).mismatches.length, 0);
  assert.equal(판정({ unwantedSupport: ["연구개발"] }, { support_type: f("보조금(연구개발비 지원)") }).mismatches.length, 1);
});

test("받은 지원사업은 제외하지 않고, 공고에 이름이 있는 사업을 앞에 보여 준다", () => {
  const 조건 = { prior_benefit_excluded: f(["지자체 전시회 지원", "수출바우처 협약 미종료 기업"]) };
  const 줄 = (name, status, ends_on = null) => ({ name, status, ends_on, detail: null });
  const out = 판정({ priorBenefits: [줄("다른사업", "ongoing"), 줄("수출바우처", "ended", "2026-12-31")] }, 조건);
  assert.equal(out.mismatches.length, 0);
  assert.match(out.unknowns[0], /우리 수출바우처\(종료 2026-12-31\), 다른사업\(수행 중\) \/ 공고 「수출바우처/);
  assert.deepEqual(판정({ priorBenefits: [] }, 조건).unknowns, [], "받은 적 없음을 확인한 회사에는 묻지 않는다");
  assert.match(판정({}, 조건).unknowns[0], /적혀 있지 않음/);
  // 명의 제한은 중복 수혜가 아니다.
  assert.deepEqual(판정({}, null, ["대표자가 같은 다수 기업은 1개 기업만 신청 가능"]).unknowns, []);
});

test("수출·제조 조건은 확인할 것으로만 남긴다", () => {
  assert.match(판정({ exportUsd: 0 }, { other_requirements: f(["최근 3년 수출실적 제출 필수"]) }).unknowns[0], /작년 수출액 0달러/);
  assert.deepEqual(판정({}, { other_requirements: f(["수출바우처 수행기관으로 참여 중인 기업 제외"]) }).unknowns, []);
  const 유통 = { other_requirements: f(["단순 유통기업·무역상사 제외"]) };
  assert.equal(판정({ makeTypes: ["사서 판매"] }, 유통).unknowns.length, 1);
  assert.deepEqual(판정({ makeTypes: ["직접 제조"] }, 유통).unknowns, []);
});

test("판정까지 이어진다 — 저장된 칸이 실제 제외로 나온다", () => {
  const 회사 = (profile) => customerEntityMatchProfile({ id: "c", name: "가상회사", region: "부산", foundedOn: null, hasSupportHistory: false },
    { entityKey: "main", entityName: "가상회사", profile }, { targetId: "c:main", several: false });
  const 옵션 = { now: "2027-01-03T00:00:00Z", programDeadlineAt: "2027-02-01", collectorConditions: 청년("대표자가 만 39세 이하") };
  const 요건 = { evidence: null };
  assert.equal(matchProgram(요건, [회사({ rep_youth: "no" })], 옵션)[0].verdict, "mismatch");
  assert.notEqual(matchProgram(요건, [회사({ rep_youth: "이상한값" })], 옵션)[0].verdict, "mismatch");
  assert.notEqual(matchProgram(요건, [회사({})], 옵션)[0].verdict, "mismatch");
  const { collectorConditions: _, ...없음 } = 옵션; void _;
  assert.notEqual(matchProgram(요건, [회사({ rep_youth: "no" })], 없음)[0].verdict, "mismatch");
});
