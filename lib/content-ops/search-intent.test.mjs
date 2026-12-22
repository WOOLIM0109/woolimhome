import assert from "node:assert/strict";
import test from "node:test";
import {
  naverTopPosts,
  normalizeKeyword,
  parseSearchIntentReply,
  sanitizeSearchIntent,
  searchIntentRequestPrompt,
  searchIntentWritingPrompt,
} from "./search-intent.ts";
import { writingPlanFrom, writingPlanningRules } from "./category-writing.ts";

const meta = { source: "ai", updatedBy: null, checkedAt: "2026-12-23T00:00:00Z" };

test("AI 답에 코드 블록과 앞말이 붙어도 JSON을 꺼낸다", () => {
  const reply = '알겠습니다.\n```json\n{"question":"어디서 발급받나요?","mustAnswer":["발급 경로"]}\n```';
  assert.equal(parseSearchIntentReply(reply).question, "어디서 발급받나요?");
  assert.equal(parseSearchIntentReply("JSON 없음"), null);
});

test("질문이나 꼭 답할 것이 없으면 의도로 받지 않는다", () => {
  assert.equal(sanitizeSearchIntent({ question: "", mustAnswer: ["a"] }, meta), null);
  assert.equal(sanitizeSearchIntent({ question: "q", mustAnswer: [] }, meta), null);
  const intent = sanitizeSearchIntent({ question: " q ", mustAnswer: ["1", "2", "3", "4", "5", "6"], skip: ["a", "b", "c", "d"] }, meta);
  assert.equal(intent.question, "q");
  assert.equal(intent.mustAnswer.length, 5);
  assert.equal(intent.skip.length, 3);
});

test("12/21 네이버 상위 글을 검색어 띄어쓰기와 상관없이 찾는다", () => {
  assert.equal(normalizeKeyword("부산 정책자금"), "부산정책자금");
  assert.equal(naverTopPosts("부산 정책자금").posts.length, 5);
  assert.equal(naverTopPosts("없는검색어").posts.length, 0);
  assert.match(searchIntentRequestPrompt({ keyword: "PPT제작", channel: "naver_design", category: "업체 찾는 키워드", title: null, today: "2026-12-23" }), /1\. PPT제작업체에 맡겼는데/);
});

test("의도가 있으면 주제 고르기와 글쓰기 지시에 질문과 꼭 답할 것이 들어간다", () => {
  const intent = sanitizeSearchIntent({ question: "중소기업확인서 어디서 받나요?", mustAnswer: ["발급 경로", "자주 나는 오류"], skip: ["제도 역사"] }, meta);
  const plan = writingPlanFrom({ channel: "naver_consulting", category: "서류 발급·시스템", keyword: "중소기업확인서", intent });
  assert.match(writingPlanningRules(plan), /중소기업확인서 어디서 받나요\?/);
  const prompt = searchIntentWritingPrompt(intent);
  assert.match(prompt, /자주 나는 오류/);
  assert.match(prompt, /쓰지 않을 것.*제도 역사/);
  const without = writingPlanFrom({ channel: "naver_consulting", category: "서류 발급·시스템", keyword: "중소기업확인서" });
  assert.equal("intent" in without, false);
  assert.doesNotMatch(writingPlanningRules(without), /검색 의도/);
});
