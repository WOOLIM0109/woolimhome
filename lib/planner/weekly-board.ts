import type { MonthlyPlan, PlannerKeyword, PolicyChange, Proposal, WeeklyBoard } from "./types.ts";

const MAX_TOPIC_PROPOSALS = 3;
const MAX_TASKS = 2;

/**
 * 이번 주 제안을 만듭니다.
 *
 * 소식지가 알려 준 제도 변화 가운데 편성에 없는 검색어를 골라, 곧 나갈
 * 「공고 소식」 자리에 넣자고 합니다. 여기서는 AI를 부르지 않습니다.
 * 할 일이 많으면 아무것도 안 하게 되므로 다섯 개를 넘기지 않습니다.
 */
export function buildWeeklyBoard({
  weekStart,
  today,
  plan,
  changes,
  keywords,
}: {
  weekStart: string;
  today: string;
  plan: MonthlyPlan;
  changes: PolicyChange[];
  keywords: PlannerKeyword[];
}): WeeklyBoard {
  const upcoming = plan.approved.filter((topic) => topic.date > today);
  const slots = upcoming.filter((topic) => topic.category === "공고 소식");
  const planned = new Set(plan.approved.map((topic) => topic.keyword));
  const proposals: Proposal[] = [];

  for (const change of changes) {
    const suggestion = change.suggestion;
    if (!suggestion || planned.has(suggestion.keyword)) continue;
    // 조회한 적 없는 검색어는 검색량을 지어내지 않고 비워 둡니다.
    const known = keywords.find((item) => item.channel === "naver_consulting" && item.keyword === suggestion.keyword);
    // 검색량이 적은 자리부터 내줍니다. 잘 찾는 글을 밀어내지 않기 위해서입니다.
    const slot = slots.sort((left, right) => (left.monthlySearch ?? 0) - (right.monthlySearch ?? 0))[0];
    if (!slot || proposals.length === MAX_TOPIC_PROPOSALS) break;
    slots.splice(slots.indexOf(slot), 1);
    planned.add(suggestion.keyword);
    proposals.push({
      id: `topic-${change.id}`,
      kind: "topic",
      title: `「${slot.keyword}」 글을 「${suggestion.keyword}」 글로 바꾸기`,
      reason: suggestion.reason,
      evidence: [
        change.detail,
        known ? `${suggestion.keyword} 월 검색 ${known.monthlySearch.toLocaleString("ko-KR")}회` : "검색량은 아직 조회하지 않았습니다",
        ...(slot.monthlySearch === null ? [] : [`${slot.keyword} 월 검색 ${slot.monthlySearch.toLocaleString("ko-KR")}회`]),
      ],
      topicChange: {
        topicId: slot.id,
        next: {
          keyword: suggestion.keyword,
          monthlySearch: known?.monthlySearch ?? null,
          title: suggestion.title,
          reason: suggestion.reason,
          materials: [],
        },
      },
    });
  }

  for (const topic of upcoming.filter((item) => item.materials.length > 0).slice(0, MAX_TASKS)) {
    proposals.push({
      id: `task-${topic.id}`,
      kind: "task",
      title: `「${topic.title}」 글에 쓸 것 준비하기`,
      reason: `있으면 좋은 것: ${topic.materials.join(", ")}`,
      evidence: ["고객 이름과 연락처는 가립니다", "없으면 비워 두어도 글은 나갑니다"],
    });
  }

  const topics = proposals.filter((item) => item.kind === "topic").length;
  return {
    weekStart,
    month: plan.month,
    headline: topics
      ? `제도가 바뀌어 새로 다룰 주제가 ${topics}개 있습니다.`
      : "이번 주는 편성을 바꿀 만한 제도 변화가 없습니다.",
    policyChanges: changes,
    stage: "staff",
    proposals,
    pickedIds: [],
    approvedIds: [],
    opinion: "",
    ownerNote: "",
  };
}
