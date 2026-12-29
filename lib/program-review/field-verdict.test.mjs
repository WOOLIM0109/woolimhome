import assert from "node:assert/strict";
import test from "node:test";
import { fieldMappingInputHash, FIELD_MAPPING_PROMPT_VERSION, FIELD_TREE_VERSION } from "./field-mapping.ts";
import {
  companyFieldSubject, currentFieldMapping, fieldMappingsForRun, fieldVerdict, loadFieldMappingStore, programFieldSubject,
} from "./field-verdict.ts";
import { matchProgram } from "./matching.ts";

// 2단계 (2026-12-28): 분야 축을 트리 코드로 가린다. 규칙은 12-25 고객사별 비교표와 같다.

const phrase = (text, source, industry = [], roots = []) => ({ text, source, industry, support: [], roots });
const mapping = (...phrases) => ({ tree_version: FIELD_TREE_VERSION, prompt_version: FIELD_MAPPING_PROMPT_VERSION, phrases, dropped: 0 });

const DISPLAY = mapping(phrase("디스플레이 소재·부품·장비", "support_fields", ["elec.display"]));
const DESIGN_CO = mapping(phrase("시각디자인", "item_fields", ["knowledge.design_ad"]),
  phrase("디스플레이", "item_not_fields", ["elec.display"]));

test("산업 잎이 겹치면 일치", () => {
  const program = mapping(phrase("디자인·광고", "support_fields", ["knowledge.design_ad"]));
  assert.deepEqual(fieldVerdict(program, DESIGN_CO, true), { kind: "hit", codes: ["knowledge.design_ad"] });
});

test("공고 업종 칸의 잎도 일치에 쓴다", () => {
  const program = mapping(phrase("광고대행업", "industries_included", ["knowledge.design_ad"]));
  assert.equal(fieldVerdict(program, DESIGN_CO, false)?.kind, "hit");
});

test("분야가 자격이고 공고 잎이 회사 분야와 하나도 안 겹치면 제외", () => {
  assert.deepEqual(fieldVerdict(DISPLAY, DESIGN_CO, true), { kind: "excluded", codes: ["elec.display"] });
});

test("분야가 자격이 아니면 제외하지 않고 확인 필요", () => {
  assert.equal(fieldVerdict(DISPLAY, DESIGN_CO, false)?.kind, "check");
});

test("'안 하는 분야' 에 안 적힌 분야라도 겹치는 게 없으면 제외한다 (12-29 비교표에서 양자·백신이 통과하던 것)", () => {
  const program = mapping(phrase("디스플레이", "support_fields", ["elec.display"]),
    phrase("화장품", "support_fields", ["consumer.beauty"]));
  assert.deepEqual(fieldVerdict(program, DESIGN_CO, true), { kind: "excluded", codes: ["consumer.beauty", "elec.display"] });
  const company = mapping(phrase("시각디자인", "item_fields", ["knowledge.design_ad"]));
  assert.equal(fieldVerdict(program, company, true)?.kind, "excluded");
});

test("업종 칸의 잎도 겹치지 않으면 제외 근거다 (분야 칸이 공정 이름뿐인 백신 공고)", () => {
  const program = mapping(phrase("제조공정 최적화", "support_fields"),
    phrase("제약", "industries_included", ["bio.pharma"]));
  assert.deepEqual(fieldVerdict(program, DESIGN_CO, true), { kind: "excluded", codes: ["bio.pharma"] });
});

test("공고에 뿌리만 있어도 가린다 — 회사가 그 뿌리 안에 있으면 확인, 없으면 제외", () => {
  const program = mapping(phrase("제조 창업", "support_fields", [], ["mfg"]));
  assert.deepEqual(fieldVerdict(program, DESIGN_CO, true), { kind: "excluded", codes: ["mfg"] });
  const maker = mapping(phrase("금속가공", "item_fields", ["mfg.materials"]));
  assert.equal(fieldVerdict(program, maker, true)?.kind, "check");
});

test("양쪽이 같은 뿌리를 넓은 말로 갖고 있으면 제외하지 않는다", () => {
  const program = mapping(phrase("반도체", "support_fields", ["elec.semiconductor"]), phrase("콘텐츠", "support_fields", [], ["content"]));
  const company = mapping(phrase("로컬 콘텐츠", "item_fields", [], ["content"]));
  assert.equal(fieldVerdict(program, company, true)?.kind, "check");
});

test("공고 뿌리가 회사 잎을 품으면 제외하지 않는다", () => {
  const program = mapping(phrase("디스플레이", "support_fields", ["elec.display"]),
    phrase("지식서비스 전반", "support_fields", [], ["knowledge"]));
  assert.equal(fieldVerdict(program, DESIGN_CO, true)?.kind, "check");
});

test("회사 뿌리가 공고 잎을 품으면 제외하지 않는다", () => {
  const company = mapping(phrase("전자", "industries", [], ["elec"]), phrase("디스플레이", "item_not_fields", ["elec.display"]));
  assert.equal(fieldVerdict(DISPLAY, company, true)?.kind, "check");
});

test("'기타' 로 시작하는 분야 칸이 있으면 제외하지 않는다", () => {
  const program = mapping(phrase("디스플레이", "support_fields", ["elec.display"]), phrase("기타 신산업", "support_fields"));
  assert.equal(fieldVerdict(program, DESIGN_CO, true)?.kind, "check");
});

test("공고에 산업 잎도 뿌리도 없으면 분야로 가리지 않는다", () => {
  const program = mapping({ ...phrase("마케팅", "support_fields"), support: ["market.marketing"] });
  assert.equal(fieldVerdict(program, DESIGN_CO, true), null);
});

test("회사에 분야가 하나도 안 옮겨졌으면 정보 부족", () => {
  const company = mapping(phrase("디스플레이", "item_not_fields", ["elec.display"]));
  assert.equal(fieldVerdict(DISPLAY, company, false)?.kind, "no_company_fields");
});

// ── 저장된 결과 고르기 ─────────────────────────────────────────────

const REQ = { support_fields: ["디스플레이 소재·부품·장비"], industries_included: null };
const store = (entries) => new Map(entries);

test("지금 문구로 옮긴 결과만 쓴다 — 문구·제목이 바뀌면 쓰지 않는다", () => {
  const subject = programFieldSubject("p1", "공고 제목", REQ);
  const saved = store([["program:p1", { input_hash: fieldMappingInputHash(subject), mapping: DISPLAY }]]);
  assert.equal(currentFieldMapping(saved, "program", subject), DISPLAY);
  assert.equal(currentFieldMapping(saved, "program", programFieldSubject("p1", "바뀐 제목", REQ)), null);
  assert.equal(currentFieldMapping(saved, "program", programFieldSubject("p1", "공고 제목", { support_fields: ["반도체"] })), null);
  assert.equal(currentFieldMapping(saved, "customer", subject), null);
  assert.equal(currentFieldMapping(null, "program", subject), null);
});

const PROFILE = {
  targetKind: "customer", targetId: "c1:main", targetName: "시험 고객사", region: "부산광역시",
  foundedOn: "2020-10-21", businessType: "법인", industries: ["디자인업"], employees: 3, revenueKrw: 30_000_000,
  certifications: [], hasSupportHistory: false, missingFields: [],
  itemFields: ["시각디자인"], itemNotFields: ["디스플레이"],
};

test("회사 결과도 지금 요건으로 옮긴 것만 — 요건을 고치면 예전 방식으로 돌아간다", () => {
  const programSubject = programFieldSubject("p1", "공고", REQ);
  const saved = store([
    ["program:p1", { input_hash: fieldMappingInputHash(programSubject), mapping: DISPLAY }],
    ["customer:c1:main", { input_hash: fieldMappingInputHash(companyFieldSubject(PROFILE)), mapping: DESIGN_CO }],
  ]);
  const of = fieldMappingsForRun(saved, [PROFILE]);
  assert.equal(of("p1", "공고", REQ).company(PROFILE), DESIGN_CO);
  assert.equal(fieldMappingsForRun(saved, [{ ...PROFILE, itemFields: ["영상"] }])("p1", "공고", REQ).company(PROFILE), null);
  assert.equal(of("p2", "공고", REQ), null);
  assert.equal(fieldMappingsForRun(null, [PROFILE])("p1", "공고", REQ), null);
});

test("옮긴 결과를 쪽마다 끝까지 읽는다", async () => {
  const rows = Array.from({ length: 1001 }, (_, index) => ({
    subject_kind: "program", subject_id: `p${index}`, input_hash: "h", mapping: DISPLAY,
  }));
  const calls = [];
  const admin = { from(table) {
    assert.equal(table, "openchat_field_mappings");
    const q = { select() { return q; }, eq(key, value) { calls.push([key, value]); return q; }, order() { return q; },
      range(from, to) { return Promise.resolve({ data: rows.slice(from, to + 1), error: null }); } };
    return q;
  } };
  const loaded = await loadFieldMappingStore(admin);
  assert.equal(loaded.size, 1001);
  assert.deepEqual(calls, [["status", "mapped"], ["status", "mapped"]]);
  const failing = { from() { const q = { select: () => q, eq: () => q, order: () => q,
    range: () => Promise.resolve({ data: null, error: { message: "x" } }) }; return q; } };
  await assert.rejects(loadFieldMappingStore(failing), /옮긴 분야 조회 실패/);
});

// ── 판정에 들어간 모습 ─────────────────────────────────────────────

const NOW = "2026-10-21T09:00:00+09:00";
const quote = (text) => `[source:public-attachment p.3] ${text}`;
function requirements(changes = {}) {
  const value = {
    regions: ["전국"], target_types: ["중소기업"], business_age: null, size: null,
    industries_included: null, industries_excluded: null, required_certifications: null, bonus_points: null,
    support_amount_text: null, self_pay_text: null, deadline_at: "2026-11-20T18:00:00+09:00",
    submission_documents: null, evaluation: null, contact: null, ...changes,
  };
  const evidence = {};
  const visit = (item, path) => {
    if (item === null || item === undefined) return;
    if (typeof item === "object") for (const [key, child] of Object.entries(item)) visit(child, path ? `${path}.${key}` : key);
    else evidence[path] = quote(String(item));
  };
  visit(value, "");
  return { ...value, evidence };
}
const LGD = requirements({ support_fields: ["디스플레이 소재·부품·장비"], support_field_required: true });
const judge = (req, fieldMappings, target = PROFILE) => matchProgram(req, [target], { now: NOW, fieldMappings })[0];

test("코드가 있으면 코드로 제외하고, 잎 이름을 이유로 적는다", () => {
  const row = judge(LGD, { program: DISPLAY, company: () => DESIGN_CO });
  assert.equal(row.verdict, "mismatch");
  assert.ok(row.reasons.includes("공고 분야와 불일치: 디스플레이 (우리 사업과 무관)"));
});

test("코드로 맞으면 '확인된 분야 일치' — 전달 쪽이 분야 근거로 읽는 글자", () => {
  const program = mapping(phrase("디자인 개발", "support_fields", ["knowledge.design_ad"]));
  const row = judge(LGD, { program, company: () => DESIGN_CO });
  assert.equal(row.verdict, "candidate");
  assert.ok(row.reasons.includes("확인된 분야 일치: 디자인·광고"));
});

test("낱말은 맞지만 코드가 다르면 코드를 따른다 ('디자인' 한 낱말로 붙던 소공인 센터)", () => {
  const req = requirements({ support_fields: ["시각디자인 기반 금속가공"], support_field_required: false });
  const program = mapping(phrase("시각디자인 기반 금속가공", "support_fields", ["mfg.materials"]));
  const before = judge(req, null);
  assert.ok(before.reasons.some((reason) => reason.startsWith("확인된 분야 일치")));
  const after = judge(req, { program, company: () => DESIGN_CO });
  assert.ok(!after.reasons.some((reason) => reason.startsWith("확인된 분야 일치")));
  assert.ok(after.reasons.includes("분야 일치 여부는 정독 확인 필요: 공고 분야 소재·부품"));
});

test("분야가 자격이라는 근거가 없으면 코드로도 제외하지 않는다", () => {
  const req = structuredClone(LGD);
  delete req.evidence.support_field_required;
  assert.notEqual(judge(req, { program: DISPLAY, company: () => DESIGN_CO }).verdict, "mismatch");
  const noFieldEvidence = structuredClone(LGD);
  delete noFieldEvidence.evidence["support_fields.0"];
  assert.notEqual(judge(noFieldEvidence, { program: DISPLAY, company: () => DESIGN_CO }).verdict, "mismatch");
});

test("공고나 회사 한쪽이라도 안 옮겨졌으면 예전 낱말 맞대기", () => {
  const old = judge(LGD, null);
  assert.deepEqual(judge(LGD, { program: DISPLAY, company: () => null }), old);
  assert.deepEqual(judge(LGD, { program: null, company: () => DESIGN_CO }), old);
  assert.equal(old.verdict, "mismatch");
});

test("공고에 산업 잎이 없으면 분야 이유를 하나도 달지 않는다", () => {
  const program = mapping({ ...phrase("디스플레이 소재·부품·장비", "support_fields"), support: ["rnd.product"] });
  const row = judge(LGD, { program, company: () => DESIGN_CO });
  assert.ok(!row.reasons.some((reason) => reason.includes("분야")));
});
