import assert from "node:assert/strict";
import test from "node:test";
import * as mapping from "./field-mapping.ts";

const leaves = mapping.fieldLeafIds();
const roots = mapping.fieldRootIds();

test("트리 모양이 확정판(12-22, 12-25 보탬)과 같다 (산업 12뿌리 · 지원내용 7뿌리 · 잎 66개 · 시험 문구 50개)", () => {
  assert.equal(roots.industry.length, 12);
  assert.equal(roots.support.length, 7);
  assert.equal(leaves.industry.length + leaves.support.length, 66);
  assert.equal(mapping.FIELD_TEST_CASES.length, 50);
  assert.equal(mapping.FIELD_TREE_VERSION, "2026-12-27");
});

test("시험 문구에 적힌 코드는 모두 트리에 있다 — 시험이 없는 코드를 기대하면 영원히 틀린다", () => {
  const all = new Set([...leaves.industry, ...leaves.support]);
  for (const testCase of mapping.FIELD_TEST_CASES) {
    for (const code of [...testCase.expect_industry, ...testCase.must_not]) {
      assert.ok(all.has(code) || roots.industry.includes(code), `${testCase.phrase}: ${code}`);
    }
    if (testCase.expect_root) assert.ok(roots.industry.includes(testCase.expect_root));
  }
});

test("지시문에 모든 잎·뿌리 코드와 옮길 문구 번호가 들어간다", () => {
  const prompt = mapping.fieldMappingPrompt([
    { key: "p1", kind: "program", title: "전시회 참가 모집", phrases: [{ text: "카페 설비", source: "support_fields" }] },
    { key: "c1", kind: "company", title: null, phrases: [{ text: "건축설계", source: "industries" }] },
  ]);
  for (const code of [...leaves.industry, ...leaves.support, ...roots.industry, ...roots.support]) {
    assert.ok(prompt.includes(code), code);
  }
  assert.match(prompt, /\[p1#0\].*카페 설비/);
  assert.match(prompt, /공고 p1 — 제목: 전시회 참가 모집/);
  assert.match(prompt, /\[c1#0\].*건축설계/);
  // 우리 쪽 저장 방식을 적은 규칙은 모델에게 주지 않는다
  assert.doesNotMatch(prompt, /옮기는 호출에는/);
});

test("지시문 앞부분(트리)은 대상과 상관없이 같다 — 캐시가 걸리게", () => {
  const a = mapping.fieldMappingPrompt([{ key: "a", kind: "program", title: "가", phrases: [{ text: "로봇", source: "support_fields" }] }]);
  const b = mapping.fieldMappingPrompt([{ key: "b", kind: "program", title: "나", phrases: [{ text: "식품", source: "support_fields" }] }]);
  const head = mapping.fieldMappingInstructions();
  assert.ok(a.startsWith(head) && b.startsWith(head));
});

test("같은 칸의 같은 문구는 한 번만, 빈 문구는 빼고, 공백은 하나로", () => {
  const cleaned = mapping.cleanSubject({ key: "p", kind: "program", title: "  제목  ", phrases: [
    { text: " 로봇  산업 ", source: "support_fields" }, { text: "로봇 산업", source: "support_fields" },
    { text: "로봇 산업", source: "industries_included" }, { text: "  ", source: "support_fields" },
    { text: "엉뚱한 칸", source: "nope" },
  ] });
  assert.equal(cleaned.title, "제목");
  assert.deepEqual(cleaned.phrases, [
    { text: "로봇 산업", source: "support_fields" }, { text: "로봇 산업", source: "industries_included" },
  ]);
});

test("다시 옮길지 가리는 값은 제목·문구가 바뀌면 달라지고, 공백만 다르면 같다", () => {
  const base = { key: "x", kind: "program", title: "전시회", phrases: [{ text: "주방기기", source: "support_fields" }] };
  const hash = mapping.fieldMappingInputHash(base);
  assert.equal(mapping.fieldMappingInputHash({ ...base, key: "y", phrases: [{ text: " 주방기기 ", source: "support_fields" }] }), hash);
  assert.notEqual(mapping.fieldMappingInputHash({ ...base, title: "설비 구매 지원" }), hash);
  assert.notEqual(mapping.fieldMappingInputHash({ ...base, phrases: [{ text: "주방기기", source: "industries_included" }] }), hash);
});

test("묶음은 대상 수와 문구 수 상한에서 끊기고, 문구 없는 대상은 부르지 않는다", () => {
  const many = Array.from({ length: 45 }, (_, i) => ({ key: `p${i}`, kind: "program", title: "t",
    phrases: [{ text: `문구${i}`, source: "support_fields" }] }));
  assert.deepEqual(mapping.fieldMappingBatches(many).map((batch) => batch.length), [20, 20, 5]);
  const big = { key: "big", kind: "program", title: "t", phrases: Array.from({ length: 130 }, (_, i) => ({ text: `b${i}`, source: "support_fields" })) };
  const small = { key: "s", kind: "program", title: "t", phrases: [{ text: "x", source: "support_fields" }] };
  const empty = { key: "e", kind: "program", title: "t", phrases: [] };
  assert.deepEqual(mapping.fieldMappingBatches([small, big, empty, small]).map((batch) => batch.map((s) => s.key)),
    [["s"], ["big"], ["s"]]);
});

const subjects = [
  { key: "p1", kind: "program", title: "공고", phrases: [
    { text: "수산가공식품 수출", source: "support_fields" }, { text: "소프트웨어업", source: "industries_included" },
  ] },
  { key: "c1", kind: "company", title: null, phrases: [{ text: "반도체", source: "item_not_fields" }] },
];

test("답을 칸 규칙대로 다듬는다 — 없는 코드, 칸이 허락하지 않는 가지·뿌리는 버리고 센다", () => {
  const { mapped: out, missing } = mapping.normalizeFieldMappings({ results: [
    { ref: "p1#0", industry: ["food.agri_fish", "없는.잎", "food.agri_fish"], support: ["market.export"], roots: ["food"] },
    { ref: "[p1#1]", industry: ["ai_sw.software_ict"], support: ["fund.commercialize"], roots: ["ai_sw", "fund"] },
    { ref: "c1#0", industry: ["elec.semiconductor"], support: [], roots: ["elec"] },
    { ref: "p9#0", industry: ["mfg.machinery"], support: [], roots: [] },
  ] }, subjects);
  const p1 = out.get("p1");
  assert.deepEqual(p1.phrases[0], { text: "수산가공식품 수출", source: "support_fields",
    industry: ["food.agri_fish"], support: ["market.export"], roots: ["food"] });
  // 업종 칸: 지원내용 잎과 지원내용 뿌리는 버린다. 산업 뿌리는 남는다.
  assert.deepEqual(p1.phrases[1], { text: "소프트웨어업", source: "industries_included",
    industry: ["ai_sw.software_ict"], support: [], roots: ["ai_sw"] });
  assert.equal(p1.dropped, 3);
  // '확실히 아닌 분야' 는 산업 잎만
  assert.deepEqual(out.get("c1").phrases[0].roots, []);
  assert.deepEqual(out.get("c1").phrases[0].industry, ["elec.semiconductor"]);
  assert.equal(out.get("c1").dropped, 1);
  assert.equal(p1.tree_version, "2026-12-27");
  assert.deepEqual(missing, []);
});

test("문구 하나라도 답이 빠진 대상은 옮기지 못한 것으로 — 같은 묶음의 다른 대상은 그대로 쓴다", () => {
  const { mapped, missing } = mapping.normalizeFieldMappings({ results: [
    { ref: "p1#0", industry: [], support: [], roots: [] }, { ref: "c1#0", industry: ["elec.semiconductor"], support: [], roots: [] },
  ] }, subjects);
  assert.deepEqual(missing, ["p1"]);
  assert.deepEqual([...mapped.keys()], ["c1"]);
  assert.throws(() => mapping.normalizeFieldMappings({ nope: [] }, subjects),
    (error) => error instanceof mapping.FieldMappingInvalid && error.code === "FIELD_MAPPING_SHAPE");
});

test("다시 부를 대상은 작게 묶는다", () => {
  const five = Array.from({ length: 12 }, (_, i) => ({ key: `r${i}`, kind: "program", title: "t",
    phrases: [{ text: `문구${i}`, source: "support_fields" }] }));
  assert.deepEqual(mapping.fieldMappingBatches(five, { subjects: 5, phrases: 60 }).map((batch) => batch.length), [5, 5, 2]);
});

test("시험 문구 채점: 꼭 붙을 잎 · 붙으면 안 될 잎 · 산업 잎이 없어야 할 문구 · 뿌리", () => {
  const byPhrase = (phrase) => mapping.FIELD_TEST_CASES.find((testCase) => testCase.phrase === phrase);
  const fish = byPhrase("특용작물류");
  assert.deepEqual(mapping.gradeFieldTestCase(fish, { industry: ["food.agri_fish"], roots: [] }), []);
  assert.deepEqual(mapping.gradeFieldTestCase(fish, { industry: ["food.agri_fish", "trade.logistics"], roots: [] }),
    ["붙으면 안 됨 trade.logistics"]);
  assert.deepEqual(mapping.gradeFieldTestCase(fish, { industry: [], roots: [] }), ["빠짐 food.agri_fish"]);
  const empty = mapping.FIELD_TEST_CASES.find((testCase) => testCase.no_industry);
  assert.ok(empty);
  assert.equal(mapping.gradeFieldTestCase(empty, { industry: ["mfg.machinery"], roots: [] }).length, 1);
  const bio = byPhrase("바이오·의료 분야");
  assert.deepEqual(mapping.gradeFieldTestCase(bio, { industry: [], roots: [] }), ["뿌리 빠짐 bio"]);
});

test("틀림이 확실한 짝은 AI 답과 상관없이 떼어 낸다 (hard_drops, 12-27)", () => {
  const smart = "정보통신기술(ICT)로 제품의 기획-설계-제조-판매 과정을 통합하여 제조 공정을 최적화하는 스마트공장 구축";
  const subjects = [
    { key: "p1", kind: "program", title: "경북형 스마트공장 구축 지원", phrases: [
      { text: smart, source: "support_fields" },
      { text: "스마트공장 구축 공급기업", source: "support_fields" },
      { text: "해양자원 기반 양자 소재", source: "support_fields" },
    ] },
  ];
  const { mapped } = mapping.normalizeFieldMappings({ results: [
    { ref: "p1#0", industry: ["ai_sw.software_ict", "elec.telecom_iot"], support: ["shift.smart_factory"], roots: ["mfg"] },
    { ref: "p1#1", industry: ["ai_sw.software_ict"], support: [], roots: [] },
    { ref: "p1#2", industry: ["elec.quantum", "food.agri_fish"], support: [], roots: [] },
  ] }, subjects);
  const p1 = mapped.get("p1");
  // 소프트웨어·통신만 떨어지고 지원내용·뿌리는 남는다
  assert.deepEqual(p1.phrases[0].industry, []);
  assert.deepEqual(p1.phrases[0].support, ["shift.smart_factory"]);
  assert.deepEqual(p1.phrases[0].roots, ["mfg"]);
  // 공급기업 모집은 예외
  assert.deepEqual(p1.phrases[1].industry, ["ai_sw.software_ict"]);
  assert.deepEqual(p1.phrases[2].industry, ["food.agri_fish"]);
  // 규칙으로 뗀 것은 '버린 수' 에 넣지 않는다
  assert.equal(p1.dropped, 0);
  // 띄어쓰기를 무시하고, 규칙이 없는 문구는 건드리지 않는다
  assert.ok(mapping.hardDroppedCodes("스마트공장구축 지원").has("ai_sw.software_ict"));
  assert.equal(mapping.hardDroppedCodes("AI 소프트웨어 개발").size, 0);
  assert.ok(mapping.hardDroppedCodes("바이오 CDMO").has("place.tourism"));
});

test("hard_drops 는 시험 문구가 꼭 붙어야 한다고 적은 코드를 떼지 않는다", () => {
  for (const testCase of mapping.FIELD_TEST_CASES) {
    const banned = mapping.hardDroppedCodes(testCase.phrase);
    for (const code of testCase.expect_industry) assert.ok(!banned.has(code), `${testCase.phrase}: ${code}`);
    if (testCase.expect_root) assert.ok(!banned.has(testCase.expect_root));
  }
});
