import { STARTER_MONTH, starterTopics } from "./starter.ts";
import type { MonthlyPlan, PlannerKeyword, PlanTopic, WeeklyBoard } from "./types.ts";

/**
 * 화면을 눌러 보기 위한 시험 자료.
 *
 * 월 검색량은 2026-12-21~22 에 네이버 키워드도구에서 조회한 값입니다.
 * 제목·이유·증감·비슷한 옛 글은 전부 지어낸 것이라 운영에 쓰지 않습니다.
 */

export const DEMO_KEYWORDS: PlannerKeyword[] = starterTopics()
  .flatMap(({ channel, category, keyword, monthlySearch }) => (
    keyword && monthlySearch ? [{ channel, category, keyword, monthlySearch }] : []
  ))
  .concat({ channel: "naver_consulting", category: "공고 소식", keyword: "모두의창업", monthlySearch: 74400 });

function demoTopics(): PlanTopic[] {
  return starterTopics().map((topic) => (topic.keyword === "벤처기업확인서"
    ? { ...topic, similarPost: { title: "벤처기업확인서 유효기간 연장 방법 (예시)", date: "2026-09-24", views: 60 } }
    : topic));
}

export function demoPlan(): MonthlyPlan {
  return { month: STARTER_MONTH, draft: demoTopics(), approved: demoTopics(), stage: "staff", ownerNote: "" };
}

export function demoBoard(): WeeklyBoard {
  return {
    weekStart: "2027-01-11",
    month: STARTER_MONTH,
    headline: "창업 지원사업의 판이 바뀌고 있습니다. 이번 주는 바뀐 내용을 먼저 다루면 어떨까요?",
    // 2026-12-22 기준. 소식지와 지식파일, 보도를 대조한 상태입니다.
    policyChanges: [
      {
        id: "modoo", title: "모두의 창업, 4,411억 원으로 커짐", status: "confirmed",
        detail: "2026년 추경 1,550억 원에서 늘었습니다. 연 2회 약 2만 명 규모입니다.",
        writing: "금액과 규모는 써도 됩니다. 다음 접수 날짜는 아직 없으니 쓰지 않습니다.",
      },
      {
        id: "early", title: "초기창업패키지, 예산이 줄고 구분이 바뀜", status: "reported",
        detail: "정부안 기준 약 559억에서 469억 원입니다. 기업 모집공고는 아직 나오지 않았습니다.",
        writing: "「정부안 기준」을 붙입니다.",
      },
      {
        id: "academy", title: "청년창업사관학교, 300억 원으로 유지된다는 보도", status: "reported",
        detail: "정부안은 0원이었지만 국회에서 일부 살아났다고 보도됐습니다. 운영 방식은 나오지 않았습니다.",
        writing: "「폐지」라고 쓰지 않습니다.",
      },
      {
        id: "pre", title: "예비창업패키지, 모두의 창업으로 흡수", status: "unknown",
        detail: "정부안 예산은 0원입니다. 흡수된다는 보도가 많지만 공식 확정은 찾지 못했습니다.",
        writing: "「통합공고가 나와야 확정된다」고 씁니다.",
      },
    ],
    stage: "staff",
    pickedIds: [],
    approvedIds: [],
    opinion: "",
    ownerNote: "",
    proposals: [
      {
        id: "topic-early-startup",
        kind: "topic",
        title: "금요일 글을 모두의 창업으로 바꾸기",
        reason: "예산이 크게 늘었고 가장 많이 찾는 창업 지원사업인데 이번 달 편성에 없습니다.",
        evidence: ["월 검색 74,400회 (2026년 12월 조회)", "같은 때 예비창업패키지는 4,500회, 초기창업패키지는 3,460회였습니다"],
        topicChange: {
          topicId: "2027-01-15-naver_consulting",
          next: {
            keyword: "모두의창업", monthlySearch: 74400,
            title: "모두의창업 2027, 예비창업패키지를 기다리던 분이 볼 것",
            reason: "제도가 바뀌면서 찾는 사람이 많은 검색어입니다.",
          },
        },
      },
      {
        id: "topic-ppt-cost",
        kind: "topic",
        title: "수요일 디자인 글을 PPT 제작 비용으로 바꾸기",
        reason: "맡길 곳을 찾는 사람이 가장 궁금해하는 내용입니다.",
        evidence: ["PPT제작 월 검색 2,170회 (2026년 12월 조회)", "상위 글도 비용이 다른 이유를 다룹니다 (예시)"],
        topicChange: {
          topicId: "2027-01-13-naver_design",
          next: {
            keyword: "PPT제작", monthlySearch: 2170,
            title: "PPT 제작, 맡기기 전에 정해 두면 비용이 달라지는 것",
            reason: "맡길 곳을 찾는 사람이 많이 쓰는 검색어입니다.",
          },
        },
      },
      {
        id: "style-eligibility-table",
        kind: "style",
        title: "공고 글은 맨 위에 「되는 회사 / 안 되는 회사」 표 넣기",
        reason: "읽는 사람이 우리 회사가 되는지부터 확인합니다.",
        evidence: ["지난달 직원이 공고 글 4편 중 3편에 표를 직접 넣었습니다 (예시)"],
        styleChange: {
          before: "초기창업패키지는 창업 3년 이내 기업의 사업화를 돕는 사업입니다. 신청 자격과 지원 내용을 차례로 설명하겠습니다.",
          after: "되는 회사: 창업한 지 3년이 안 된 곳\n안 되는 회사: 아직 사업자등록을 하지 않은 곳",
        },
      },
      {
        id: "task-brochure-image",
        kind: "task",
        title: "회사소개서 작업 이미지 2장 올리기",
        reason: "만드는 법 글에 전후 비교로 들어갑니다.",
        evidence: ["고객 이름과 연락처는 가리고 올립니다"],
      },
      {
        id: "task-case-memo",
        kind: "task",
        title: "여성기업 인증에서 가장 오래 걸린 서류 한 줄 적기",
        reason: "목요일 글에 실제 경험으로 들어갑니다.",
        evidence: ["모르면 비워 두어도 글은 나갑니다"],
      },
    ],
  };
}
