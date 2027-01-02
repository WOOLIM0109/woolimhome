import { contentAdmin } from "@/lib/content-ops/data";
import { GENERATION_BUDGET_MS, isDeadlineError } from "@/lib/content-ops/deadline";
import { generateContentWorkItem } from "@/lib/content-ops/generate";
import { GeminiAutomationBlocked, runBudgetedGeminiAutomation } from "@/lib/gemini/automation";
import { prepareNextPortfolioCandidate } from "@/lib/naver-works/portfolio-pipeline";
import { processNextPortfolioDownload } from "@/lib/naver-works/job-runner";
import { appendStatusChange } from "./status-history";
import { approvedTopicFor, loadWritingMode, slotsFor, writingPlanForSlot } from "./writing-mode";
import {
  addDays, holidayPostsAfter, holidayPostState, kstDateOf, LOOKAHEAD_DAYS,
  type Holidays, type HolidayPost, type HolidayPostView,
} from "./holiday-ahead";

const BLOGS = ["naver_consulting", "naver_design"] as const;

export class HolidayPostError extends Error {
  constructor(message: string, readonly status = 409) { super(message); }
}

/** 못 읽으면 표시만 빠집니다. 승인이나 목록을 막을 일이 아닙니다. */
export async function loadHolidays(from: string, to = addDays(from, 60)): Promise<Holidays> {
  const { data, error } = await contentAdmin().from("openchat_holidays").select("holiday_date,name")
    .gte("holiday_date", from).lte("holiday_date", to);
  if (error) {
    console.error("[공휴일 글]", error.message);
    return {};
  }
  return Object.fromEntries((data || []).map((row) => [row.holiday_date as string, row.name as string]));
}

const scheduleKeyOf = (post: HolidayPost) => `${post.date}-${post.slotKey}`;

/** 지금 챙겨야 할 쉬는 날 글. 다 만들어진 것은 검토 목록에 있으므로 빠집니다. */
export async function pendingHolidayPosts(options: { channel?: string; after?: string; now?: Date } = {}): Promise<HolidayPostView[]> {
  const today = kstDateOf(options.now || new Date());
  // 밀린 글을 승인하는 날도 있으므로, 글 날짜와 오늘 중 늦은 쪽부터 봅니다.
  const from = options.after && options.after > today ? options.after : today;
  const [{ mode }, holidays] = await Promise.all([loadWritingMode(), loadHolidays(from, addDays(from, LOOKAHEAD_DAYS))]);
  const channels = options.channel ? BLOGS.filter((channel) => channel === options.channel) : BLOGS;
  const posts = channels.flatMap((channel) => holidayPostsAfter(from, channel, slotsFor(mode), holidays));
  if (!posts.length) return [];
  const { data, error } = await contentAdmin().from("content_work_items").select("id,title,status,schedule_key")
    .in("schedule_key", posts.map(scheduleKeyOf));
  if (error) throw new Error(error.message);
  const made = new Map((data || []).map((row) => [row.schedule_key as string, row]));
  const views = await Promise.all(posts.map(async (post) => {
    const row = made.get(scheduleKeyOf(post));
    const topic = post.format === "portfolio" ? null : await approvedTopicFor(post.date, post.channel);
    return {
      ...post, state: holidayPostState(row?.status), workItemId: (row?.id as string) || null, title: topic?.title || null,
    };
  }));
  return views.filter((post) => post.state !== "ready").sort((left, right) => left.date.localeCompare(right.date));
}

/**
 * 쉬는 날 글 한 편을 지금 만듭니다.
 *
 * 그날 정기 작업이 쓰는 것과 같은 작업 키로 만듭니다. 그래서 그날이 와도 한 편 더
 * 생기지 않고, 여기서 시간이 모자라 못 끝내면 매시 정기 작업이 이어서 씁니다.
 * 글쓰기는 몇 분 걸리므로 write 로 돌려주고, 부른 쪽이 답을 보낸 뒤에 돌립니다.
 */
export async function startHolidayPost(input: {
  date: string; slotKey: string; after?: string; actor: string; startedAt: number;
}): Promise<{ write?: () => Promise<void> }> {
  const post = (await pendingHolidayPosts({ after: input.after })).find((item) => item.date === input.date && item.slotKey === input.slotKey);
  if (!post) throw new HolidayPostError("지금 미리 만들 공휴일 글이 아닙니다. 새로고침해 주세요.");
  if (post.state !== "none") throw new HolidayPostError("이미 만들고 있는 글입니다.");
  const { mode } = await loadWritingMode();
  const slot = slotsFor(mode).find((item) => item.key === post.slotKey && item.channel === post.channel)!;
  const scheduleKey = scheduleKeyOf(post);
  const scheduledAt = new Date(`${post.date}T${String(slot.hour).padStart(2, "0")}:00:00+09:00`).toISOString();

  if (slot.format === "portfolio") {
    const prepared = await prepareNextPortfolioCandidate({ scheduleKey, scheduledAt, deadlineAt: input.startedAt + 90_000 });
    if (!prepared.prepared) throw new HolidayPostError(prepared.reason || "고를 수 있는 포트폴리오 후보가 없습니다.");
    // 내려받기가 실패해도 작업은 잡혀 있어 정기 작업이 이어 갑니다.
    await processNextPortfolioDownload(prepared.candidateId).catch((error) => console.error("[공휴일 글]", error));
    return {};
  }

  const admin = contentAdmin();
  const writing = mode === "new" ? await writingPlanForSlot(slot, post.date) : null;
  const metadata = {
    slotKey: slot.key, automated: true, awaitingAiConfirmation: true, holidayAhead: true,
    ...(writing ? { writingPlan: writing } : {}),
  };
  const { data: created, error } = await admin.from("content_work_items").upsert({
    channel: slot.channel, format: slot.format,
    title: post.title || `${slot.label} 주제 조사 · ${post.date}`,
    summary: `${post.holiday}에 나갈 글을 미리 만들고 있습니다.`,
    status: "creating", scheduled_at: scheduledAt, schedule_key: scheduleKey, created_by: input.actor,
    metadata: appendStatusChange(metadata, "creating", input.actor),
  }, { onConflict: "schedule_key", ignoreDuplicates: true }).select("id,metadata").maybeSingle();
  if (error) throw new Error(error.message);
  // 두 사람이 동시에 누르면 먼저 누른 쪽만 만듭니다.
  if (!created) throw new HolidayPostError("이미 만들고 있는 글입니다.");

  const release = (status: "topic_candidate" | "on_hold", note: string | null) => admin.from("content_work_items").update({
    status, review_note: note, metadata: appendStatusChange(created.metadata, status, input.actor),
    updated_at: new Date().toISOString(),
  }).eq("id", created.id).eq("status", "creating");
  const write = async () => { try {
    await runBudgetedGeminiAutomation({
      operation: "holiday-content-generate", actor: input.actor, plannedCalls: 7,
    }, () => generateContentWorkItem(slot, scheduleKey, { writing, deadlineAt: input.startedAt + GENERATION_BUDGET_MS }));
  } catch (failure) {
    if (failure instanceof GeminiAutomationBlocked || isDeadlineError(failure)) {
      await release("topic_candidate", null);
      return;
    }
    const message = failure instanceof Error ? failure.message : "자동 생성 실패";
    await release("on_hold", `공휴일 글 만들기 보류: ${message}`);
    console.error("[공휴일 글]", message);
  } };
  return { write };
}
