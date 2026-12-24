import assert from "node:assert/strict";
import test from "node:test";
import {
  answeredKeyword, answersFirst, interviewAnswerPrompt, interviewQuestionPrompt, parseInterviewQuestions,
  pickInterviewTopics, withAnsweredKeyword, withoutAnsweredKeyword,
} from "./interview.ts";
import { starterTopics } from "./starter.ts";
import { parseKnowledgeCards, knowledgeImportPrompt } from "../columns/knowledge-import.ts";
import { relevantKnowledgeIds } from "../content-ops/knowledge-routing.ts";

const intent = { searcher: "", question: "무엇부터 쓰나요?", mustAnswer: ["첫 장"], skip: [], gap: "", titleIdea: "", topTitles: [], checkedAt: "", source: "ai", updatedBy: null };
const pick = (extra = {}) => pickInterviewTopics({ topics: starterTopics(), intents: { 사업계획서작성법: intent }, askedKeywords: [], today: "2026-12-25", ...extra });

test("곧 나갈 글을 날짜순으로 열 편 고르고, 포트폴리오 자리는 건너뛴다", () => {
  const topics = pick();
  assert.equal(topics.length, 10);
  assert.equal(topics[0].keyword, "사업계획서작성법");
  assert.equal(topics[0].intent.question, "무엇부터 쓰나요?");
  assert.ok(topics.every((topic) => topic.keyword));
});

test("이미 물은 검색어와 지난 글은 다시 묻지 않는다", () => {
  assert.notEqual(pick({ askedKeywords: ["사업계획서 작성법"] })[0].keyword, "사업계획서작성법");
  assert.ok(pick({ today: "2027-01-10" }).every((topic) => topic.date > "2027-01-10"));
  assert.equal(pick({ today: "2027-01-31" }).length, 0);
});

test("AI가 빠뜨린 글도 질문이 있고 순서가 섞이지 않는다", () => {
  const topics = pick().slice(0, 2);
  const questions = parseInterviewQuestions('```json\n{"questions":[{"number":2,"question":"언제 막혔나요?","followUps":["a","b"]}]}\n```', topics);
  assert.equal(questions[1].question, "언제 막혔나요?");
  assert.match(questions[0].question, /사업계획서작성법/);
  assert.equal(parseInterviewQuestions("깨진 답", topics).length, 2);
  assert.match(interviewQuestionPrompt(topics), /무엇부터 쓰나요\?/);
});

test("녹취록 카드는 물어본 검색어에만 이어진다", () => {
  const card = { topic: "첫 장 이야기", source_type: "interview", expertise_area: "general", raw_text: "내용" };
  const parse = (answers_keyword) => parseKnowledgeCards(JSON.stringify({ cards: [{ ...card, answers_keyword }] }), ["사업계획서작성법"])[0].topic;
  assert.equal(parse("사업계획서 작성법"), "[사업계획서작성법] 첫 장 이야기");
  assert.equal(parse("없는검색어"), "첫 장 이야기");
  assert.equal(parse(undefined), "첫 장 이야기");
  assert.match(knowledgeImportPrompt("글", ["메인비즈"]), /answers_keyword[\s\S]*메인비즈/);
  assert.doesNotMatch(knowledgeImportPrompt("글"), /answers_keyword/);
});

test("표시는 붙였다 떼도 제목이 그대로다", () => {
  const tagged = withAnsweredKeyword("제목", "IR 자료");
  assert.equal(answeredKeyword(tagged), "IR자료");
  assert.equal(withAnsweredKeyword(tagged, "피치덱"), "[피치덱] 제목");
  assert.equal(withoutAnsweredKeyword(tagged), "제목");
  assert.equal(answeredKeyword("제목"), null);
});

test("이 글에 답한 카드가 먼저 들어가고 겹치지 않는다", () => {
  assert.deepEqual(answersFirst([{ id: "a" }], [{ id: "b" }, { id: "a" }, { id: "c" }], 2).map((item) => item.id), ["a", "b"]);
  assert.equal(interviewAnswerPrompt([]), "");
  assert.match(interviewAnswerPrompt(["a"]), /먼저 쓴다/);
});

test("정보형 글에는 말이 겹치는 카드만 넘긴다", () => {
  const plan = { topicFamily: "인증", primaryTopic: "메인비즈 준비", angle: "", workingTitle: "", keyEntities: [] };
  const cards = [{ id: "x", topic: "피치덱", raw_text: "투자" }, { id: "y", topic: "메인비즈 서류", raw_text: "준비" }];
  assert.deepEqual(relevantKnowledgeIds(plan, cards, 3), ["y"]);
});
