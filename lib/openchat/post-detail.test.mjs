// 오전 게시문 상세 안내 (lib/openchat/post-detail.ts).
// 모델이 돌려준 값을 거르는 곳입니다. 여기서 틀리면 지어낸 링크나 날짜가 섞인 글이 나갑니다.
import assert from "node:assert/strict";
import test from "node:test";

import {
  deadlineTime,
  normalizePostDetail,
  postDetailInputText,
  postDetailPrompt,
  storedPostDetail,
  tidyDetailLine,
  verifiedApplyUrl,
  POST_DETAIL_SOURCE_LIMIT,
  POST_DETAIL_VERSION,
} from "./post-detail.ts";

const 원문 = "신청방법: e나라도움(https://www.gosims.go.kr) 온라인 접수\n문의 051-749-9194";
const 맥락 = { sourceText: 원문, sourceUrl: "https://www.bizinfo.go.kr/x?pblancId=1" };

function 답(overrides = {}) {
  return {
    region: "부산",
    name: "2026년 실감형 인터랙티브 게임 제작지원 및 실증 사업",
    headline: "부산 게임 제작 최대 1억 5,000만원!",
    summary_money: "과제당 최대 1억 5,000만원",
    money: ["과제당 최대 1억 5,000만원 지원"],
    target: "부산 소재 게임콘텐츠 개발 중소기업",
    content: ["게임콘텐츠 제작비", "실증거점 설치"],
    sections: [{ title: "지원 규모", lines: ["3개 과제 내외"] }],
    notes: ["현물 자부담 불인정"],
    period: "2026.12.15.~12.30",
    deadline_time: "오전 10:00",
    method: "e나라도움 온라인 접수",
    contact: "부산정보산업진흥원 051-749-9194",
    apply_url: "https://www.gosims.go.kr",
    ...overrides,
  };
}

test("모델 답을 게시문 재료로 옮긴다", () => {
  const detail = normalizePostDetail(답(), 맥락);
  assert.equal(detail.region, "부산");
  assert.deepEqual(detail.money, ["과제당 최대 1억 5,000만원 지원"]);
  assert.equal(detail.deadlineTime, "오전 10:00");
  assert.equal(detail.applyUrl, "https://www.gosims.go.kr");
  // 담당자 글처럼 신청기간 끝에 점을 둔다.
  assert.equal(detail.period, "2026.12.15.~12.30.");
});

test("원문에 없는 신청 링크는 버린다", () => {
  assert.equal(normalizePostDetail(답({ apply_url: "https://지어낸.kr/apply" }), 맥락).applyUrl, "");
  assert.equal(verifiedApplyUrl("https://www.gosims.go.kr/", 원문, 맥락.sourceUrl), "https://www.gosims.go.kr/");
  // 공고 링크와 같은 주소는 신청 링크로 두 번 쓰지 않는다.
  assert.equal(verifiedApplyUrl(맥락.sourceUrl, `${원문} ${맥락.sourceUrl}`, 맥락.sourceUrl), "");
  assert.equal(verifiedApplyUrl("e나라도움", 원문, 맥락.sourceUrl), "");
});

test("본문 줄에 섞인 링크와 원문 기호는 걷어낸다", () => {
  assert.equal(tidyDetailLine("※ 자세한 내용은 공고문 참조 https://a.kr 확인.", 80), "확인");
  assert.equal(tidyDetailLine("▪ 대상: 중소기업.", 80), "대상: 중소기업");
  assert.ok(tidyDetailLine("가".repeat(200), 50).endsWith("…"));
});

test("마감 시각은 시각만 받는다", () => {
  assert.equal(deadlineTime("오전 10:00"), "오전 10:00");
  assert.equal(deadlineTime("17:00"), "17:00");
  assert.equal(deadlineTime("18시"), "18시");
  // 날짜가 섞이면 수집된 마감과 어긋날 수 있어 버린다.
  assert.equal(deadlineTime("1.6.(수) 17:00"), "");
  assert.equal(deadlineTime("12월 30일 18시"), "");
  assert.equal(deadlineTime("예산 소진 시"), "");
});

test("대상·지원내용·금액이 모두 비면 쓰지 않는다 — 짧은 모양으로 나간다", () => {
  assert.equal(normalizePostDetail(답({ target: "", content: [], money: [] }), 맥락), null);
  assert.equal(normalizePostDetail("문자열", 맥락), null);
  assert.equal(normalizePostDetail([], 맥락), null);
});

test("표는 세 개, 줄은 여덟 개까지만 둔다", () => {
  const sections = Array.from({ length: 5 }, (_, i) => ({ title: `표${i}`, lines: Array(12).fill("한 줄") }));
  const detail = normalizePostDetail(답({ sections }), 맥락);
  assert.equal(detail.sections.length, 3);
  assert.equal(detail.sections[0].lines.length, 8);
});

test("원문은 정한 글자 수까지만 읽힌다", () => {
  const text = postDetailInputText({
    title: "t", sourceUrl: "u", deadlineAt: null, regions: null, requirements: null,
    texts: [{ label: "본문", text: "가".repeat(POST_DETAIL_SOURCE_LIMIT) }, { label: "첨부", text: "나".repeat(100) }],
  });
  assert.ok(!text.includes("나"));
});

test("지시문에 본보기와 원문, 지어내지 말라는 규칙이 들어간다", () => {
  const prompt = postDetailPrompt({
    title: "공고", sourceUrl: "https://x", deadlineAt: null, regions: ["부산"],
    requirements: { support_amount_text: "최대 1억", evidence: { 비밀: "빼야 함" } }, texts: [],
  }, "원문 내용");
  assert.match(prompt, /원문에 있는 사실만 쓴다/);
  assert.match(prompt, /원문 내용/);
  assert.match(prompt, /최대 1억/);
  assert.ok(!prompt.includes("빼야 함"));
});

test("담아 둔 상세 안내는 판이 같을 때만 꺼낸다", () => {
  const detail = normalizePostDetail(답(), 맥락);
  assert.deepEqual(storedPostDetail({ postDetail: { version: POST_DETAIL_VERSION, inputHash: "h", generatedAt: "t", detail } }), detail);
  assert.equal(storedPostDetail({ postDetail: { version: POST_DETAIL_VERSION + 1, detail } }), null);
  assert.equal(storedPostDetail(null), null);
  assert.equal(storedPostDetail({}), null);
});
