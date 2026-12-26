import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  columnIntentPlanningRules, columnWritingFrom, columnWritingIssues, columnWritingPrompt, keepsQuotes,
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
  const intentRules = columnIntentPlanningRules([{ keyword: "직접생산확인", monthlySearch: 5610 }]);
  for (const topicHint of [undefined, "나라장터 첫 등록"]) {
    assert.match(columnTopicPlanningRules({ ...base, topicHint, intentRules }), /searchKeyword[\s\S]*직접생산확인 5610/);
  }
});

test("짧은 글, FAQ 없는 글, 볼드 없는 글을 막지 않는다", () => {
  const checked = columnWritingIssues({
    chars: 1200, proseHtml: "<h2>먼저 볼 것</h2><p>거절 이유부터 확인합니다.</p>", faqs: [],
  });
  assert.deepEqual(checked, { structureIssues: [], styleIssues: [] });
});

test("끊긴 글, 상투어, 긴 문장은 그대로 잡는다", () => {
  const checked = columnWritingIssues({
    chars: 300, proseHtml: `<p>오늘날 ${"가".repeat(120)}</p>`, faqs: [],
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
