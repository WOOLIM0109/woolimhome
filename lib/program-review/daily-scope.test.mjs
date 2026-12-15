import assert from "node:assert/strict";
import test from "node:test";
import { isNationwideSource, isNonGrantNotice, isPolicyFundProduct, mentionsBroadRegion,
  outsideCustomerDelivery, outsideDailyReading, regionsNameAPlace } from "./daily-scope.ts";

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

test("지원사업이 아닐 수 있는 제목 — 뒤로 밀고 미리 고르지 않는다. **빼지는 않는다**", () => {
  // 수집기 DB 의 살아 있는 공고에서 실제로 뽑은 제목들이다 (2026-12-08).
  for (const title of ["부산광역시 신규 규제자유특구 사업발굴 수요조사 공고",
    "2027 첨단산업 스케일업 참여 희망기업 수요조사", "2026년도 실태 조사 안내",
    "지원사업 만족도 설문", "의견 수렴 공고", "공청회 개최 안내",
    "2027년 대한민국 중소기업대회 유공자 포상 신청 공고",
    "「2023년 소공인 진흥 유공포상」공고", "시상식 안내",
    "소상공인 정책자금 구조개편 아이디어 공모전",
    "올해의 K-스타트업 2026 부처 통합 창업경진대회 공고",
    "「2027년 농촌창업 경진대회」 참가자 모집",
    // ★ 2차 검수 4번. 수집기가 '행사' 로 못 박지 못하고 흘려보내던 것들이다.
    "2026 AI 솔루션 세미나 - AI 트랜스포메이션 전략",
    "2026-6회 호남권 엔젤투자 설명회 in 전북 상담부스 참여기업 모집",
    "2026년도 제4차 북부창업아카데미 및 북부창업멘토링 DAY 참가자 모집",
    "[ART-AI ACADEMY] AI 숏폼 워크숍", "청년 교육생 모집", "기업 간담회",
    "2026 강남구 미래산업 기반 기업 활성화 지원사업 데모데이 참관"]) {
    assert.equal(isNonGrantNotice(title), true, title);
    // ★★ 그래도 **목록에서 사라지지 않는다.** 2차 검수 3번 — 제목만 보고 빼다가
    //    90억·40억짜리 수요조사 공고를 통째로 잃고 있었다.
    assert.equal(outsideCustomerDelivery({ title, external_id: "bizinfo:PBLN_1" }), false, title);
  }
  for (const title of ["2026년 창업성장기술개발사업", "소상공인 경영개선 지원", "수출바우처 지원사업",
    "스마트공장 구축 지원", "조사료 생산기반 확충 사업", "", null, undefined]) {
    assert.equal(isNonGrantNotice(title), false, String(title));
  }
});

test("90억짜리 수요조사 공고는 빼지 않는다 — 2차 검수 3번", () => {
  // 수집기가 본문에서 금액까지 읽어 '지원사업' 으로 본 것들인데, 돈이라는 말이
  // **제목에 없어서** 자리싸움으로도 구할 수 없었다. 그래서 빼기를 그만두었다.
  for (const title of ["2026년도 딥테크 챌린지 프로젝트(DCP 기술도전형) 제2차 기술수요조사 시행계획 공고",
    "2027년 지역 자율형 권역단위 핵심기업 육성(R&D) 기술 수요조사 공고",
    "5극3특 성장엔진 사업화(비R&D) 지원 기업 수요조사",
    "2026년 중소기업 장기재직 포상 지원 계획 공고"]) {
    assert.equal(outsideCustomerDelivery({ title, external_id: "bizinfo:PBLN_1" }), false, title);
    assert.equal(outsideDailyReading({ title, external_id: "bizinfo:PBLN_1" }), false, title);
  }
});

test("주겠다고 못 박은 말이 **뒤에** 오면 지원사업이다 — 수집기와 같은 자리싸움 규칙", () => {
  assert.equal(isNonGrantNotice("수요조사를 거쳐 사업화 지원"), false);
  assert.equal(isNonGrantNotice("2026년 지원사업 수요조사"), true);
  assert.equal(isNonGrantNotice("공모전 수상팀 사업화 지원금 지급"), false);
  assert.equal(isNonGrantNotice("지원사업 아이디어 공모전"), true);
  // 수집기가 지원사업으로 본 채용 공고들은 이 규칙으로 산다 — '지원사업' 이
  // '채용' 보다 뒤에 오는 제목들이다.
  for (const title of ["[울산] 울주군 2026년 소상공인 직원 신규채용 인건비 지원사업 모집 공고",
    "[경남] 2026년 기업 채용연계 청년일자리 지원사업 참여기업 모집 공고"]) {
    assert.equal(isNonGrantNotice(title), false, title);
  }
  // ★ 값을 치른 자리. '지원사업' 이 '채용' 보다 **앞에** 오면 걸린다.
  //   돈이 나오는 진짜 사업인데 **미리 골라지지 않는다.** 그래도 목록과 정독에는
  //   그대로 남으므로 직원이 보고 고를 수 있다. 자동으로 틀린 것을 보내는 쪽보다
  //   이쪽이 덜 나쁘다고 보았다 (2차 검수 4번의 행사 누출을 막는 값).
  assert.equal(isNonGrantNotice("2026년 중소기업 연구인력지원사업(채용, 고경력/신진) 공고"), true);
  assert.equal(outsideCustomerDelivery({
    title: "2026년 중소기업 연구인력지원사업(채용, 고경력/신진) 공고",
    external_id: "bizinfo:PBLN_9",
  }), false, "목록에서는 빠지지 않는다");
});

test("③ 안전장치 하나 — 제목에 지역 이름이 박혀 있으면 '전국' 으로 보지 않는다", () => {
  // `regions` 가 비었다는 것은 '지역 제한이 없다' 가 아니라 '확정하지 못했다' 이다.
  for (const title of ["2026년 충북 IP 디딤돌 프로그램 창업자 후속지원사업 모집 공고",
    "2026년 전남 창업BuS 프로그램 창업기업 모집 공고",
    "2026년 울산창조경제혁신센터 U-OASIS 프로그램 참가기업 모집",
    "[경기] 성남시 2026년 Age-Tech 종합지원센터 컨설팅 참여기업 모집 공고",
    // ★★ 2차 검수 2번. 광역 이름만 보던 탓에 시·군·구만 박힌 공고를 놓쳤다.
    //    수집기 DB 실측으로 전국 분류 게시판에서 67건이 나왔다.
    "2026년 하반기 하동군 단체 관광객 유치 인센티브 지원 연장 공고",
    "2026년 연천군 중소기업 육성자금 융자 지원사업 공고",
    "2026년 함안군 지식재산창출 지원사업 모집 공고",
    "2026년 광명시 투자유치 보조금 지원 대상기업 모집 재공고",
    "용산구 청년기업 융자지원사업",
    "문경시 1인 창조기업 지원센터 입주기업 모집 공고",
    "2026년 밀양시 지식재산 기반 제품 상세페이지 제작 지원사업 참여기업 모집공고",
    "[강동구 청년해냄센터] 입주기업 모집"]) {
    assert.equal(mentionsBroadRegion(title), true, title);
  }
  // 시·군·구로 끝나지만 지역이 아닌 보통 말에는 걸리지 않는다 — 걸리면 ③ 의
  // 효과(2,042짝)가 깎인다. 아래는 모두 실제 공고 제목이다.
  for (const title of ["2026년 창업성장기술개발사업", "소상공인 경영개선 지원", "", null, undefined,
    "2027년 농촌진흥청 국립원예특작과학원 산업체 협력연구 참여기업 공고",
    "2026년 창업도시 조성 프로젝트 창업기업 모집 통합공고",
    "「글로벌 혁신특구 후보지역」 및 「규제자유특구 후보특구」 선정 공고",
    "중소기업 기후공시, 공급망실사 대응 기반구축 사업 참여기업 모집 공고",
    "2026년 4차 DDP 민ㆍ관ㆍ산ㆍ학 협력전시 모집 공고",
    "예비, 초기 창업자가 반드시 알아야 할 스타트업 마케팅 방법론"]) {
    assert.equal(mentionsBroadRegion(title), false, String(title));
  }
});

test("③ 안전장치 둘 — 공고 줄의 지역 칸에 지역 이름이 있으면 '전국' 으로 보지 않는다", () => {
  // ★★ 2차 검수 2번. `openchat_programs.regions` 는 요건 추출과 다른 자리라
  //    ③ 이 보지 않고 있었다. 수집기가 `region_hint` 로 채워 보낸다.
  for (const regions of [["경상남도"], ["경기도"], ["부산"], ["대구ㆍ경북"], ["전국", "울산광역시"],
    ["성남시"], ["하동군"]]) {
    assert.equal(regionsNameAPlace(regions), true, String(regions));
  }
  // 이 칸에는 부처 이름도 섞여 들어온다 (실측: 값이 있는 196건 중 절반쯤).
  // 부처 이름이나 '전국' 만 있으면 ③ 을 그대로 쓴다.
  for (const regions of [["중소벤처기업부"], ["고용노동부"], ["과학기술정보통신부"], ["해양수산부"],
    ["조달청"], ["전국"], [], null, undefined, "경기도", [null]]) {
    assert.equal(regionsNameAPlace(regions), false, String(regions));
  }
});

test("매일 정독에서 빼는 것과 고객사에게 보내는 길에서 빼는 것 — 둘 다 정책자금뿐이다", () => {
  const fund = { external_id: "funds:kosmes:창업기반지원자금", title: "창업기반지원자금" };
  const survey = { external_id: "bizinfo:PBLN_1", title: "신규 규제자유특구 수요조사 공고" };
  const grant = { external_id: "bizinfo:PBLN_2", title: "2026년 사업화 지원" };
  for (const outside of [outsideDailyReading, outsideCustomerDelivery]) {
    assert.equal(outside(fund), true);
    // ★ 수요조사는 **뒤로 밀고 미리 고르지 않을** 뿐, 어느 목록에서도 빠지지 않는다.
    assert.equal(outside(survey), false);
    assert.equal(outside(grant), false);
    // 칸이 비어 있어도 터지지 않고, 빼지도 않는다 (옛 자료는 공고로 본다).
    assert.equal(outside({}), false);
  }
});
