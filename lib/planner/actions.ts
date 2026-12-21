import {
  approveBoard, approvePlan, canSubmitBoard, editTopic, planDifferences, removeTopic,
  restoreTopic, returnBoard, returnPlan, submitBoard, submitPlan, togglePick,
} from "./board.ts";
import { STARTER_MONTH, starterPlan } from "./starter.ts";
import { buildWeeklyBoard } from "./weekly-board.ts";
import type { MonthlyPlan, PlannerKeyword, PolicyChange, ReuseChannel, WeeklyBoard } from "./types.ts";

/** 화면에 그대로 보여 줄 수 있는 말만 담습니다. */
export class PlannerActionError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export type PlannerContext = {
  owner: boolean;
  month: string;
  /** 한국 날짜. YYYY-MM-DD */
  today: string;
  weekStart: string;
  plan: MonthlyPlan | null;
  board: WeeklyBoard | null;
  keywords: PlannerKeyword[];
  policyChanges: PolicyChange[];
};

/** 저장할 것만 담깁니다. null 이면 바뀌지 않은 것입니다. */
export type PlannerResult = { plan: MonthlyPlan | null; board: WeeklyBoard | null };

const OWNER_ACTIONS = new Set(["approve-plan", "return-plan", "approve-board", "return-board"]);
const REUSE = new Set<unknown>(["homepage", "instagram", "threads"]);

function text(value: unknown, maximum: number, label: string) {
  if (typeof value !== "string") throw new PlannerActionError(`${label}을 확인해 주세요.`);
  const trimmed = value.trim();
  if (trimmed.length > maximum) throw new PlannerActionError(`${label}이 너무 깁니다.`);
  return trimmed;
}

function realDate(value: string) {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function editFields(input: Record<string, unknown>, plan: MonthlyPlan, id: string, keywords: PlannerKeyword[]) {
  const topic = plan.draft.find((item) => item.id === id);
  if (!topic) throw new PlannerActionError("그 칸을 찾지 못했습니다. 새로고침해 주세요.");
  const date = text(input.date, 10, "날짜");
  if (!date.startsWith(`${plan.month}-`) || !realDate(date)) {
    throw new PlannerActionError("그 달 안의 날짜만 고를 수 있습니다.");
  }
  if (!Array.isArray(input.reuse) || input.reuse.some((item) => !REUSE.has(item))) {
    throw new PlannerActionError("다시 쓸 곳을 확인해 주세요.");
  }
  const reuse = [...new Set(input.reuse as ReuseChannel[])];
  // 포트폴리오 자리는 작업물이 주제를 정하므로 날짜와 다시 쓸 곳만 고칩니다.
  if (topic.keyword === null) return { date, reuse };

  const title = text(input.title, 200, "제목");
  if (!title) throw new PlannerActionError("제목을 적어 주세요.");
  const keyword = text(input.keyword, 60, "검색어");
  if (keyword === topic.keyword) return { date, title, reuse };
  // 검색량과 분류는 화면이 보낸 값이 아니라 저장된 값을 씁니다.
  const known = keywords.find((item) => item.channel === topic.channel && item.keyword === keyword);
  if (!known) throw new PlannerActionError("목록에 없는 검색어입니다.");
  if (title === topic.title) throw new PlannerActionError("검색어가 바뀌었습니다. 제목도 맞게 고쳐 주세요.");
  return { date, title, reuse, keyword, category: known.category, monthlySearch: known.monthlySearch };
}

/**
 * 버튼 하나를 눌렀을 때 무엇이 바뀌는지 정합니다.
 *
 * 화면에서 버튼을 숨기는 것만으로는 권한이 되지 않습니다. 승인과 돌려보내기는
 * 여기서 대표인지 다시 확인합니다.
 */
export function runPlannerAction(context: PlannerContext, input: Record<string, unknown>): PlannerResult {
  const action = input.action;
  if (typeof action !== "string") throw new PlannerActionError("요청을 알아볼 수 없습니다.");
  if (OWNER_ACTIONS.has(action) && !context.owner) {
    throw new PlannerActionError("대표 계정만 할 수 있습니다.", 403);
  }

  if (action === "start-plan") {
    if (context.plan) throw new PlannerActionError("이미 편성이 있습니다.", 409);
    if (context.month !== STARTER_MONTH) throw new PlannerActionError("이 달의 초안은 아직 없습니다.");
    return { plan: starterPlan(), board: null };
  }

  const { plan, board } = context;
  if (!plan) throw new PlannerActionError("편성이 아직 없습니다.");
  const id = typeof input.id === "string" ? input.id : "";

  if (["edit-topic", "remove-topic", "restore-topic", "submit-plan"].includes(action)) {
    if (plan.stage !== "staff") throw new PlannerActionError("대표 승인을 기다리는 중이라 고칠 수 없습니다.", 409);
    if (action === "edit-topic") {
      return { plan: editTopic(plan, id, editFields(input, plan, id, context.keywords)), board: null };
    }
    if (action === "remove-topic") return { plan: removeTopic(plan, id), board: null };
    if (action === "restore-topic") return { plan: restoreTopic(plan, id), board: null };
    if (!planDifferences(plan).length) throw new PlannerActionError("바뀐 것이 없습니다.");
    return { plan: submitPlan(plan), board: null };
  }

  if (action === "approve-plan" || action === "return-plan") {
    if (plan.stage !== "owner") throw new PlannerActionError("승인할 편성이 없습니다.", 409);
    if (action === "approve-plan") return { plan: approvePlan(plan), board: null };
    const note = text(input.note, 2000, "전할 말");
    if (!note) throw new PlannerActionError("직원에게 전할 말을 적어 주세요.");
    return { plan: returnPlan(plan, note), board: null };
  }

  if (action === "start-board") {
    if (board) throw new PlannerActionError("이번 주 제안이 이미 있습니다.", 409);
    if (!plan.approved.length) throw new PlannerActionError("편성표를 먼저 승인해야 제안을 받을 수 있습니다.", 409);
    return {
      plan: null,
      board: buildWeeklyBoard({
        weekStart: context.weekStart, today: context.today, plan,
        changes: context.policyChanges, keywords: context.keywords,
      }),
    };
  }

  if (!board) throw new PlannerActionError("이번 주 제안이 아직 없습니다.");
  if (["toggle-pick", "save-opinion", "submit-board"].includes(action)) {
    if (board.stage !== "staff") throw new PlannerActionError("이미 대표님께 올린 제안입니다.", 409);
    if (action === "toggle-pick") return { plan: null, board: togglePick(board, id) };
    const next = { ...board, opinion: text(input.opinion, 2000, "의견") };
    if (action === "save-opinion") return { plan: null, board: next };
    if (!canSubmitBoard(next)) throw new PlannerActionError("하나 이상 고르거나 의견을 적어 주세요.");
    return { plan: null, board: submitBoard(next) };
  }

  if (action === "approve-board" || action === "return-board") {
    if (board.stage !== "owner") throw new PlannerActionError("승인할 제안이 없습니다.", 409);
    if (action === "return-board") {
      const note = text(input.note, 2000, "전할 말");
      if (!note) throw new PlannerActionError("직원에게 전할 말을 적어 주세요.");
      return { plan: null, board: returnBoard(board, note) };
    }
    if (!Array.isArray(input.ids) || input.ids.some((item) => typeof item !== "string")) {
      throw new PlannerActionError("승인할 것을 확인해 주세요.");
    }
    if (board.month !== plan.month) throw new PlannerActionError("다른 달의 제안입니다. 새로고침해 주세요.", 409);
    return approveBoard(board, plan, input.ids as string[]);
  }
  throw new PlannerActionError("요청을 알아볼 수 없습니다.");
}
