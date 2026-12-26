import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  columnDeepeningGuide,
  columnExcerpt,
  wordingIssues,
  withoutQuotes,
  columnIntentPlanningRules, columnWritingFrom, columnWritingIssues, columnWritingPrompt, hardWordIssues, keepsQuotes,
  plansWithKnownKeyword,
} from "./column-writing.ts";
import { columnTopicPlanningRules, COLUMN_TOPIC_FAMILIES, parseColumnTopicPlans } from "./topic-plan.ts";

const PLAN = {
  topicFamily: "정책자금·융자·투자유치",
  primaryTopic: "정책자금 거절 뒤 다시 준비하기",
  angle: "거절 이유부터 확인",
  audience: "정책자금에서 한 번 떨어진 제조업 대표",
  workingTitle: "정책자금 거절, 다시 신청하기 전에 볼 것",
  rationale: "최근에 다루지 않음",
  searchKeyword: "정책자금거절",
  question: "정책자금에서 떨어졌는데 다시 신청할 수 있나요?",
  mustAnswer: ["거절 이유 확인하는 법", "다시 신청할 수 있는 때"],
  skip: ["자금 종류 전체 소개"],
};

test("주제 기획에서 정한 질문과 검색어로 쓴다", () => {
  const writing = columnWritingFrom(PLAN);
  assert.equal(writing.version, 2);
  assert.equal(writing.name, "정책자금");
  assert.equal(writing.keyword, "정책자금거절");
  const prompt = columnWritingPrompt(writing);
  for (const text of [PLAN.question, ...PLAN.mustAnswer, ...PLAN.skip, "정책자금거절", ...writing.order]) {
    assert.ok(prompt.includes(text), text);
  }
  assert.doesNotMatch(prompt, /3,500|3~4개/);
});

test("모든 주제군에 글 순서가 있고, 주제를 못 정해도 쓸 수 있다", () => {
  for (const topicFamily of COLUMN_TOPIC_FAMILIES) {
    assert.ok(columnWritingFrom({ ...PLAN, topicFamily }).order.length >= 4, topicFamily);
  }
  const fallback = columnWritingFrom(null);
  assert.equal(fallback.intent, null);
  assert.equal(fallback.keyword, null);
  assert.match(columnWritingPrompt(fallback), /질문에 대한 답/);
});

test("질문이 빠져 와도 주제는 살린다", () => {
  const { searchKeyword, question, mustAnswer, skip, ...old } = PLAN;
  void [searchKeyword, question, mustAnswer, skip];
  const [plan] = parseColumnTopicPlans(JSON.stringify({ candidates: [old] }));
  assert.equal(plan.primaryTopic, PLAN.primaryTopic);
  assert.equal(columnWritingFrom(plan).intent, null);
  assert.equal(columnWritingFrom({ ...plan, searchKeyword: 3 }).keyword, null);
});

test("예전 기준의 주제 지시문은 그대로다", () => {
  const base = { families: ["마케팅·영업"], recent: [], feedTitles: [] };
  const old = columnTopicPlanningRules(base);
  assert.match(old, /주제 후보 5개/);
  assert.doesNotMatch(old, /searchKeyword/);
  const intentRules = columnIntentPlanningRules([{ category: "기업인증", keyword: "직접생산확인", monthlySearch: 5610 }]);
  for (const topicHint of [undefined, "나라장터 첫 등록"]) {
    assert.match(columnTopicPlanningRules({ ...base, topicHint, intentRules }), /searchKeyword[\s\S]*- 기업인증: 직접생산확인 5610/);
  }
});

test("짧은 글, FAQ 없는 글, 볼드 없는 글을 막지 않는다", () => {
  const checked = columnWritingIssues({
    chars: 1200, proseHtml: "<h2>먼저 볼 것</h2><p>거절 이유부터 확인합니다.</p>", bodyHtml: "", faqs: [],
  });
  assert.deepEqual(checked, { structureIssues: [], styleIssues: [] });
});

test("끊긴 글, 상투어, 긴 문장은 그대로 잡는다", () => {
  const checked = columnWritingIssues({
    chars: 300, proseHtml: `<p>오늘날 ${"가".repeat(120)}</p>`, bodyHtml: "", faqs: [],
  });
  assert.equal(checked.structureIssues.length, 1);
  assert.equal(checked.styleIssues.length, 2);
});

test("앞뒤 확인은 대표의 인용문을 바꾸지 못한다", () => {
  const before = "<p>설명입니다.</p><blockquote>먼저 버릴 것을 정합니다.</blockquote>";
  assert.ok(keepsQuotes(before, before.replace("설명입니다", "고친 설명입니다")));
  assert.ok(!keepsQuotes(before, before.replace("버릴 것", "남길 것")));
});

test("앞뒤 확인 결과와 질문을 글에 남기고, FAQ 가 없으면 제목도 붙이지 않는다", () => {
  const source = readFileSync(new URL("./generate.ts", import.meta.url), "utf8");
  assert.match(source, /if \(!faqs\.length\) return "";/);
  assert.match(source, /\{ consistencyCheck \}/);
  assert.match(source, /\{ writing \}/);
  assert.ok(source.indexOf("runConsistencyCheck({") < source.indexOf("insertSentenceBreaks(generated.bodyHtml)"));
});

// 아래는 2026-12-27 첫 시험 칼럼에서 실제로 나온 문제들입니다.
test("검색어 표에 있는 말을 고른 후보를 먼저 쓴다", () => {
  const keywords = [{ category: "정책자금", keyword: "정책자금거절", monthlySearch: 100 }];
  const odd = { ...PLAN, searchKeyword: "사업전환" };
  assert.deepEqual(plansWithKnownKeyword([odd, { ...PLAN, searchKeyword: "정책자금 거절" }], keywords).length, 1);
  assert.deepEqual(plansWithKnownKeyword([odd], keywords), [odd]);
  assert.deepEqual(plansWithKnownKeyword([{ ...PLAN, searchKeyword: undefined }], keywords).length, 1);
});

test("설명 없는 어려운 말을 잡고, 인용문과 괄호 풀이는 둔다", () => {
  const [issue] = hardWordIssues("<p>피벗팅과 런웨이를 점검합니다.</p>");
  assert.match(issue, /피벗팅 → .*런웨이 → /);
  assert.deepEqual(hardWordIssues("<p>버틸 수 있는 기간(런웨이)</p><blockquote>니즈를 봅니다.</blockquote>"), []);
  assert.deepEqual(hardWordIssues("<p>피벗팅 하는 법</p>", "피벗팅"), []);
});

test("인용은 맞을 때만, 예산 이야기와 지어낸 기준 숫자는 쓰지 않게 한다", () => {
  const prompt = columnWritingPrompt(columnWritingFrom(PLAN));
  for (const text of ["인용하지 않는다", "예산 규모", "기준처럼 쓰지 않는다", "따라 할 수 있게"]) assert.ok(prompt.includes(text), text);
});

test("다시 쓸 때 꼭 답할 것마다 순서·예시·자주 틀리는 점을 채우게 한다", () => {
  const writing = columnWritingFrom(PLAN);
  const guide = columnDeepeningGuide(writing);
  for (const item of writing.intent.mustAnswer) assert.ok(guide.includes(item), item);
  assert.match(guide, /예시[\s\S]*자주 틀리는 점/);
  assert.match(columnWritingPrompt(writing), /신고 기한과 취소·제재 기준을 섞지 않는다/);
  assert.equal(hardWordIssues("<p>추징 리스크가 있습니다.</p>").length, 1);
});

// 2026-12-27 세 번째 시험 칼럼에서 나온 문장들입니다.
test("깨진 글자와 있었던 일처럼 쓴 예시, 주인 없는 인용을 잡는다", () => {
  assert.match(wordingIssues("<p>최대 2억 원까지 신청할 me 있습니다.</p>")[0], /깨진/);
  assert.match(wordingIssues("<p>이해를 돕기 위한 예시로, 산출 근거로 제출해 심사를 통과한 사례가 있습니다.</p>")[0], /예시/);
  assert.match(wordingIssues("<p>서류를 준비합니다.</p><blockquote>서류가 먼저입니다.</blockquote>")[0], /누구의 말/);
  assert.deepEqual(wordingIssues(
    "<p>울림컴퍼니 대표는 이렇게 말합니다.</p><blockquote>서류가 먼저입니다.</blockquote>"
    + "<p>예시로 직원을 뽑는다면 급여를 월별로 적습니다. 대출 vs 보조금, pdf 파일을 냅니다. 부결되는 경우가 있습니다.</p>",
  ), []);
});

test("정보형 글은 인용을 빼고, 빈 요약은 첫 문단으로 채운다", () => {
  assert.equal(withoutQuotes("<p>대표 자격을 봅니다.</p><p>울림컴퍼니 대표는 이렇게 말합니다.</p><blockquote>나</blockquote><p>다</p>"), "<p>대표 자격을 봅니다.</p><p>다</p>");
  assert.equal(withoutQuotes("<p>가</p><blockquote>나</blockquote><p>다</p>"), "<p>가</p><p>다</p>");
  assert.equal(columnExcerpt("", "<h2>답</h2><p>업력 <strong>7년 미만</strong>이면 됩니다.<br />금리는 고정입니다.</p>"), "업력 7년 미만이면 됩니다. 금리는 고정입니다.");
  assert.equal(columnExcerpt(" 요약 ", "<p>본문</p>"), "요약");
});
