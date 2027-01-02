import assert from "node:assert/strict";
import test from "node:test";

import {
  applicationEmail,
  cleanProgramTitle,
  compactSummary,
  formatDeadline,
  formatMorningPost,
  formatPostDeadline,
  formatProgramEntry,
  shortProgramUrl,
} from "./post-format.ts";

function 공고(overrides = {}) {
  return {
    title: "[도봉구 중소기업창업보육센터 신규 입주기업 모집 공고]",
    applicant_summary: "- ㅇ [1센터] 공고일 기준 설립 7년 미만의 중소기업 창업자(사업자등록 必)",
    support_summary: "- 지원사항 - 시세 대비 저렴한 임대료 및 보증금 지원",
    application_method: "이메일 접수 : kjiwon00@dobong.go.kr",
    source_url: "https://www.k-startup.go.kr/example",
    deadline_at: "2026-08-26T14:59:00.000Z",
    ...overrides,
  };
}

test("제목에서 대괄호와 낫표를 걷어낸다", () => {
  assert.equal(cleanProgramTitle("[도봉구 입주기업 모집 공고]"), "도봉구 입주기업 모집 공고");
  assert.equal(cleanProgramTitle("「2026년 오픈이노베이션」 모집공고"), "2026년 오픈이노베이션 모집공고");
});

test("원문에 남은 HTML 기호를 되돌린다", () => {
  // 실제 게시문에 &#039; 가 그대로 나갔습니다.
  assert.equal(cleanProgramTitle("&#039;성과기업 후속 지원&#039; 모집"), "'성과기업 후속 지원' 모집");
});

test("요약에서 원문 기호와 각주 안내를 걷어낸다", () => {
  const value = compactSummary("- ㅇ 공고일 기준 설립 7년 이내 콘텐츠 스타트업 ※ 자세한 지원내용 공고문 참조");
  assert.equal(value, "공고일 기준 설립 7년 이내 콘텐츠 스타트업");
});

test("요약이 너무 길면 자른다", () => {
  const value = compactSummary(`${"가나다라마바사 ".repeat(40)}`, 40);
  assert.ok(value.length <= 41, value.length);
  assert.ok(value.endsWith("…"));
});

test("접수는 이메일만 남기고 온라인 접수는 적지 않는다", () => {
  assert.equal(applicationEmail("이메일 접수 : kjiwon00@dobong.go.kr"), "kjiwon00@dobong.go.kr");
  assert.equal(applicationEmail("온라인 접수"), "");
  assert.equal(applicationEmail(null), "");
});

test("마감은 8/26 처럼 짧게 쓰고 시각이 있을 때만 붙인다", () => {
  assert.equal(formatDeadline("2026-08-26T14:59:00.000Z"), "8/26 23:59");
  // 한국 시각으로 자정이면 날짜만 씁니다.
  assert.equal(formatDeadline("2026-08-20T15:00:00.000Z"), "8/21");
  assert.equal(formatDeadline(null), "공고문 참조");
});

test("한 건은 제목·대상·지원·접수·마감·링크 순서로 쓴다", () => {
  const lines = formatProgramEntry(공고()).split("\n");
  assert.equal(lines[0], "도봉구 중소기업창업보육센터 신규 입주기업 모집 공고");
  assert.ok(lines[1].startsWith("대상: "));
  assert.ok(lines[2].startsWith("지원: "));
  assert.equal(lines[3], "접수: kjiwon00@dobong.go.kr");
  assert.equal(lines[4], `마감: ${formatPostDeadline("2026-08-26T14:59:00.000Z")}`);
  assert.equal(lines[5], "https://www.k-startup.go.kr/example");
});

test("온라인 접수 공고에는 접수 줄이 없다", () => {
  const lines = formatProgramEntry(공고({ application_method: "온라인 접수" })).split("\n");
  assert.ok(!lines.some((line) => line.startsWith("접수: ")));
  assert.equal(lines[3], `마감: ${formatPostDeadline("2026-08-26T14:59:00.000Z")}`);
});

test("옛 기호와 구분선은 더 이상 쓰지 않는다", () => {
  const post = formatMorningPost([공고(), 공고()], "2026-08-18");
  for (const 기호 of ["◾", "-----", "※ 자세한", "**지원내용", "◾신청기간"]) {
    assert.ok(!post.includes(기호), `${기호} 가 남아 있습니다.`);
  }
});

test("머리글과 상담 문구는 한 번씩만 붙는다", () => {
  const post = formatMorningPost([공고(), 공고()], "2026-08-18");
  assert.ok(post.startsWith("✅ 2026. 08. 18.(화) 지원사업 정보\n"));
  assert.equal(post.split("울림컴퍼니 상담").length - 1, 1);
});

test("요약이 비어 있어도 마감과 링크는 남는다", () => {
  const lines = formatProgramEntry(공고({
    applicant_summary: null,
    support_summary: "",
    application_method: null,
  })).split("\n");
  assert.equal(lines.length, 3);
  assert.ok(lines[1].startsWith("마감: "));
});

// 2026-12-28 게시문에서 본 것들입니다.
test("앞머리 [부산] 지역 표시는 반쪽으로 자르지 않는다", () => {
  assert.equal(cleanProgramTitle("[부산] 2026년 실감형 인터랙티브 게임 제작지원 및 실증 사업 공고"),
    "[부산] 2026년 실감형 인터랙티브 게임 제작지원 및 실증 사업 공고");
  assert.equal(cleanProgramTitle("【경기】 창업 지원"), "[경기] 창업 지원");
});

test("게시판이 붙인 '새로운게시글' 표시를 뗀다", () => {
  assert.equal(cleanProgramTitle("「2027년 초격차 스타트업 프로젝트」민간검증 트랙 추천공고 새로운게시글"),
    "2027년 초격차 스타트업 프로젝트민간검증 트랙 추천공고");
  assert.equal(cleanProgramTitle("소상공인 온라인 판로 지원 NEW"), "소상공인 온라인 판로 지원");
});

test("기업마당 링크는 공고 번호만 남긴다", () => {
  const long = "https://www.bizinfo.go.kr/sii/siia/selectSIIA200Detail.do?hashCode=&rowsSel=&rows=15&cpage=1&cat=&schEndAt=N&keyword=&pblancId=PBLN_000000000128483";
  assert.equal(shortProgramUrl(long),
    "https://www.bizinfo.go.kr/sii/siia/selectSIIA200Detail.do?pblancId=PBLN_000000000128483");
});

test("다른 링크는 값이 빈 조건만 뺀다", () => {
  assert.equal(shortProgramUrl("https://www.bepa.kr/kor/view.do?no=1670&idx=19747&sv=&sw=&state=ing"),
    "https://www.bepa.kr/kor/view.do?no=1670&idx=19747&state=ing");
  const kstartup = "https://www.k-startup.go.kr/web/contents/bizpbanc-ongoing.do?schM=view&pbancClssCd=PBC010&pbancSn=179856";
  assert.equal(shortProgramUrl(kstartup), kstartup);
  assert.equal(shortProgramUrl("주소 아님"), "주소 아님");
});

test("게시문 마감은 요일을 붙이고, 해가 다르면 해를 쓴다", () => {
  const now = new Date("2026-12-28T00:00:00+09:00");
  assert.equal(formatPostDeadline("2026-12-30T14:59:00.000Z", now), "12.30.(수) 23:59");
  assert.equal(formatPostDeadline("2027-01-06T08:00:00.000Z", now), "2027.01.06.(수) 17:00");
  assert.equal(formatPostDeadline("2026-12-29T15:00:00.000Z", now), "12.30.(수)");
  assert.equal(formatPostDeadline(null, now), "공고문 참조");
});

// 2026-12-28: 담당자가 손으로 올리던 글과 같은 모양입니다.
function 상세(overrides = {}) {
  return {
    postDetail: {
      version: 1, inputHash: "h", generatedAt: "t",
      detail: {
        region: "부산", name: "실감형 게임 제작지원", headline: "부산 게임 최대 1억 5,000만원!",
        summaryMoney: "과제당 최대 1억 5,000만원", money: ["과제당 최대 1억 5,000만원 지원"],
        target: "부산 소재 게임 중소기업", content: ["제작비", "실증"],
        sections: [{ title: "지원 규모", lines: ["3개 과제 내외"] }], notes: ["현물 자부담 불인정"],
        period: "2026.12.15.~12.30.", deadlineTime: "오전 10:00", method: "e나라도움 온라인 접수",
        contact: "부산정보산업진흥원 051-749-9194", applyUrl: "https://www.gosims.go.kr",
        ...overrides,
      },
    },
  };
}

test("상세 안내가 있으면 담당자 글 모양으로 쓴다", (t) => {
  // 마감은 올해가 아니면 연도를 붙인다. 해가 바뀌어도 같은 결과가 나오게 날짜를 고정한다.
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-28T00:00:00+09:00") });
  const post = formatMorningPost([
    공고({ raw_payload: 상세(), deadline_at: "2026-12-30T14:59:00.000Z", source_url: "https://www.bizinfo.go.kr/a?cpage=1&pblancId=PBLN_1" }),
    공고({ title: "[경기] 창업 공간 입주", deadline_at: "2026-12-30T09:00:00.000Z" }),
  ], "2026-12-28");
  assert.ok(post.startsWith("✅ 2026. 12. 28.(월) 지원사업 정보\n\n📢 부산 게임 최대 1억 5,000만원!\n"));
  for (const 꼭지 of ["📌 오늘의 지원사업 한눈에 보기", "📋 지원사업별 상세 안내", "▪ 대상\n부산 소재 게임 중소기업",
    "▪ 지원내용\n- 제작비\n- 실증", "📍 지원 규모\n- 3개 과제 내외", "※ 현물 자부담 불인정",
    "▪ 신청기간｜2026.12.15.~12.30.", "▪ 신청방법｜e나라도움 온라인 접수", "🔗 신청 링크\nhttps://www.gosims.go.kr",
    "1. [부산] 실감형 게임 제작지원\n💰 과제당 최대 1억 5,000만원\n📅 마감｜", "https://www.bizinfo.go.kr/a?pblancId=PBLN_1"]) {
    assert.ok(post.includes(꼭지), 꼭지);
  }
  // 원문 마감 시각(오전 10:00)이 수집된 23:59 보다 앞선다.
  assert.match(post, /📅 마감｜12\.30\.\(수\) 오전 10:00/);
  // 상세 안내가 없는 공고는 짧게라도 나가고, 지역은 제목에서 읽는다.
  assert.ok(post.includes("2. [경기] 창업 공간 입주"));
  assert.equal(post.split("울림컴퍼니 상담").length - 1, 1);
});

test("상세 안내가 하나도 없으면 예전 짧은 모양으로 쓴다", () => {
  const post = formatMorningPost([공고()], "2026-08-18");
  assert.ok(!post.includes("📌"));
  assert.ok(post.includes("대상: "));
});
