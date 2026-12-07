import assert from "node:assert/strict";
import test from "node:test";
import { isNationwideSource, isNonGrantNotice, isPolicyFundProduct, outsideCustomerDelivery, outsideDailyReading } from "./daily-scope.ts";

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

test("돈이 나오지 않는 공고는 제목으로 알아본다", () => {
  for (const title of ["부산광역시 신규 규제자유특구 사업발굴 수요 조사 공고", "2026년 실태조사 안내",
    "지원사업 만족도 설문", "의견 수렴 공고", "통합 설명회", "기업 간담회", "공청회 개최", "박람회 참관단 모집",
    "창업 아이디어 공모전", "창업 경진대회", "우수기업 포상", "시상식 안내", "교육생 모집",
    "창업 아카데미 1기", "AI 숏폼 워크숍", "워크숍 참가자 모집", "기술 세미나", "개발자 컨퍼런스",
    "경력 채용 공고", "인턴 모집"]) {
    assert.equal(isNonGrantNotice(title), true, title);
  }
  // 돈이 나오는 공고는 걸리지 않는다. 특히 '지원' 이 들어간 흔한 제목들.
  for (const title of ["2026년 창업성장기술개발사업", "소상공인 경영개선 지원", "수출바우처 지원사업",
    "스마트공장 구축 지원", "청년창업 사업화 지원", "조사료 생산기반 확충 사업", "", null, undefined]) {
    assert.equal(isNonGrantNotice(title), false, String(title));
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
