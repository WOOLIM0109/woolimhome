import assert from "node:assert/strict";
import test from "node:test";
import { isNationwideSource, isNonGrantNotice, isPolicyFundProduct, isSurelyNonGrant, outsideCustomerDelivery, outsideDailyReading } from "./daily-scope.ts";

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

test("돈이 나오지 않는 것이 분명한 제목 — 전달에서 뺀다", () => {
  // 수집기 DB 의 살아 있는 공고에서 실제로 뽑은 제목들이다 (2026-12-08).
  for (const title of ["부산광역시 신규 규제자유특구 사업발굴 수요조사 공고",
    "2027 첨단산업 스케일업 참여 희망기업 수요조사", "2026년도 실태조사 안내",
    "지원사업 만족도 설문", "의견 수렴 공고", "2025년도 전통시장 및 상점가 활성화 지원사업 통합 설명회 안내문 게시",
    "기업 간담회", "디지털 온누리상품권 통합 운영기관 선정 관련 공개설명회 개최 안내",
    "박람회 참관단 모집", "2027년 대한민국 중소기업대회 유공자 포상 신청 공고",
    "시상식 안내", "2026 AI 솔루션 세미나 - AI 트랜스포메이션 전략", "개발자 컨퍼런스"]) {
    assert.equal(isSurelyNonGrant(title), true, title);
    assert.equal(isNonGrantNotice(title), true, title);
  }
  for (const title of ["2026년 창업성장기술개발사업", "소상공인 경영개선 지원", "수출바우처 지원사업",
    "스마트공장 구축 지원", "조사료 생산기반 확충 사업", "", null, undefined]) {
    assert.equal(isSurelyNonGrant(title), false, String(title));
    assert.equal(isNonGrantNotice(title), false, String(title));
  }
});

test("돈이 함께 나올 수 있는 제목 — 뒤로 밀기만 하고 전달에서 빼지는 않는다", () => {
  // ★ 한 묶음으로 두었더니 「울주군 소상공인 직원 신규채용 인건비 지원사업」과
  //   「경남 기업 채용연계 청년일자리 지원사업」이 '채용' 때문에 걸렸다.
  //   둘 다 돈이 나오는 공고다 (수집기 DB 실측 2026-12-08).
  for (const title of ["소상공인 정책자금 구조개편 아이디어 공모전", "올해의 K-스타트업 2026 부처 통합 창업경진대회 공고",
    "「2027년 농촌창업 경진대회」 참가자 모집", "2026년 충청남도 로컬 창업 특화 교육생 모집",
    "2026년 노동아카데미(무료교육) 모집", "[ART-AI ACADEMY] AI 숏폼 워크숍",
    "[울산] 울주군 2026년 소상공인 직원 신규채용 인건비 지원사업 모집 정정 공고",
    "[경남] 2026년 기업 채용연계 청년일자리 지원사업 참여기업 모집 공고", "인턴 모집"]) {
    assert.equal(isNonGrantNotice(title), true, title);
    assert.equal(isSurelyNonGrant(title), false, title);
    // 전달 목록에서 사라지지 않는다 — 직원이 보고 고를 수 있어야 한다.
    assert.equal(outsideCustomerDelivery({ title, external_id: "bizinfo:PBLN_1" }), false, title);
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
