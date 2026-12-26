import assert from "node:assert/strict";
import test from "node:test";
import { SCREENING_RULE, UNVERIFIED_MARK, unsupportedPremisePrompt, unsupportedScreening, withoutUnverifiedMark } from "./screening-claims.ts";
import { consistencyPrompt } from "./consistency-check.ts";
import { writingRulesPrompt } from "./category-writing.ts";
import { knowledgeTextForWriting } from "../columns/verification.ts";

// 2026-12-27 시험 칼럼에서 실제로 나온 문장들입니다.
const PT = "멘토링 및 PT 발표 심사: 심사위원 앞에서 사업 아이템의 기술성을 발표합니다.";
const HOURS = "월 60시간 이상 근무 단시간 근로자를 채용하여 고용 가점 기준을 충족하세요.";
const NOTICE = "[청년전용창업자금(운전)] 현장점검 및 청년창업지원 심의위원회를 통해 선정";
const labels = (sentences, facts) => unsupportedScreening(sentences, facts).map((item) => item.label);

test("공고에 없는 심사 방식과 가점, 근무 시간을 잡는다", () => {
  assert.deepEqual(labels([PT, HOURS], NOTICE), ["발표(PT) 심사", "멘토링", "가점·감점", "월60시간"]);
  assert.deepEqual(labels(["현장 점검과 심의위원회를 거칩니다."], NOTICE), []);
});

test("「확인 못 함」 칸에 적힌 것은 근거로 치지 않는다", () => {
  const facts = "[공식 확인 완료]\n- 한도 2억 원\n[공식자료 미확인 · 본문 제외]\n- 멘토링 PT 심사, 고용 가점, 월 60시간";
  assert.equal(labels([PT, HOURS], facts).length, 4);
  assert.deepEqual(labels([PT, HOURS], "[공식 확인 완료]\n- PT 발표와 멘토링, 고용 가점은 월 60 시간 기준"), []);
});

test("비슷하게 생긴 다른 말은 잡지 않는다", () => {
  assert.deepEqual(labels(["평가점수를 봅니다.", "추가점검이 필요합니다.", "PPT와 ChatGPT를 씁니다.", "국가점유율입니다."], ""), []);
});

test("질문이 확인되지 않은 심사를 전제로 하면 쓰기 전에 알린다", () => {
  assert.match(unsupportedPremisePrompt(["멘토링과 PT 심사에서는 무엇을 묻나요?"], NOTICE), /발표\(PT\) 심사, 멘토링/);
  assert.equal(unsupportedPremisePrompt(["한도는 얼마인가요?"], NOTICE), "");
});

test("앞뒤 확인에 공식 자료를 줄 때만 심사 방식을 본다", () => {
  const draft = { title: "제목", summary: "", bodyHtml: `<p>${PT}</p>`, faq: [] };
  assert.match(consistencyPrompt({ draft, facts: PT, official: NOTICE, today: "" }), /공식 자료에서 찾지 못한 심사 방식/);
  assert.doesNotMatch(consistencyPrompt({ draft, facts: PT, today: "" }), /공식 자료에서 찾지 못한 심사 방식/);
});

test("확인 전 노하우는 표시를 달아 넘기고, 글에는 표시를 남기지 않는다", () => {
  const text = knowledgeTextForWriting(`${HOURS} [발행 전 공식 확인 필요]\n[익명화 필요: 고객사명]`);
  assert.equal(text, `${HOURS} ${UNVERIFIED_MARK}`);
  assert.equal(withoutUnverifiedMark(text), HOURS);
  assert.ok(knowledgeTextForWriting("[공식 확인 필요: 지원금액]").includes("지원금액"));
});

test("지원사업·정책자금 글에만 심사 규칙을 붙인다", () => {
  assert.ok(writingRulesPrompt({ key: "fund", category: "정책자금" }).includes(SCREENING_RULE));
  assert.ok(!writingRulesPrompt({ key: "ir", category: "IR·피치덱" }).includes(SCREENING_RULE));
});
