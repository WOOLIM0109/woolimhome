import type {
  EditableTopicFields,
  MonthlyPlan,
  PlanTopic,
  Proposal,
  WeeklyBoard,
} from "./types.ts";

/**
 * 편성과 제안이 움직이는 규칙.
 *
 * 지키는 것은 하나입니다. 대표가 승인하기 전에는 approved 가 바뀌지 않습니다.
 * 승인이 늦어도 글은 원래 편성대로 나가고, 직원이 고치다 만 내용이
 * 그대로 발행되는 일도 없습니다.
 */

function byDate(left: PlanTopic, right: PlanTopic) {
  return left.date.localeCompare(right.date) || left.channel.localeCompare(right.channel);
}

export function sameTopic(left: PlanTopic, right: PlanTopic) {
  return JSON.stringify(left) === JSON.stringify(right);
}

// ── 이번 주 제안 ─────────────────────────────────────────────

export function togglePick(board: WeeklyBoard, id: string): WeeklyBoard {
  if (board.stage !== "staff" || !board.proposals.some((item) => item.id === id)) return board;
  const picked = board.pickedIds.includes(id);
  return {
    ...board,
    pickedIds: picked ? board.pickedIds.filter((item) => item !== id) : [...board.pickedIds, id],
  };
}

export function canSubmitBoard(board: WeeklyBoard) {
  return board.stage === "staff" && (board.pickedIds.length > 0 || board.opinion.trim().length > 0);
}

export function submitBoard(board: WeeklyBoard): WeeklyBoard {
  if (!canSubmitBoard(board)) return board;
  return { ...board, stage: "owner", ownerNote: "" };
}

/** 대표가 돌려보냅니다. 직원이 고른 것은 지우지 않습니다. */
export function returnBoard(board: WeeklyBoard, note: string): WeeklyBoard {
  if (board.stage !== "owner") return board;
  return { ...board, stage: "staff", ownerNote: note.trim() };
}

function applyProposal(topics: PlanTopic[], proposal: Proposal) {
  const change = proposal.topicChange;
  if (!change) return topics;
  return topics.map((topic) => (
    topic.id === change.topicId ? { ...topic, ...change.next } : topic
  )).sort(byDate);
}

/**
 * 대표가 고른 것만 편성에 반영합니다.
 *
 * 직원이 따로 고치던 자리는 건드리지 않습니다. 덮어쓰면 올리지도 않은
 * 수정이 말없이 사라집니다.
 */
export function approveBoard(board: WeeklyBoard, plan: MonthlyPlan, ids: string[]) {
  if (board.stage !== "owner") return { board, plan };
  const approvedIds = board.pickedIds.filter((id) => ids.includes(id));
  let { approved, draft } = plan;
  for (const proposal of board.proposals.filter((item) => approvedIds.includes(item.id))) {
    const topicId = proposal.topicChange?.topicId;
    if (!topicId) continue;
    const current = approved.find((topic) => topic.id === topicId);
    const editing = draft.find((topic) => topic.id === topicId);
    const untouched = Boolean(current && editing && sameTopic(current, editing));
    approved = applyProposal(approved, proposal);
    if (untouched) draft = applyProposal(draft, proposal);
  }
  return {
    board: { ...board, stage: "approved" as const, approvedIds, ownerNote: "" },
    plan: { ...plan, approved, draft },
  };
}

// ── 편성표 ───────────────────────────────────────────────────

export function editTopic(
  plan: MonthlyPlan,
  id: string,
  next: Partial<EditableTopicFields>,
): MonthlyPlan {
  if (plan.stage !== "staff") return plan;
  return {
    ...plan,
    draft: plan.draft.map((topic) => (topic.id === id ? { ...topic, ...next } : topic)).sort(byDate),
  };
}

export function removeTopic(plan: MonthlyPlan, id: string): MonthlyPlan {
  if (plan.stage !== "staff") return plan;
  return { ...plan, draft: plan.draft.filter((topic) => topic.id !== id) };
}

/** 한 칸만 승인된 상태로 되돌립니다. 뺀 칸도 되살립니다. */
export function restoreTopic(plan: MonthlyPlan, id: string): MonthlyPlan {
  if (plan.stage !== "staff") return plan;
  const original = plan.approved.find((topic) => topic.id === id);
  const others = plan.draft.filter((topic) => topic.id !== id);
  return { ...plan, draft: original ? [...others, original].sort(byDate) : others };
}

export type PlanDifference = {
  id: string;
  type: "changed" | "removed" | "added";
  before: PlanTopic | null;
  after: PlanTopic | null;
};

/** 승인된 편성과 무엇이 다른지. 대표에게는 이것만 보여 줍니다. */
export function planDifferences(plan: MonthlyPlan): PlanDifference[] {
  const differences: PlanDifference[] = [];
  for (const before of plan.approved) {
    const after = plan.draft.find((topic) => topic.id === before.id) || null;
    if (!after) differences.push({ id: before.id, type: "removed", before, after: null });
    else if (!sameTopic(before, after)) {
      differences.push({ id: before.id, type: "changed", before, after });
    }
  }
  for (const after of plan.draft) {
    if (!plan.approved.some((topic) => topic.id === after.id)) {
      differences.push({ id: after.id, type: "added", before: null, after });
    }
  }
  return differences;
}

export function submitPlan(plan: MonthlyPlan): MonthlyPlan {
  if (plan.stage !== "staff" || !planDifferences(plan).length) return plan;
  return { ...plan, stage: "owner", ownerNote: "" };
}

export function approvePlan(plan: MonthlyPlan): MonthlyPlan {
  if (plan.stage !== "owner") return plan;
  return { ...plan, stage: "staff", approved: plan.draft, ownerNote: "" };
}

export function returnPlan(plan: MonthlyPlan, note: string): MonthlyPlan {
  if (plan.stage !== "owner") return plan;
  return { ...plan, stage: "staff", ownerNote: note.trim() };
}

/** 같은 날 같은 블로그에 두 편이 겹치면 알려 줍니다. */
export function clashingIds(topics: PlanTopic[]) {
  const seen = new Map<string, string>();
  const clashes = new Set<string>();
  for (const topic of topics) {
    const slot = `${topic.date}|${topic.channel}`;
    const first = seen.get(slot);
    if (first) {
      clashes.add(first);
      clashes.add(topic.id);
    } else seen.set(slot, topic.id);
  }
  return clashes;
}
