import { contentAdmin } from "@/lib/content-ops/data";
import { mondayOf } from "./labels.ts";
import { parsePolicyChanges } from "./knowledge.ts";
import type { MonthlyPlan, PlannerKeyword, PolicyChange, WeeklyBoard } from "./types.ts";

export function koreaToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(now);
}

function nextMonth(month: string) {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + 1);
  return date.toISOString().slice(0, 7);
}

export type PlannerState = {
  month: string;
  months: string[];
  today: string;
  weekStart: string;
  plan: MonthlyPlan | null;
  planVersion: number;
  board: WeeklyBoard | null;
  boardVersion: number;
  keywords: PlannerKeyword[];
  policyChanges: PolicyChange[];
  /** 소식지 자료의 기준일. 없으면 아직 한 번도 올라오지 않은 것입니다. */
  knowledgeAsOf: string | null;
};

function planFrom(row: Record<string, unknown>): MonthlyPlan {
  return {
    month: row.month, draft: row.draft, approved: row.approved,
    stage: row.stage, ownerNote: row.owner_note,
  } as MonthlyPlan;
}

function boardFrom(row: Record<string, unknown>): WeeklyBoard {
  return {
    weekStart: row.week_start, month: row.month, headline: row.headline,
    policyChanges: row.policy_changes, proposals: row.proposals, stage: row.stage,
    pickedIds: row.picked_ids, approvedIds: row.approved_ids,
    opinion: row.opinion, ownerNote: row.owner_note,
  } as WeeklyBoard;
}

/** 이번 달과 다음 달만 봅니다. 고르지 않으면 편성이 있는 가까운 달을 엽니다. */
export async function loadPlanner(requestedMonth: string | null): Promise<PlannerState> {
  const db = contentAdmin();
  const today = koreaToday();
  const weekStart = mondayOf(today);
  const months = [today.slice(0, 7), nextMonth(today.slice(0, 7))];
  const [plans, boards, keywords, knowledge] = await Promise.all([
    db.from("content_plans").select("*").in("month", months),
    db.from("content_weekly_boards").select("*").eq("week_start", weekStart).maybeSingle(),
    db.from("content_keywords").select("channel,category,keyword,monthly_search,topic")
      .order("monthly_search", { ascending: false }).limit(1000),
    db.from("content_knowledge_documents").select("as_of,body").eq("kind", "policy_changes").maybeSingle(),
  ]);
  const error = plans.error || boards.error || keywords.error || knowledge.error;
  if (error) throw new Error(error.message);

  const month = requestedMonth && months.includes(requestedMonth)
    ? requestedMonth
    : months.find((item) => plans.data?.some((row) => row.month === item)) || months[1];
  const planRow = plans.data?.find((row) => row.month === month);
  return {
    month,
    months,
    today,
    weekStart,
    plan: planRow ? planFrom(planRow) : null,
    planVersion: planRow?.version ?? 0,
    board: boards.data ? boardFrom(boards.data) : null,
    boardVersion: boards.data?.version ?? 0,
    keywords: (keywords.data || []).map((row) => ({
      channel: row.channel, category: row.category, keyword: row.keyword, monthlySearch: row.monthly_search, topic: row.topic,
    })),
    policyChanges: (knowledge.data && parsePolicyChanges(knowledge.data.body)) || [],
    knowledgeAsOf: knowledge.data?.as_of ?? null,
  };
}

export async function savePlanner(input: {
  actor: string;
  action: string;
  plan: MonthlyPlan | null;
  planVersion: number;
  board: WeeklyBoard | null;
  boardVersion: number;
}) {
  const { error } = await contentAdmin().rpc("save_content_planner", {
    p_actor: input.actor,
    p_action: input.action,
    p_plan: input.plan,
    p_plan_version: input.planVersion,
    p_board: input.board,
    p_board_version: input.boardVersion,
  });
  if (!error) return "saved" as const;
  if (error.message.includes("PLANNER_CONFLICT")) return "conflict" as const;
  throw new Error(error.message);
}
