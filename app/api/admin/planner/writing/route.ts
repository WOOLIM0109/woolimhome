import { NextResponse } from "next/server";
import { isOwner } from "@/lib/auth";
import { authenticatedAdmin, contentAdmin } from "@/lib/content-ops/data";
import { generateContentWorkItem } from "@/lib/content-ops/generate";
import { writingPlanFrom } from "@/lib/content-ops/category-writing";
import { loadWritingMode, saveWritingMode } from "@/lib/content-ops/writing-mode";
import { GeminiAutomationBlocked, runBudgetedGeminiAutomation } from "@/lib/gemini/automation";
import { loadTrialPairs, TRIAL_NOTE, TRIAL_PREFIX } from "@/lib/planner/writing-trials";
import { validTopicId } from "@/lib/planner/images";
import { loadSearchIntent } from "@/lib/planner/search-intents";
import { PortfolioTrialError, writePortfolioTrial } from "@/lib/planner/portfolio-trial";
import type { EditorialSlot } from "@/lib/content-ops/types";
import type { PlanTopic } from "@/lib/planner/types";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const HEADERS = { "Cache-Control": "private, no-store", Vary: "Cookie" };

function json(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: HEADERS });
}

async function state(owner: boolean) {
  const [{ mode, changedAt }, pairs] = await Promise.all([loadWritingMode(), loadTrialPairs()]);
  return { mode, changedAt, pairs, owner };
}

export async function GET() {
  const user = await authenticatedAdmin();
  if (!user) return json({ error: "관리자 로그인이 필요합니다." }, 401);
  try {
    return json(await state(isOwner(user.email)));
  } catch (error) {
    console.error("[글쓰기 기준]", error instanceof Error ? error.message : error);
    return json({ error: "글쓰기 기준을 읽지 못했습니다." }, 500);
  }
}

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin
    || !request.headers.get("content-type")?.startsWith("application/json")) {
    return json({ error: "요청을 알아볼 수 없습니다." }, 403);
  }
  const user = await authenticatedAdmin();
  if (!user?.email) return json({ error: "관리자 로그인이 필요합니다." }, 401);
  const owner = isOwner(user.email);
  const input = await request.json().catch(() => null) as Record<string, unknown> | null;

  // 전환은 대표만 합니다. 켜는 순간부터 자동으로 쓰는 글의 기준과 요일표가 바뀝니다.
  if (input?.action === "switch") {
    if (!owner) return json({ error: "글쓰기 기준 전환은 대표만 할 수 있습니다." }, 403);
    if (input.mode !== "new" && input.mode !== "old") return json({ error: "요청을 알아볼 수 없습니다." }, 400);
    await saveWritingMode(input.mode, user.email);
    await contentAdmin().from("content_planner_events").insert({
      actor: user.email, action: input.mode === "new" ? "writing_switch_new" : "writing_switch_old",
    });
    return json(await state(owner));
  }

  if (input?.action === "portfolioTrial") {
    try {
      await writePortfolioTrial(user.email);
      return json(await state(owner));
    } catch (trialError) {
      const status = trialError instanceof PortfolioTrialError ? trialError.status : 500;
      const message = trialError instanceof Error ? trialError.message : "시험 글을 쓰지 못했습니다.";
      return json({ ...await state(owner), error: message }, status);
    }
  }

  if (input?.action !== "trial" || !validTopicId(input.topicId)) {
    return json({ error: "요청을 알아볼 수 없습니다." }, 400);
  }
  const topicId = input.topicId;
  const { data: planRow, error: planError } = await contentAdmin()
    .from("content_plans").select("draft,approved").eq("month", topicId.slice(0, 7)).maybeSingle();
  if (planError) return json({ error: planError.message }, 500);
  // 승인 전 초안 칸으로도 시험해 볼 수 있습니다. 시험 글은 발행하지 않습니다.
  const topics = [...((planRow?.approved || []) as PlanTopic[]), ...((planRow?.draft || []) as PlanTopic[])];
  const topic = topics.find((item) => item.id === topicId);
  if (!topic) return json({ error: "편성표에 없는 칸입니다." }, 404);
  if (!topic.keyword) return json({ error: "포트폴리오 칸은 실제 작업물로 따로 만들어집니다." }, 400);

  // 검색 의도 없이 쓰면 무엇에 답하는 글인지 비교할 수 없습니다. 먼저 정하게 합니다.
  const intent = await loadSearchIntent(topic.keyword);
  if (!intent) return json({ error: "먼저 「검색 의도 정하기」를 눌러 이 검색어로 찾는 사람이 궁금한 것을 정해 주세요." }, 409);
  const writing = writingPlanFrom({
    channel: topic.channel, category: topic.category, keyword: topic.keyword,
    title: topic.title, topicId: topic.id, materials: topic.materials, intent,
  });
  const scheduleKey = `${TRIAL_PREFIX}${topicId}`;
  const now = new Date();
  const slot: EditorialSlot = {
    key: scheduleKey, channel: topic.channel,
    format: topic.channel === "naver_consulting" ? "informational" : "design_insight",
    weekday: now.getDay(), hour: now.getHours(), label: `시험 글 · ${topic.category}`,
  };
  const db = contentAdmin();
  // 같은 칸을 다시 시험하면 지난 시험 글을 지우고 새로 씁니다.
  await db.from("content_work_items").delete().eq("schedule_key", scheduleKey);
  const { error } = await db.from("content_work_items").insert({
    channel: slot.channel, format: slot.format,
    title: `[시험] ${topic.title}`, summary: "새 글쓰기 기준으로 시험 글을 쓰고 있습니다.",
    status: "creating", schedule_key: scheduleKey, created_by: user.email,
    metadata: { manual: true, trial: true, writingPlan: writing },
  });
  if (error) return json({ error: error.message }, 500);

  let failure: string | null = null;
  try {
    await runBudgetedGeminiAutomation({
      operation: "content-generate", actor: user.email, plannedCalls: 6,
    }, () => generateContentWorkItem(slot, scheduleKey, { writing }));
  } catch (generationError) {
    failure = generationError instanceof GeminiAutomationBlocked || generationError instanceof Error
      ? generationError.message : "시험 글을 쓰지 못했습니다.";
  }
  // 잘 써졌어도 보류로 둡니다. 검토 목록에서 승인되어 발행되면 안 됩니다.
  const { data: written } = await db.from("content_work_items")
    .select("title").eq("schedule_key", scheduleKey).maybeSingle();
  await db.from("content_work_items").update({
    status: "on_hold",
    title: written?.title?.startsWith("[시험]") ? written.title : `[시험] ${written?.title || topic.title}`,
    review_note: failure ? `시험 글을 쓰지 못했습니다: ${failure}` : TRIAL_NOTE,
    updated_at: new Date().toISOString(),
  }).eq("schedule_key", scheduleKey);
  return json({ ...await state(owner), ...(failure ? { error: failure } : {}) });
}
