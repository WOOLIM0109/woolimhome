import assert from "node:assert/strict";
import test from "node:test";
import { createHmac } from "node:crypto";
import { keywordToolReady, parseToolRows, signRequest } from "./keyword-tool.ts";
import { candidatePool, candidatePrompt, matchVolumes, parseCandidates } from "./keyword-report-rules.ts";
import { NEW_BLOG_SLOTS, defaultCategoryFor } from "../content-ops/category-writing.ts";
import { KEYWORD_CATEGORIES } from "./keyword-report-rules.ts";

const rows = parseToolRows({ keywordList: [
  { relKeyword: "PPT제작", monthlyPcQcCnt: 1000, monthlyMobileQcCnt: 1200 },
  { relKeyword: "수출바우처", monthlyPcQcCnt: 3000, monthlyMobileQcCnt: "< 10" },
  { relKeyword: "로고제작", monthlyPcQcCnt: 900, monthlyMobileQcCnt: 10 },
  { relKeyword: "드문말", monthlyPcQcCnt: "< 10", monthlyMobileQcCnt: "< 10" },
] });

test("검색량은 PC와 모바일을 더하고, 네이버가 답하지 않은 검색어는 0으로 적지 않는다", () => {
  const known = [{ channel: "naver_design", category: "업체 찾는 키워드", keyword: "PPT제작", monthlySearch: 1 },
    { channel: "naver_design", category: "업체 찾는 키워드", keyword: "답없음", monthlySearch: 5 }];
  assert.deepEqual(matchVolumes(known, rows), [{ ...known[0], monthlySearch: 2200 }]);
});

test("새 검색어는 목록에 있던 것만, 네이버 검색량으로, 있는 분류에만 넣는다", () => {
  const pool = candidatePool(rows, ["ppt 제작"]);
  assert.deepEqual(pool.map((row) => row.keyword), ["수출바우처", "로고제작"]);
  assert.match(candidatePrompt(pool), /수출바우처 3000/);
  const picked = parseCandidates(JSON.stringify({ keywords: [
    { keyword: "수출바우처", channel: "naver_consulting", category: "공고 소식", reason: "수출 기업", monthlySearch: 999999 },
    { keyword: "지어낸말", channel: "naver_consulting", category: "공고 소식" },
    { keyword: "로고제작", channel: "naver_design", category: "없는 분류" },
  ] }), pool);
  assert.deepEqual(picked.map((item) => [item.keyword, item.monthlySearch]), [["수출바우처", 3000]]);
  assert.deepEqual(parseCandidates("깨진 답", pool), []);
});

test("요일표의 모든 분류를 고를 수 있다", () => {
  for (const slot of NEW_BLOG_SLOTS.filter((item) => item.format !== "portfolio")) {
    for (const date of ["2027-01-07", "2027-01-14", "2027-05-07"]) assert.ok(KEYWORD_CATEGORIES[slot.channel].includes(defaultCategoryFor(slot, date)));
  }
});

test("열쇠가 하나라도 없으면 조회하지 않는다", () => {
  assert.equal(keywordToolReady({ NAVER_SEARCHAD_API_KEY: "a", NAVER_SEARCHAD_SECRET: "b" }), false);
  assert.equal(signRequest("1", "s"), createHmac("sha256", "s").update("1.GET./keywordstool").digest("base64"));
});
