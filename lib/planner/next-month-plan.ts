import { contentAdmin } from "@/lib/content-ops/data";
import { generateGeminiText } from "@/lib/gemini/client";
import { GEMINI_AUTOMATION_MODEL, runBudgetedGeminiAutomation } from "@/lib/gemini/automation";
import { loadInquiries, postsBySourceKey } from "@/lib/inquiries/store";
import { assignKeywords, buildMonthPlan, monthPlanPrompt, monthSlots } from "./next-month";
import { loadSearchIntents } from "./search-intents";
import { koreaToday, savePlanner, type PlannerState } from "./store";
import type { PlanTopic } from "./types";

async function inquiriesByKeyword() {
  const items = await loadInquiries(90);
  const posts = await postsBySourceKey(items.flatMap((item) => (item.source_key ? [item.source_key] : [])));
  const counts: Record<string, number> = {};
  for (const item of items) {
    const keyword = item.source_key && posts[item.source_key]?.keyword;
    if (keyword) counts[keyword] = (counts[keyword] || 0) + 1;
  }
  return counts;
}

/** 아직 편성이 없는 달의 초안을 짭니다. 초안일 뿐이고, 대표가 승인해야 글에 쓰입니다. */
export async function createMonthPlan(state: PlannerState, actor: string): Promise<"saved" | "exists"> {
  if (state.plan) return "exists";
  const { data, error } = await contentAdmin().from("content_plans").select("draft,approved")
    .lt("month", state.month).order("month", { ascending: false }).limit(6);
  if (error) throw new Error(error.message);
  const history = (data || []).flatMap((row) => (
    Array.isArray(row.approved) && row.approved.length ? row.approved : row.draft) as PlanTopic[]);
  const slots = assignKeywords({
    slots: monthSlots(state.month), keywords: state.keywords, history,
    // 문의 기록을 못 읽어도 편성은 짭니다.
    inquiries: await inquiriesByKeyword().catch(() => ({})),
  });
  if (!slots.some((slot) => slot.keyword)) throw new Error("편성에 쓸 검색어가 없습니다.");
  const intents = await loadSearchIntents(slots.map((slot) => slot.keyword?.keyword || ""));
  const { text } = await runBudgetedGeminiAutomation({
    operation: "month-plan", actor, plannedCalls: 1, estimatedInputTokens: 6_000, estimatedOutputTokens: 8_000,
  }, () => generateGeminiText({
    model: GEMINI_AUTOMATION_MODEL,
    parts: [{ text: monthPlanPrompt({ month: state.month, today: koreaToday(), slots, intents, policyChanges: state.policyChanges }) }],
    generationConfig: { temperature: 0.4, maxOutputTokens: 16_000, responseMimeType: "application/json" },
    timeoutMs: 100_000,
  }));
  const saved = await savePlanner({
    actor, action: "draft-plan", plan: buildMonthPlan(state.month, slots, text), planVersion: 0, board: null, boardVersion: 0,
  });
  return saved === "conflict" ? "exists" : "saved";
}
