import assert from "node:assert/strict";
import test from "node:test";
import {
  contactSectionHtml,
  defaultCategoryFor,
  isWritingPlan,
  NEW_BLOG_SLOTS,
  WRITING_RULES,
  writingPlanFrom,
  writingRuleFor,
  writingRulesPrompt,
} from "./category-writing.ts";
import { editorialPublicationIssues } from "./editorial-policy.ts";

test("확정한 카테고리 10개마다 순서와 보낼 것 3가지가 있다", () => {
  assert.equal(Object.keys(WRITING_RULES).length, 10);
  for (const rule of Object.values(WRITING_RULES)) {
    assert.ok(rule.order.length >= 3, rule.name);
    assert.equal(rule.sendItems.length, 3, rule.name);
  }
});

test("컨설팅 편성 카테고리는 이름으로 순서를 고른다", () => {
  const pick = (category) => writingRuleFor({ channel: "naver_consulting", category, keyword: "아무거나" });
  assert.equal(pick("지원사업·사업계획서"), "grant");
  assert.equal(pick("정책자금"), "fund");
  assert.equal(pick("기업인증"), "cert");
  assert.equal(pick("서류 발급·시스템"), "document");
  assert.equal(pick("공고 소식"), "notice");
});

test("디자인 편성은 검색어를 먼저 보고, 없으면 칸 이름을 본다", () => {
  const pick = (category, keyword) => writingRuleFor({ channel: "naver_design", category, keyword });
  assert.equal(pick("만드는 법·양식", "IR자료"), "ir");
  assert.equal(pick("만드는 법·양식", "피치덱"), "ir");
  assert.equal(pick("업체 찾는 키워드", "제안서디자인"), "proposal");
  assert.equal(pick("업체 찾는 키워드", "카탈로그제작"), "catalog");
  assert.equal(pick("만드는 법·양식", "회사소개서양식"), "howTo");
  assert.equal(pick("업체 찾는 키워드", "PPT제작업체"), "companyProfile");
});

test("카톡 안내는 정해진 문구와 보낼 것 3가지를 붙이고, 서류 발급 글은 한 줄로 줄인다", () => {
  const fund = contactSectionHtml("fund");
  assert.match(fund, /pf\.kakao\.com\/_xjSKdG/);
  assert.match(fund, /<li>작년 매출<\/li>/);
  assert.match(fund, /있는 것만/);
  const document = contactSectionHtml("document");
  assert.doesNotMatch(document, /<h2>/);
  assert.equal((document.match(/<p>/g) || []).length, 1);
});

test("새 기준 지시에는 분량 조건이 없고 글 순서가 들어간다", () => {
  const prompt = writingRulesPrompt({ key: "cert", category: "기업인증", keyword: "메인비즈", title: "메인비즈, 준비 기간" });
  assert.match(prompt, /메인비즈/);
  assert.match(prompt, /1\. 필요한 회사인지/);
  assert.doesNotMatch(prompt, /3,500/);
});

test("새 요일표는 컨설팅 4편, 디자인 3편이다", () => {
  assert.equal(NEW_BLOG_SLOTS.filter((slot) => slot.channel === "naver_consulting").length, 4);
  assert.equal(NEW_BLOG_SLOTS.filter((slot) => slot.channel === "naver_design").length, 3);
  assert.deepEqual(NEW_BLOG_SLOTS.filter((slot) => slot.channel === "naver_consulting").map((slot) => slot.weekday), [1, 3, 4, 5]);
  assert.deepEqual(NEW_BLOG_SLOTS.filter((slot) => slot.channel === "naver_design").map((slot) => slot.weekday), [2, 3, 4]);
});

test("편성이 없는 날 카테고리: 목요일은 정책자금·인증을 번갈아, 금요일 공고는 1~3월만", () => {
  const thu = NEW_BLOG_SLOTS.find((slot) => slot.key === "consult-thu");
  const fri = NEW_BLOG_SLOTS.find((slot) => slot.key === "consult-fri");
  assert.notEqual(defaultCategoryFor(thu, "2026-12-24"), defaultCategoryFor(thu, "2026-12-31"));
  assert.equal(defaultCategoryFor(fri, "2027-02-05"), "공고 소식");
  assert.equal(defaultCategoryFor(fri, "2026-12-25"), "지원사업·사업계획서");
});

test("작업 항목에 남긴 주문은 다시 읽어도 같은 주문으로 인정한다", () => {
  const plan = writingPlanFrom({ channel: "naver_consulting", category: "정책자금", keyword: "부산정책자금", topicId: "2027-01-21-naver_consulting" });
  assert.ok(isWritingPlan(JSON.parse(JSON.stringify(plan))));
  assert.equal(isWritingPlan({ ...plan, ruleKey: "nope" }), false);
  assert.equal(isWritingPlan(null), false);
});

test("새 기준 글은 FAQ·볼드·질문 최소 기준 없이 통과하고, 긴 문장은 여전히 막는다", () => {
  const body = "<h2>받을 수 있는지</h2><p>업력 7년 이내 중소기업이면 신청할 수 있습니다.</p>";
  assert.deepEqual(editorialPublicationIssues("informational", { bodyHtml: body, faq: [], writingVersion: 2 }), []);
  assert.ok(editorialPublicationIssues("informational", { bodyHtml: body, faq: [] }).length > 0);
  const long = `<p>${"가".repeat(120)}입니다.</p>`;
  assert.ok(editorialPublicationIssues("informational", { bodyHtml: long, faq: [], writingVersion: 2 })
    .some((issue) => issue.includes("100자")));
});
