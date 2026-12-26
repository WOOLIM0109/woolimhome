import assert from "node:assert/strict";
import test from "node:test";
import { columnTopicHint, LIMITS, parseSocialBody, socialProblem, socialPrompt, socialWarnings, sourceText } from "./rules.ts";

const source = {
  title: "청년전용창업자금, 신청 전에 볼 것", summary: "업력 7년 미만이면 됩니다.",
  bodyHtml: "<h2>한도</h2><p>운전자금은 <strong>2억 원</strong>까지입니다.<br />금리는 2.5%입니다.</p><svg><text>99%</text></svg>",
  faq: [{ question: "언제 신청하나요?", answer: "공고를 확인해 주세요." }], keyword: "청년전용창업자금", portfolio: false,
};
const insta = { cards: [{ title: "7년 미만이면 됩니다", text: "운전자금 2억 원까지" }], caption: "금리는 2.5%입니다.", hashtags: ["#정책 자금", "정책자금", ""] };

test("블로그 글을 글자로 바꾸고 그림 속 글자는 뺀다", () => {
  const text = sourceText(source);
  assert.match(text, /운전자금은 2억 원 ?까지입니다/);
  assert.match(text, /언제 신청하나요/);
  assert.ok(!text.includes("99%"));
});

test("블로그 글에 없는 숫자와 보장하는 말을 알려 주고, 있는 숫자는 두 채널 모두 그냥 둔다", () => {
  assert.deepEqual(socialWarnings(parseSocialBody("instagram", insta), source), []);
  const wrong = parseSocialBody("threads", { posts: ["업력 3년 미만만 됩니다.\n승인을 보장합니다.", "한도는 2억 원입니다."] });
  const warnings = socialWarnings(wrong, source);
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /3년/);
  assert.match(warnings[1], /보장/);
});

test("해시태그를 다듬고, 모양이 다르거나 비면 받지 않는다", () => {
  assert.deepEqual(parseSocialBody("instagram", insta).hashtags, ["정책자금"]);
  for (const [channel, value] of [["instagram", null], ["instagram", { cards: [], caption: "가" }], ["threads", { posts: [" ", 3] }], ["threads", { posts: "글" }]]) {
    assert.equal(parseSocialBody(channel, value), null);
  }
});

test("서비스 한도를 넘으면 저장하지 않는다", () => {
  assert.equal(socialProblem({ posts: ["가".repeat(LIMITS.post)] }), null);
  assert.match(socialProblem({ posts: ["나", "가".repeat(LIMITS.post + 1)] }), /2편/);
  assert.match(socialProblem({ cards: [{ title: "가", text: "" }], caption: "가".repeat(LIMITS.caption), hashtags: ["나"] }), /합쳐/);
  assert.match(socialProblem({ cards: [{ title: "가".repeat(41), text: "" }], caption: "나", hashtags: [] }), /카드 1번/);
});

test("채널에 맞는 지시와 고칠 점을 넘기고, 칼럼은 블로그와 다르게 쓰게 한다", () => {
  assert.match(socialPrompt("instagram", source), /카드 5~8장/);
  const again = socialPrompt("threads", source, { body: { posts: ["가"] }, warnings: ["숫자 확인"] });
  assert.match(again, /스레드 글[\s\S]*숫자 확인/);
  assert.match(columnTopicHint(source), /되풀이하지 않는다/);
});

test("조건이 붙은 숫자를 조건 없이 옮기면 알려 주고, 확정된 숫자는 그냥 둔다", () => {
  const blog = { ...source, faq: [], bodyHtml: "<p>예산은 469.2억 원이며 1월에 공고될 예정입니다.</p><li>사업화 자금 최대 1억 원 내외 (이전 공고 기준)</li>" };
  const check = (post) => socialWarnings({ posts: [post] }, blog);
  assert.match(check("예산은 469.2억 원입니다. 지원 금액은 최대 1억 원 내외입니다.")[0], /조건이 붙은 숫자[\s\S]*1억/);
  assert.equal(check("예산은 469.2억 원입니다. 지원 금액은 최대 1억 원 내외입니다.").length, 1);
  assert.deepEqual(check("이전 공고에서는 최대 1억 원이었습니다."), []);
  assert.match(check("서류를 미리 준비하면 합격률을 높입니다.")[0], /합격률을 높/);
});
