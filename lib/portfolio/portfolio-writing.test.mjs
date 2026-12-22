import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import ts from "typescript";
import {
  PORTFOLIO_KEYWORDS,
  portfolioKeywordFor,
  portfolioWritingFrom,
  portfolioWritingPrompt,
  portfolioContactSection,
} from "../content-ops/portfolio-writing-rules.ts";
import { naverTopPosts } from "../content-ops/search-intent.ts";

test("문서 종류로 12/21에 검증한 검색어를 고른다", () => {
  assert.equal(portfolioKeywordFor("IR 피치덱"), "피치덱");
  assert.equal(portfolioKeywordFor("투자유치 IR 자료"), "IR자료");
  assert.equal(portfolioKeywordFor("입점 제안서"), "입점제안서");
  assert.equal(portfolioKeywordFor("회사소개서"), "회사소개서제작");
  assert.equal(portfolioKeywordFor("제품 카탈로그"), "카탈로그제작");
  assert.equal(portfolioKeywordFor("비즈니스 문서", ["2027 사업계획", "시장 분석"]), "사업계획서PPT");
  assert.equal(portfolioKeywordFor("비즈니스 문서"), "PPT디자인");
  // 고르는 검색어는 모두 12/21 네이버 상위 글을 모아 둔 검증 목록 안에 있다
  for (const keyword of PORTFOLIO_KEYWORDS) assert.ok(naverTopPosts(keyword).posts.length, keyword);
});

test("새 기준 지시는 사례 이야기 순서와 검색 의도를 담고 분량 기준이 없다", () => {
  const intent = { question: "IR자료 어디에 맡기나요?", mustAnswer: ["투자자가 보는 순서"], skip: ["템플릿 무료 배포"], searcher: "", gap: "", titleIdea: "", topTitles: [], checkedAt: "", source: "ai", updatedBy: null };
  const prompt = portfolioWritingPrompt(portfolioWritingFrom("IR자료", intent));
  assert.match(prompt, /IR자료 어디에 맡기나요\?/);
  assert.match(prompt, /투자자가 보는 순서/);
  assert.match(prompt, /분류 라벨이 아니라 사례 이야기/);
  assert.doesNotMatch(prompt, /2,800|3,500/);
  assert.match(portfolioContactSection(portfolioWritingFrom("IR자료", null)), /상담할 때 보내 주시면 좋은 것/);
});

function writer(generated) {
  const calls = [];
  const modules = {
    "@/lib/content-ops/data": { contentAdmin: () => ({ from: () => ({
      select() { return this; }, eq() { return this; }, neq() { return this; }, order() { return this; },
      limit: async () => ({ data: [], error: null }),
    }), storage: { from: () => ({ download: async () => ({ data: null, error: new Error("none") }) }) } }) },
    "./naver-blog": { fetchExistingDesignBlogTitles: async () => [] },
    "./gemini": { generateGeminiJson: async (parts) => { calls.push(parts.at(-1).text); return structuredClone(generated); } },
    "./draft-budget": { PORTFOLIO_DRAFT_TEXT_TIMEOUT_MS: 1, PORTFOLIO_DRAFT_VISION_TIMEOUT_MS: 1 },
    "./checkpoint": { yieldPortfolioCheckpointIfNeeded: () => {} },
    "@/lib/content-ops/editorial-style": { FRIENDLY_EDITORIAL_STYLE_RULES: "OLD_STYLE", NEW_EDITORIAL_STYLE_RULES: "NEW_STYLE" },
    "@/lib/content-ops/portfolio-writing": {
      portfolioWritingFor: async () => { throw new Error("writing 을 넘겼으면 스위치를 읽지 않는다"); },
      portfolioWritingPrompt, portfolioContactSection,
    },
    "@/lib/content-ops/editorial-policy": { editorialPublicationIssues: (_format, draft) => (draft.writingVersion === 2 ? [] : ["예전 검사"]) },
    "@/lib/content-ops/sentence-breaks-html": { insertSentenceBreaks: (value) => value },
    "@/lib/content-ops/portfolio-rules": { validatePortfolioBodyHtml: () => [] },
    "@/lib/security/html": { sanitizeGeneratedHtml: (value) => value, sanitizeInlineHtml: (value) => value },
    sharp: {},
  };
  const context = { exports: {}, require: (id) => { assert.ok(modules[id], id); return modules[id]; }, Buffer, Error, console: { info() {} }, structuredClone };
  const code = ts.transpileModule(readFileSync(new URL("./draft.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, context);
  return { create: context.exports.createPortfolioDraft, calls };
}

const review = { documentType: "IR 자료", industry: "바이오", clientCategory: "general", slideAssessments: [] };
const shortDraft = {
  title: "IR자료, 투자자가 첫 세 장에서 기술을 이해하게 만든 사례", summary: "요약",
  bodyHtml: "<h2>어떤 문서였나</h2><p>짧은 설명입니다.</p><h2>어떻게 풀었나</h2><p>장표 구성입니다.</p>",
  faq: [], tags: [], imageCaptions: [],
};

test("새 기준이면 짧아도 보류하지 않고, 상담 안내를 붙이고, 검색어를 남긴다", async () => {
  const { create, calls } = writer(shortDraft);
  const { draft, validation } = await create({ review, assets: [], writing: portfolioWritingFrom("IR자료", null) });
  assert.equal(validation.issues.length, 0, validation.issues.join(", "));
  assert.equal(calls.length, 1);
  assert.match(calls[0], /검색어: 「IR자료」/);
  assert.match(calls[0], /NEW_STYLE/);
  assert.doesNotMatch(calls[0], /2,800~3,500자/);
  assert.match(draft.bodyHtml, /상담할 때 보내 주시면 좋은 것/);
  assert.equal(draft.writingVersion, 2);
  assert.equal(draft.keyword, "IR자료");
});

test("스위치가 꺼져 있으면(null) 예전 기준 그대로 분량을 본다", async () => {
  const { create, calls } = writer(shortDraft);
  const { draft, validation } = await create({ review, assets: [], writing: null });
  assert.ok(validation.issues.some((issue) => /짧음/.test(issue)));
  assert.match(calls[0], /2,800~3,500자/);
  assert.match(calls[0], /OLD_STYLE/);
  assert.doesNotMatch(draft.bodyHtml, /상담할 때/);
  assert.equal(draft.writingVersion, undefined);
});
