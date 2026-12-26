import assert from "node:assert/strict";
import test from "node:test";
import {
  applyConsistencyFixes, CONSISTENCY_KINDS, CONSISTENCY_SCHEMA, consistencyPrompt, consistencyTimeout, parseConsistencyReply, readConsistencyText, remainingFindings, termsOutsidePolicy, unsupportedNumbers,
} from "./consistency-check.ts";
import { contactSectionHtml } from "./category-writing.ts";
import { insertSentenceBreaks } from "./sentence-breaks-html.ts";
import { editorialPublicationIssues } from "./editorial-policy.ts";

// 2026-12-25 첫 글에서 실제로 틀렸던 문장들입니다.
const WRONG_FAQ = "과거 폐업 이력이 있더라도 공고일 기준 사업자가 없고 <strong>동종 업종 여부</strong>와 폐업 유예기간 조건을 충족하면 지원 자격을 인정받을 수 있습니다.";
const RIGHT_FAQ = "폐업 이력만으로 탈락이 정해지지는 않습니다. 다만 공고일 기준으로 <strong>지금 운영하는 사업자</strong>가 있어야 합니다.";
const CONTACT = insertSentenceBreaks(contactSectionHtml("notice", { channel: "consulting", key: "2026-12-25-consult-fri" }));
const draft = {
  title: "초기창업패키지 2027, 1월 공고 전에 준비할 것",
  summary: "사업자등록일 3년 이내 자격을 확인합니다.",
  bodyHtml: `<h2>자격</h2><p>사업자등록이 전혀 없는 예비창업자는 지원할 수 없습니다.</p><ul><li><strong>기본 서류 발급</strong>: 국세 및 지방세 납세증명서 사전 준비</li></ul>${CONTACT}`,
  faq: [{ question: "과거에 폐업한 이력이 있으면 지원 자격에서 탈락하나요?", answer: WRONG_FAQ }],
  writingVersion: 2,
};
const finding = (quote, fix, kind = "contradiction") => ({ kind, quote, fix, why: "본문과 다릅니다." });

test("첫 글의 틀린 FAQ 답을 바꿔 넣고, 문체 검사도 그대로 통과한다", () => {
  const result = applyConsistencyFixes(draft, [finding(WRONG_FAQ, RIGHT_FAQ, "other_program")], "");
  assert.equal(result.fixed.length, 1);
  assert.equal(result.draft.faq[0].answer, RIGHT_FAQ);
  assert.equal(draft.faq[0].answer, WRONG_FAQ, "원래 글은 건드리지 않는다");
  assert.deepEqual(editorialPublicationIssues("informational", result.draft), []);
});

test("자료에 없는 숫자가 든 문장은 넣지 않고 사람에게 넘긴다", () => {
  const quote = "사업자등록이 전혀 없는 예비창업자는 지원할 수 없습니다.";
  const fix = "선정 규모는 520개사입니다.";
  assert.equal(applyConsistencyFixes(draft, [finding(quote, fix)], "").open.length, 1);
  assert.equal(applyConsistencyFixes(draft, [finding(quote, fix)], "보도 기준 520개사").fixed.length, 1);
});

test("여러 번 나오거나, 태그가 깨지거나, 고칠 말이 없으면 바꾸지 않는다", () => {
  const twice = { ...draft, bodyHtml: "<p>사업자가 있어야 합니다.</p><p>사업자가 있어야 합니다.</p>" };
  for (const [target, item] of [
    [twice, finding("사업자가 있어야 합니다.", "사업자등록이 있어야 합니다.")],
    [draft, finding("예비창업자는 지원할 수 없습니다.", "예비창업자는</p><p>지원할 수 없습니다.")],
    [draft, finding("기본 서류 발급</strong>: 국세 및 지방세", "기본 서류 발급: 국세")],
    [draft, finding("예비창업자는 지원할 수 없습니다.", "")],
  ]) {
    const result = applyConsistencyFixes(target, [item], "");
    assert.equal(result.open.length, 1);
    assert.equal(result.draft.bodyHtml, target.bodyHtml);
  }
});

test("AI 가 잘못 옮긴 문장은 인용만 지우고 지적은 남긴다", () => {
  const result = applyConsistencyFixes(draft, [finding("글에 없는 문장입니다.", "고친 문장입니다.")], "");
  assert.equal(result.open[0].quote, "");
  assert.equal(remainingFindings({ open: result.open }, draft).length, 1);
});

test("문장 하나가 문체 검사에 걸려도 나머지는 고친다", () => {
  const result = applyConsistencyFixes(draft, [
    finding("예비창업자는 지원할 수 없습니다.", "나쁜 문장입니다."),
    finding(WRONG_FAQ, RIGHT_FAQ),
  ], "", (next) => !next.bodyHtml.includes("나쁜 문장"));
  assert.deepEqual([result.fixed.length, result.open.length], [1, 1]);
  assert.ok(!result.draft.bodyHtml.includes("나쁜 문장"));
});

test("코드가 붙인 상담 안내는 보내지도 고치지도 않는다", () => {
  assert.ok(CONTACT.includes("pf.kakao.com"));
  const prompt = consistencyPrompt({ draft, facts: "", today: "2026-12-26" });
  assert.ok(!prompt.includes("pf.kakao.com"));
  assert.ok(prompt.includes("납세증명서 사전 준비"));
  const result = applyConsistencyFixes(draft, [finding("있는 것만 보내 주세요.", "모두 보내 주세요.")], "");
  assert.equal(result.fixed.length, 0);
  const short = insertSentenceBreaks(contactSectionHtml("document", { channel: "consulting", key: "2026-12-25-consult-fri" }));
  assert.ok(!consistencyPrompt({ draft: { ...draft, bodyHtml: `<p>본문입니다.</p>${short}` }, facts: "", today: "" }).includes("pf.kakao.com"));
});

test("이상한 답은 버리고, 찾은 것이 없다는 답과 구별한다", () => {
  assert.equal(parseConsistencyReply({}), null);
  assert.deepEqual(parseConsistencyReply({ findings: [] }), []);
  assert.equal(parseConsistencyReply({ findings: [
    { kind: "toString", quote: "a", fix: "", why: "b" }, null, { kind: "timing", quote: "a", fix: "b", why: "c" },
  ] }).length, 1);
});

test("시간이 모자라면 부르지 않고, 남은 시간을 넘겨 기다리지 않는다", () => {
  assert.equal(consistencyTimeout(10_000, 0), 0);
  assert.equal(consistencyTimeout(40_000, 0), 40_000);
  assert.equal(consistencyTimeout(240_000, 0), 60_000);
});

test("사람이 고친 것은 화면에서 빠진다", () => {
  const open = [finding(WRONG_FAQ, RIGHT_FAQ), finding("예비창업자는 지원할 수 없습니다.", "예비창업자는 지원할 수 없습니다. 모두의 창업을 보세요.", "missing")];
  assert.equal(remainingFindings({ open }, draft).length, 2);
  const edited = {
    bodyHtml: draft.bodyHtml.replace("예비창업자는 지원할 수 없습니다.", "예비창업자는 지원할 수 없습니다.<br /><br />모두의 창업을 보세요."),
    faq: [{ question: "", answer: RIGHT_FAQ }],
  };
  assert.equal(remainingFindings({ open }, edited).length, 0);
});

test("목록만 보낸 답과 울타리를 두른 답도 읽고, 잘린 답은 읽지 못했다고 한다", () => {
  const item = finding(WRONG_FAQ, RIGHT_FAQ);
  assert.equal(readConsistencyText(JSON.stringify([item])).length, 1);
  assert.equal(readConsistencyText("```json\n" + JSON.stringify({ findings: [item] }) + "\n```").length, 1);
  assert.deepEqual(readConsistencyText("[]"), []);
  assert.equal(readConsistencyText('{"findings":[{"kind":"tim'), null);
});

test("설계도의 종류와 칸은 판정이 받는 것과 같다", () => {
  const { items } = CONSISTENCY_SCHEMA.properties.findings;
  assert.deepEqual(items.properties.kind.enum, Object.keys(CONSISTENCY_KINDS));
  assert.deepEqual(items.required, ["kind", "quote", "fix", "why"]);
});

test("자료에 없는 숫자를 문장과 함께 짚어 주고, 있는 숫자·연도·그림 속 숫자는 뺀다", () => {
  const target = {
    ...draft, summary: "", faq: [],
    bodyHtml: "<ul><li><strong>이탈 분류</strong>: 전체 중 80%가 떠난 곳을 봅니다.</li></ul><p>2027년 예산은 5조 2,506억 원입니다. 최소 6개월을 버팁니다.</p><svg viewBox=\"0 0 9 9\"><text>70%</text></svg>",
  };
  const found = unsupportedNumbers(target, "예산 5조 2506억 원");
  assert.deepEqual(found.map((item) => item.value), ["80%", "6개월"]);
  assert.equal(found[0].sentence, "이탈 분류: 전체 중 80%가 떠난 곳을 봅니다.");
  assert.match(consistencyPrompt({ draft: target, facts: "", today: "" }), /자료에서 찾지 못한 숫자[\s\S]*80%/);
  assert.doesNotMatch(consistencyPrompt({ draft: { ...draft, bodyHtml: "<p>숫자가 없습니다.</p>", summary: "", faq: [] }, facts: "", today: "" }), /자료에서 찾지 못한 숫자/);
});

test("확인 못 했거나 글과 다르다고 적힌 숫자는 근거로 치지 않는다", () => {
  const target = { ...draft, summary: "", faq: [], bodyHtml: "<p>7일 안이 아니라 30개월 안에 냅니다. 3명이 필요합니다.</p>" };
  const facts = "[공식 확인 완료]\n- 3명 이상\n[글과 다른 내용]\n- 30개월 / 12개월\n**[공식자료 미확인 · 본문 제외]**\n- 30개월\n[처음 조사]\n- 5명";
  assert.deepEqual(unsupportedNumbers(target, facts).map((item) => item.value), ["30개월"]);
});

test("소식지와 다른 대출 조건은 조사 결과에 있어도 공고와 대조하라고 짚는다", () => {
  const target = { ...draft, summary: "", faq: [], bodyHtml: "<p>업력 3년 미만이면 1억 원까지 됩니다.</p><p>연 2.5% 고정금리입니다. 서류는 3건입니다.</p>" };
  const found = termsOutsidePolicy(target, "청년전용창업자금 (만 39세 이하, 7년 미만) 운전 2억, 시설 10억 2.5% 고정");
  assert.deepEqual(found.map((item) => item.sentence), ["업력 3년 미만이면 1억 원까지 됩니다."]);
});
