import { createAdminClient } from "@/lib/supabase/admin";
import { EDITORIAL_SLOTS } from "./config";
import { defaultCategoryFor, NEW_BLOG_SLOTS, writingPlanFrom, type WritingPlan } from "./category-writing";
import type { EditorialSlot } from "./types";
import type { PlanTopic } from "@/lib/planner/types";
import { loadSearchIntent } from "@/lib/planner/search-intents";

export type WritingMode = "old" | "new";

/** 표가 아직 없거나 읽지 못하면 예전 기준으로 둡니다. 모르는 채로 새 기준을 켜지 않습니다. */
export async function loadWritingMode(): Promise<{ mode: WritingMode; changedAt: string | null; changedBy: string | null }> {
  const { data, error } = await createAdminClient()
    .from("content_writing_settings").select("mode,changed_at,changed_by").eq("id", true).maybeSingle();
  if (error || !data) return { mode: "old", changedAt: null, changedBy: null };
  return { mode: data.mode === "new" ? "new" : "old", changedAt: data.changed_at, changedBy: data.changed_by };
}

export async function saveWritingMode(mode: WritingMode, actor: string) {
  const { error } = await createAdminClient().from("content_writing_settings")
    .upsert({ id: true, mode, changed_by: actor, changed_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}

/** 이 기준에서 쓰는 요일표. 홈페이지 칼럼은 어느 쪽이든 그대로입니다. */
export function slotsFor(mode: WritingMode): EditorialSlot[] {
  if (mode === "old") return EDITORIAL_SLOTS;
  return [...EDITORIAL_SLOTS.filter((slot) => slot.channel === "homepage"), ...NEW_BLOG_SLOTS];
}

/** 작업 항목에 적힌 자리 키로 자리를 찾습니다. 전환 전후에 만든 항목이 섞여 있어 두 표를 다 봅니다. */
export function slotByKey(key: unknown, mode: WritingMode): EditorialSlot | undefined {
  if (typeof key !== "string") return undefined;
  return slotsFor(mode).find((slot) => slot.key === key)
    || slotsFor(mode === "new" ? "old" : "new").find((slot) => slot.key === key);
}

/** 그 달에 대표가 승인한 편성 칸 중 이 날짜·블로그 것. */
export async function approvedTopicFor(date: string, channel: string): Promise<PlanTopic | null> {
  const { data, error } = await createAdminClient()
    .from("content_plans").select("approved").eq("month", date.slice(0, 7)).maybeSingle();
  if (error || !data || !Array.isArray(data.approved)) return null;
  return (data.approved as PlanTopic[]).find((topic) => topic.date === date && topic.channel === channel) || null;
}

/**
 * 이 자리에 쓸 글의 주문을 정합니다.
 *
 * 승인된 편성 칸이 있으면 그 주제로, 없으면(12월 말처럼 편성이 없는 날) 그 요일
 * 카테고리 안에서 AI가 주제를 고릅니다. 포트폴리오 자리는 따로 돌아 여기 오지 않습니다.
 */
export async function writingPlanForSlot(slot: EditorialSlot, date: string): Promise<WritingPlan | null> {
  if (slot.channel === "homepage" || slot.format === "portfolio") return null;
  const topic = await approvedTopicFor(date, slot.channel);
  if (topic && topic.keyword) {
    return writingPlanFrom({
      channel: topic.channel, category: topic.category, keyword: topic.keyword,
      title: topic.title, topicId: topic.id, materials: topic.materials,
      // 의도를 못 읽어도 글은 씁니다. 카테고리 순서만으로 쓰게 됩니다.
      intent: await loadSearchIntent(topic.keyword).catch(() => null),
    });
  }
  const configured = NEW_BLOG_SLOTS.find((item) => item.key === slot.key);
  const category = configured ? defaultCategoryFor(configured, date) : "";
  if (!category) return null;
  return writingPlanFrom({ channel: slot.channel, category });
}
