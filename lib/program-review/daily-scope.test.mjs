import assert from "node:assert/strict";
import test from "node:test";
import { isNationwideSource, isNonGrantNotice, isPolicyFundProduct, isSurelyNonGrant,
  mentionsBroadRegion, outsideCustomerDelivery, outsideDailyReading } from "./daily-scope.ts";

test("전국 단위 기관은 게시판 분류로 가린다 — 기관 이름을 적어 두지 않는다", () => {
  for (const category of ["중앙부처", "전문기관", "소상공인", "  전문기관  "]) {
    assert.equal(isNationwideSource(category), true, category);
  }
  for (const category of ["부울경", "기타지역", "중앙 부처", "", null, undefined, 7, {}]) {
    assert.equal(isNationwideSource(category), false, String(category));
  }
});

test("정책자금 상품은 external_id 의 funds: 로 가린다", () => {
  assert.equal(isPolicyFundProduct("funds:kosmes:창업기반지원자금"), true);
  assert.equal(isPolicyFundProduct("funds:semas:일반경영안정자금"), true);
  for (const value of ["bizinfo:PBLN_000000000012345", "kstartup:174655", "", null, undefined, "x-funds:a"]) {
    assert.equal(isPolicyFundProduct(value), false, String(value));
  }
});

test("돈이 나오지 않는 것이 분명한 제목 — 고객사 전달에서 뺀다", () => {
  // 수집기 DB 의 살아 있는 공고에서 실제로 뽑은 제목들이다 (2026-12-08).
  for (const title of ["부산광역시 신규 규제자유특구 사업발굴 수요조사 공고",
    "2027 첨단산업 스케일업 참여 희망기업 수요조사", "2026년도 실태 조사 안내",
    "지원사업 만족도 설문", "의견 수렴 공고", "공청회 개최 안내",
    "2027년 대한민국 중소기업대회 유공자 포상 신청 공고",
    "「2023년 소공인 진흥 유공포상」공고", "시상식 안내"]) {
    assert.equal(isSurelyNonGrant(title), true, title);
    assert.equal(isNonGrantNotice(title), true, title);
  }
  for (const title of ["2026년 창업성장기술개발사업", "소상공인 경영개선 지원", "수출바우처 지원사업",
    "스마트공장 구축 지원", "조사료 생산기반 확충 사업", "", null, undefined]) {
    assert.equal(isSurelyNonGrant(title), false, String(title));
  }
});

test("수집기가 이미 가리는 말은 여기서 다시 걸지 않는다", () => {
  // ★ 수집기(`gonggo/publish/kind.py`)는 본문에서 읽은 지원금액·지원형태까지
  //   보고 교육·행사·채용을 가린다. 여기서 제목만 보고 또 걸렀더니, 수집기가
  //   지원사업으로 본 것을 58건이나 막고 있었다 (수집기 DB 5,149건 실측).
  for (const title of ["[울산] 울주군 2026년 소상공인 직원 신규채용 인건비 지원사업 모집 공고",
    "[경남] 2026년 기업 채용연계 청년일자리 지원사업 참여기업 모집 공고",
    "2026년 중소기업 혁신바우처(채용지원) 사업 지원계획 공고",
    "2026년 중소기업 연구인력지원사업(채용, 고경력/신진) 공고",
    "2025 동네상권발전소 지원사업 설명회 안내자료 게시",
    "[ART-AI ACADEMY] AI 숏폼 워크숍", "2026 AI 솔루션 세미나",
    "2026년 노동아카데미(무료교육) 모집", "청년 교육생 모집", "인턴 모집", "기업 간담회"]) {
    assert.equal(isNonGrantNotice(title), false, title);
  }
});

test("돈이 함께 나올 수 있는 제목 — 뒤로 밀기만 하고 전달에서 빼지는 않는다", () => {
  for (const title of ["소상공인 정책자금 구조개편 아이디어 공모전", "올해의 K-스타트업 2026 부처 통합 창업경진대회 공고",
    "「2027년 농촌창업 경진대회」 참가자 모집", "2026년 소공인 기능경연 대회 운영기관 모집"]) {
    assert.equal(isNonGrantNotice(title), true, title);
    assert.equal(isSurelyNonGrant(title), false, title);
    assert.equal(outsideCustomerDelivery({ title, external_id: "bizinfo:PBLN_1" }), false, title);
  }
});

test("주겠다고 못 박은 말이 **뒤에** 오면 지원사업이다 — 수집기와 같은 자리싸움 규칙", () => {
  assert.equal(isSurelyNonGrant("수요조사를 거쳐 사업화 지원"), false);
  assert.equal(isSurelyNonGrant("2026년 지원사업 수요조사"), true);
  assert.equal(isNonGrantNotice("공모전 수상팀 사업화 지원금 지급"), false);
  assert.equal(isNonGrantNotice("지원사업 아이디어 공모전"), true);
});

test("③ 안전장치 — 제목에 시·도 이름이 박혀 있으면 '전국' 으로 보지 않는다", () => {
  // `regions` 가 비었다는 것은 '지역 제한이 없다' 가 아니라 '확정하지 못했다' 이다.
  // 수집기 DB 실측(2026-12-08): regions 가 빈 공고 중 제목에 광역 지역명이
  // 박힌 것이 41건이고, 전국 단위 게시판에 올라온 것이 여럿이었다.
  for (const title of ["2026년 충북 IP 디딤돌 프로그램 창업자 후속지원사업 모집 공고",
    "2026년 전남 창업BuS 프로그램 창업기업 모집 공고",
    "2026년 울산창조경제혁신센터 U-OASIS 프로그램 참가기업 모집",
    "2027년 서울 창신 의류제조 공동인프라 운영기관 모집공고",
    "[경기] 성남시 2026년 Age-Tech 종합지원센터 컨설팅 참여기업 모집 공고"]) {
    assert.equal(mentionsBroadRegion(title), true, title);
  }
  for (const title of ["2026년 창업성장기술개발사업", "소상공인 경영개선 지원", "", null, undefined]) {
    assert.equal(mentionsBroadRegion(title), false, String(title));
  }
});

test("매일 정독에서 빼는 것과 고객사에게 보내는 길에서 빼는 것은 다르다", () => {
  const fund = { external_id: "funds:kosmes:창업기반지원자금", title: "창업기반지원자금" };
  const survey = { external_id: "bizinfo:PBLN_1", title: "신규 규제자유특구 수요조사 공고" };
  const grant = { external_id: "bizinfo:PBLN_2", title: "2026년 사업화 지원" };
  // 정독 목록에서 빼는 것은 정책자금뿐이다 — 수요조사는 **뒤로 밀기만** 한다.
  assert.equal(outsideDailyReading(fund), true);
  assert.equal(outsideDailyReading(survey), false);
  assert.equal(outsideDailyReading(grant), false);
  // 고객사에게 보내는 길에서는 둘 다 뺀다.
  assert.equal(outsideCustomerDelivery(fund), true);
  assert.equal(outsideCustomerDelivery(survey), true);
  assert.equal(outsideCustomerDelivery(grant), false);
  // 칸이 비어 있어도 터지지 않고, 빼지도 않는다 (옛 자료는 공고로 본다).
  assert.equal(outsideDailyReading({}), false);
  assert.equal(outsideCustomerDelivery({}), false);
});
