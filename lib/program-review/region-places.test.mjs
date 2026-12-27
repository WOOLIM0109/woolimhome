import assert from "node:assert/strict";
import test from "node:test";
import { resolvePlace, titlePlace } from "./region-places.ts";
import { matchProgram } from "./matching.ts";

// 지역 2차 (2026-12-28). 예시는 12-24 판정에서 '확인 필요' 나 '조건부 후보' 로 남았던 실제 공고 문장이다.

test("시·도, 시·군·구, 권역을 시·도로 읽는다", () => {
  assert.deepEqual(resolvePlace("부산"), { provinces: ["부산"], district: null });
  assert.deepEqual(resolvePlace("부산광역시 기장군"), { provinces: ["부산"], district: "기장군" });
  assert.deepEqual(resolvePlace("칠곡군"), { provinces: ["경북"], district: "칠곡군" });
  assert.deepEqual(resolvePlace("부천"), { provinces: ["경기"], district: "부천시" });
  assert.deepEqual(resolvePlace("경북 포항"), { provinces: ["경북"], district: "포항시" });
  assert.deepEqual(resolvePlace("안성시"), { provinces: ["경기"], district: "안성시" });
  assert.deepEqual(resolvePlace("칠곡군 내"), { provinces: ["경북"], district: "칠곡군" });
  assert.deepEqual(resolvePlace("대구 서구"), { provinces: ["대구"], district: "서구" });
  assert.deepEqual(resolvePlace("영남권"), { provinces: ["부산", "대구", "울산", "경북", "경남"], district: null });
  assert.equal(resolvePlace("비수도권(서울·인천·경기·해외 제외)").provinces.includes("부산"), true);
  assert.equal(resolvePlace("비수도권(서울·인천·경기·해외 제외)").provinces.includes("경기"), false);
  assert.deepEqual(resolvePlace("전남광주통합특별시"), { provinces: ["전남", "광주"], district: null });
  assert.equal(resolvePlace("전국"), "nationwide");
  assert.equal(resolvePlace("관내"), "relative");
  assert.equal(resolvePlace("道 내"), "relative");
  assert.equal(resolvePlace("우리 구"), "relative");
});

test("여러 곳에 있는 이름과 보통 말은 지역으로 읽지 않는다", () => {
  for (const value of ["동구", "서구", "고성군", "강서구", "광주시", "인구감소 관심지역(18개소)",
    "식품융합클러스터 조성사업 수행 권역", "부여 대상", "부산 해운대구 우동 1번지", "경기도 부산"]) {
    assert.equal(resolvePlace(value), null, value);
  }
  // 시·도가 같이 적혀 있으면 겹치는 이름도 쓴다
  assert.deepEqual(resolvePlace("경남 고성군"), { provinces: ["경남"], district: "고성군" });
  assert.equal(resolvePlace("부산 칠곡군"), null);
});

test("제목 앞 [지역]만 쓰고, 기관 이름 괄호는 쓰지 않는다", () => {
  assert.deepEqual(titlePlace("[경기] 용인시 2026년 공공조달 멘토링 지원 참여기업 모집 공고"), { provinces: ["경기"], district: "용인시" });
  assert.deepEqual(titlePlace("[경기] 2026년 2차 중소기업육성자금 융자지원계획 변경"), { provinces: ["경기"], district: null });
  assert.deepEqual(titlePlace("[대구ㆍ경북] 2026년 사회적가치형 청년 일경험 지원사업"), { provinces: ["대구", "경북"], district: null });
  assert.deepEqual(titlePlace("[전남광주] 강진군 2026년 신중년 희망 일자리장려금"), { provinces: ["전남", "광주"], district: "강진군" });
  assert.deepEqual(titlePlace("[경기북부]2026년 제조DX멘토단 활용지원"), { provinces: ["경기"], district: null });
  assert.deepEqual(titlePlace("[부산] 동구 2026년 사회적경제기업 판로지원"), { provinces: ["부산"], district: "동구" });
  for (const title of ["[LH한국토지주택공사] 판교제2테크노밸리 기업지원허브", "[대전창조경제혁신센터] 2026년 웰컴 스테이",
    "[투자] 「B.Startup PIE 배치 프로그램」", "2026년 충북 IP 디딤돌 프로그램", "[포항] 2026년 제조DX멘토단", null]) {
    assert.equal(titlePlace(title), null, String(title));
  }
});

// ── 판정 ────────────────────────────────────────────────────────────
const NOW = "2026-10-21T09:00:00+09:00";
function requirements(regions, evidence, changes = {}) {
  const value = {
    regions, target_types: ["중소기업"], business_age: null, size: null, industries_included: null,
    industries_excluded: null, required_certifications: null, bonus_points: null, support_amount_text: null,
    self_pay_text: null, deadline_at: "2026-11-20T18:00:00+09:00", submission_documents: null, evaluation: null,
    contact: null, ...changes,
  };
  const ev = { "target_types.0": "[source:0:detail para.1] 중소기업", deadline_at: "[source:0:detail para.1] 마감" };
  (regions ?? []).forEach((_, index) => { ev[`regions.${index}`] = `[source:0:detail para.2] ${evidence}`; });
  return { ...value, evidence: ev };
}
const busan = { targetKind: "customer", targetId: "c1", targetName: "부산 회사", region: "부산광역시 해운대구",
  foundedOn: "2020-10-21", businessType: "중소기업", industries: ["디자인업"], employees: 3, revenueKrw: 30_000_000,
  certifications: [], hasSupportHistory: false, missingFields: [] };
const gyeonggi = { ...busan, targetId: "c2", targetName: "경기 회사", region: "경기도 부천시" };
const judge = (req, options = {}, targets = [busan, gyeonggi]) => matchProgram(req, targets, { now: NOW, ...options });

test("① 위치 문구가 있으면 다른 시·도 공고는 제외한다", () => {
  for (const sentence of ["☞ 경기도 소재 중소기업", "사업자등록증 상 사업장 소재지가 경기도인 소상공인",
    "필요기술 발굴을 희망하는 경기도내 창업 7년 이내 창업기업"]) {
    const [b, g] = judge(requirements(["경기"], sentence));
    assert.equal(b.verdict, "mismatch", sentence);
    assert.ok(b.reasons.includes("원문의 명시된 소재지 제한과 확인된 대상 지역 불일치"));
    assert.ok(g.reasons.includes("확인된 지역 일치: 경기"), sentence);
  }
});

test("① 위치 문구가 없거나 예외 문구가 있으면 예전처럼 확인 필요", () => {
  for (const [regions, sentence] of [[["경기"], "경기도"], [["충북"], "입주개시일 이후 3개월 이내에 충북으로 사업장(본사, 지사·공장)을 둘 것"],
    [["울산"], "※ 울산 외 소재 기업은 울산 이전계획 입증서류 제출 시 신청 가능"],
    [["경남 양산시"], "◇ 센터주소 : 경남 양산시 주남로 288 영산대학교 그린창업보육센터"]]) {
    // 지역 모르는 대상을 같이 둔다 — 대상 전원이 다른 지역이면 예전 규칙이 따로 제외한다.
    const [b] = judge(requirements(regions, sentence), {}, [busan, { ...busan, targetId: "c3", region: null }]);
    assert.notEqual(b.verdict, "mismatch", sentence);
  }
});

test("② 시·군·구 공고 — 다른 시·도면 제외, 같은 시·도의 다른 구는 확인 필요, 같은 구면 일치", () => {
  const [b1, g1] = judge(requirements(["부천"], "지원대상: 부천소재 금형분야 중소기업(본사 또는 공장)"));
  assert.equal(b1.verdict, "mismatch");
  assert.ok(g1.reasons.includes("확인된 지역 일치: 경기"));
  const [b2] = judge(requirements(["동구"], "공고일 기준 동구에 본점 또는 사업장이 있는 사회적경제기업"),
    { programTitle: "[부산] 동구 2026년 사회적경제기업 판로지원 사업" });
  assert.notEqual(b2.verdict, "mismatch");
  const [b3] = judge(requirements(["부산 동구"], "공고일 기준 동구에 본점 또는 사업장이 있는 사회적경제기업"));
  assert.ok(b3.reasons.includes("구·군 단위 지역 요건 확인 필요: 동구"));
  const [b4] = judge(requirements(["해운대구"], "해운대구 소재 소상공인"));
  assert.ok(b4.reasons.includes("확인된 지역 일치: 부산"));
  const [b6] = judge(requirements(["기장군", "부산광역시"], "주소지가 기장군에 있는 어선어업자 ‖ 부산광역시 기장군 수산자원연구센터 공고"));
  assert.ok(b6.reasons.includes("구·군 단위 지역 요건 확인 필요: 기장군"));
  // 회사 구·군을 모르면 구·군 공고는 일치로 보지 않는다
  const [b7] = judge(requirements(["기장군", "부산광역시"], "주소지가 기장군에 있는 어선어업자"), {}, [{ ...busan, region: "부산광역시" }]);
  assert.ok(b7.reasons.includes("구·군 단위 지역 요건 확인 필요: 기장군"));
  const [b5] = judge(requirements(["영남권"], "지원대상 : 영남권 내 소공인"));
  assert.ok(b5.reasons.includes("확인된 지역 일치: 부산"));
});

test("② '관내' 는 제목의 [지역]으로 정한다", () => {
  const [b, g] = judge(requirements(["관내"], "라. 지원대상 : 관내 농업인"),
    { programTitle: "[경기] 남양주시 2026년 하반기 영농부산물 안전처리 지원" });
  assert.equal(b.verdict, "mismatch");
  assert.ok(g.reasons.includes("구·군 단위 지역 요건 확인 필요: 남양주시"));
  const [unknownTitle] = judge(requirements(["관내"], "관내 농업인"), { programTitle: "영농부산물 안전처리 지원" });
  assert.ok(unknownTitle.reasons.includes("지역 세부 요건 또는 대상 지역 정보 부족"));
});

test("③ 지역 문장을 못 뽑은 공고는 제목의 [지역]으로 가린다", () => {
  const none = requirements(null, "");
  const [b, g] = judge(none, { programTitle: "[경기] 2026년 2차 중소기업육성자금 융자지원계획 변경", sourceCategory: "중앙부처" });
  assert.equal(b.verdict, "mismatch");
  assert.ok(b.reasons.includes("공고 제목의 지역 [경기]과 대상 지역 불일치"));
  assert.ok(g.reasons.includes("확인된 지역 일치: 경기"));
  // 구·군까지 적힌 제목은 같은 시·도라도 일치로 보지 않는다
  const [b2] = judge(none, { programTitle: "[부산] 영도구 2026년 소상공인 보증료 지원사업 공고" });
  assert.ok(b2.reasons.includes("구·군 단위 지역 요건 확인 필요: 영도구"));
  const [b3] = judge(none, { programTitle: "[부산ㆍ울산ㆍ경남] 2026년 부산디자이너의 날 유공 포상계획 공고" });
  assert.ok(b3.reasons.includes("확인된 지역 일치: 부산"));
  // 회사 위치를 모르면 판단하지 않는다
  const [unknown] = judge(none, { programTitle: "[경기] 용인시 공공조달 멘토링" }, [{ ...busan, region: null }]);
  assert.notEqual(unknown.verdict, "mismatch");
});

test("제목 [지역]과 지역 칸이 같으면 위치 문구 없이도 그 지자체 공고로 본다", () => {
  const [b] = judge(requirements(["경기", "안산시"], "[경기] 안산시 2027년 유기농업자재 지원사업 신청 공고"),
    { programTitle: "[경기] 안산시 2027년 유기농업자재 지원사업 신청 공고" });
  assert.equal(b.verdict, "mismatch");
});
