import type { BlogChannel, MonthlyPlan, PlanTopic, ReuseChannel } from "./types.ts";

/**
 * 2027년 1월 첫 편성.
 *
 * 2026-12-22 에 정한 요일표와 검색어로 짰습니다. 매달 편성을 AI가 추천하게
 * 되면 이 파일은 필요 없어집니다. 그 전까지 첫 달을 빈 화면으로 두지 않으려는 것입니다.
 */

type Row = [
  day: number,
  channel: BlogChannel,
  category: string,
  keyword: string | null,
  monthlySearch: number | null,
  title: string,
  materials: string[],
  reuse: ReuseChannel[],
];

const C = "naver_consulting";
const D = "naver_design";

const ROWS: Row[] = [
  [4, C, "지원사업·사업계획서", "사업계획서작성법", 740, "사업계획서 작성법, 첫 장에서 먼저 보여줘야 할 것", ["고치기 전후 한 쪽"], ["homepage", "threads"]],
  [5, D, "포트폴리오", null, null, "실제 작업물에서 자동으로 고릅니다", [], ["instagram"]],
  [6, C, "서류 발급·시스템", "중소기업확인서", 13040, "중소기업확인서 발급 경로와 자주 나는 오류", ["오류 화면 캡처"], []],
  [6, D, "업체 찾는 키워드", "PPT제작업체", 780, "PPT제작업체 고르기 전에 물어볼 질문 5가지", ["전후 한 쪽씩"], ["instagram"]],
  [7, C, "정책자금", "정책자금컨설팅", 480, "정책자금 컨설팅, 계약 전에 확인할 것", ["막혔던 이유 한 줄"], ["homepage"]],
  [7, D, "만드는 법·양식", "회사소개서양식", 250, "회사소개서 양식, 쓰는 곳마다 달라지는 구성", ["전후 한 쪽씩"], ["instagram", "threads"]],
  [8, C, "공고 소식", "예비창업패키지", 4500, "예비창업패키지 2027년에도 나올까, 지금까지 확인된 것", [], ["threads"]],
  [11, C, "지원사업·사업계획서", "사업계획서예시", 450, "사업계획서 예시로 보는 고치기 전과 후", ["고치기 전후 한 쪽"], ["homepage"]],
  [12, D, "포트폴리오", null, null, "실제 작업물에서 자동으로 고릅니다", [], ["instagram"]],
  [13, C, "서류 발급·시스템", "소상공인확인서", 4860, "소상공인확인서 발급 방법과 유효기간", ["오류 화면 캡처"], []],
  [13, D, "업체 찾는 키워드", "카탈로그제작", 860, "카탈로그 제작, 맡기기 전에 정할 세 가지", ["완성본 사진"], ["instagram"]],
  [14, C, "기업인증", "여성기업", 2130, "여성기업 인증, 필요한 회사인지부터 보기", ["가장 오래 걸린 서류"], []],
  [14, D, "만드는 법·양식", "입찰제안서", 190, "입찰제안서에서 평가자가 먼저 보는 장표", ["강조한 장표 1장"], ["instagram"]],
  [15, C, "공고 소식", "혁신바우처", 1180, "혁신바우처, 신청 전에 준비할 것", [], ["threads"]],
  [18, C, "지원사업·사업계획서", "정부지원사업컨설팅", 110, "정부지원사업 컨설팅, 맡기면 달라지는 것", ["준비 사례 한두 줄"], ["homepage"]],
  [19, D, "포트폴리오", null, null, "실제 작업물에서 자동으로 고릅니다", [], ["instagram"]],
  [20, C, "서류 발급·시스템", "벤처기업확인서", 1330, "벤처기업확인서 갱신, 언제부터 준비하나", [], []],
  [20, D, "업체 찾는 키워드", "PPT제작", 2170, "PPT 제작 비용이 업체마다 다른 이유", ["작업 기간"], ["instagram", "threads"]],
  [21, C, "정책자금", "부산정책자금", 160, "부산 정책자금, 업력별로 먼저 볼 곳", ["업종과 연차"], []],
  [21, D, "만드는 법·양식", "IR자료", 630, "IR 자료, 투자자가 궁금한 순서로 짜기", ["전후 한 쪽씩"], ["homepage", "instagram"]],
  [22, C, "공고 소식", "창업도약패키지", 1110, "창업도약패키지, 되는 회사와 안 되는 회사", [], ["threads"]],
  [25, C, "지원사업·사업계획서", "경영컨설팅", 550, "경영컨설팅, 회사가 준비해 두면 좋은 것", ["상담 사례 한두 줄"], ["homepage"]],
  [26, D, "포트폴리오", null, null, "실제 작업물에서 자동으로 고릅니다", [], ["instagram"]],
  [27, C, "서류 발급·시스템", "직접생산확인서", 640, "직접생산확인서 신청 전에 챙길 서류", [], []],
  [27, D, "업체 찾는 키워드", "제안서디자인", 250, "제안서 디자인, 맡기기 전에 확인할 것", ["강조한 장표 1장"], ["instagram"]],
  [28, C, "기업인증", "메인비즈", 3580, "메인비즈, 준비 기간과 자주 막히는 곳", ["총 걸린 기간"], []],
  [28, D, "만드는 법·양식", "피치덱", 330, "피치덱에서 뺄 장표와 넣을 장표", ["전후 한 쪽씩"], ["instagram"]],
  [29, C, "공고 소식", "희망리턴패키지", 15850, "희망리턴패키지 재기사업화, 사업계획서 준비", [], ["threads"]],
];

export const STARTER_MONTH = "2027-01";

export function starterTopics(): PlanTopic[] {
  return ROWS.map(([day, channel, category, keyword, monthlySearch, title, materials, reuse]) => {
    const date = `${STARTER_MONTH}-${String(day).padStart(2, "0")}`;
    return {
      id: `${date}-${channel}`, date, channel, category, keyword, monthlySearch, title,
      reason: keyword
        ? "울림이 하는 일과 맞고 꾸준히 찾는 검색어입니다."
        : "완성된 작업물 중에서 겹치지 않는 것을 고릅니다.",
      materials, reuse, similarPost: null,
    };
  });
}

/** 승인된 편성이 아직 없는 상태로 시작합니다. 첫 달도 대표가 승인해야 정해집니다. */
export function starterPlan(): MonthlyPlan {
  return { month: STARTER_MONTH, draft: starterTopics(), approved: [], stage: "staff", ownerNote: "" };
}
