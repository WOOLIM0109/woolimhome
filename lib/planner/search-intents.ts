import { contentAdmin } from "@/lib/content-ops/data";
import { generateGeminiText } from "@/lib/gemini/client";
import { GEMINI_AUTOMATION_MODEL, GeminiAutomationBlocked, runBudgetedGeminiAutomation } from "@/lib/gemini/automation";
import {
  naverTopPosts,
  normalizeKeyword,
  parseSearchIntentReply,
  sanitizeSearchIntent,
  searchIntentRequestPrompt,
  type SearchIntent,
} from "@/lib/content-ops/search-intent";
import { koreaToday } from "./store";
import { PORTFOLIO_KEYWORDS } from "@/lib/content-ops/portfolio-writing-rules";
import type { PlanTopic } from "./types";

/**
 * 검색어마다 하나씩 둡니다. 같은 검색어를 다음 달에 또 쓰면 그대로 씁니다.
 * 직원이 고친 것은 AI가 다시 정할 때 덮어쓰지 않습니다(덮어쓰려면 화면에서 확인).
 */
export async function loadSearchIntents(keywords: string[]) {
  const keys = [...new Set(keywords.map(normalizeKeyword).filter(Boolean))].slice(0, 120);
  if (!keys.length) return {} as Record<string, SearchIntent>;
  const { data, error } = await contentAdmin()
    .from("content_search_intents").select("keyword,intent").in("keyword", keys);
  if (error) throw new Error(error.message);
  const result: Record<string, SearchIntent> = {};
  for (const row of data || []) result[row.keyword as string] = row.intent as SearchIntent;
  return result;
}

export async function loadSearchIntent(keyword: string | null | undefined) {
  if (!keyword) return null;
  const intents = await loadSearchIntents([keyword]);
  return intents[normalizeKeyword(keyword)] || null;
}

async function storeIntent(keyword: string, intent: SearchIntent) {
  const { error } = await contentAdmin().from("content_search_intents").upsert({
    keyword: normalizeKeyword(keyword),
    intent,
    source: intent.source,
    updated_by: intent.updatedBy,
    updated_at: new Date().toISOString(),
  }, { onConflict: "keyword" });
  if (error) throw new Error(error.message);
}

export class SearchIntentError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

/** AI가 검색해 보고 정합니다. 30초~1분 걸립니다. */
export async function analyzeSearchIntent(input: {
  keyword: string;
  channel: string;
  category: string;
  title: string | null;
  actor: string | null;
  force?: boolean;
}) {
  const keyword = normalizeKeyword(input.keyword);
  if (!keyword) throw new SearchIntentError("검색어가 없습니다.");
  const existing = await loadSearchIntent(keyword);
  if (existing?.source === "staff" && !input.force) {
    throw new SearchIntentError("직원이 고친 검색 의도가 있습니다. 덮어쓰려면 확인해 주세요.", 409);
  }
  // 다른 자동 작업과 같은 사용량 한도 안에서 부릅니다. 넘으면 이유를 그대로 돌려줍니다.
  const result = await runBudgetedGeminiAutomation({
    operation: "search-intent",
    actor: input.actor || "cron",
    plannedCalls: 1,
    estimatedInputTokens: 4_000,
    estimatedOutputTokens: 6_000,
  }, () => generateGeminiText({
    model: GEMINI_AUTOMATION_MODEL,
    parts: [{ text: searchIntentRequestPrompt({ ...input, keyword: input.keyword, today: koreaToday() }) }],
    tools: [{ google_search: {} }],
    // 모델이 생각하는 데도 이 한도를 씁니다. 2,000으로 잡았을 때 답이 잘려 네 건 모두 읽지 못했습니다(12/23).
    generationConfig: { temperature: 0.2, maxOutputTokens: 10_000 },
    timeoutMs: 90_000,
  })).catch((error) => {
    if (error instanceof GeminiAutomationBlocked) throw new SearchIntentError(error.message, 429);
    throw error;
  });
  const intent = sanitizeSearchIntent(parseSearchIntentReply(result.text), {
    source: "ai",
    updatedBy: input.actor,
    topTitles: naverTopPosts(keyword).posts.map((post) => post.title),
  });
  if (!intent) {
    console.error("[검색 의도] 답을 읽지 못함", keyword, result.text.length, result.text.slice(0, 300));
    throw new SearchIntentError("AI 답에서 검색 의도를 읽지 못했습니다. 다시 눌러 주세요.", 502);
  }
  await storeIntent(keyword, intent);
  return intent;
}

/** 직원이 고친 것을 저장합니다. */
export async function saveSearchIntent(keyword: string, value: unknown, actor: string) {
  const key = normalizeKeyword(keyword);
  if (!key) throw new SearchIntentError("검색어가 없습니다.");
  const existing = await loadSearchIntent(key);
  const intent = sanitizeSearchIntent(value, {
    source: "staff",
    updatedBy: actor,
    topTitles: existing?.topTitles || naverTopPosts(key).posts.map((post) => post.title),
  });
  if (!intent) throw new SearchIntentError("질문과 꼭 답할 것을 하나 이상 적어 주세요.");
  await storeIntent(key, intent);
  return intent;
}

/**
 * 승인된 편성 중 곧 쓸 칸의 의도가 비어 있으면 채웁니다. 크론이 부릅니다.
 *
 * 한 번에 하나만 합니다. 글 쓰는 시간과 겹치지 않게 부르는 쪽이 시간을 고릅니다.
 */
export async function fillUpcomingSearchIntents(options: { days?: number; max?: number } = {}) {
  const today = koreaToday();
  const until = new Date(`${today}T00:00:00Z`);
  until.setUTCDate(until.getUTCDate() + (options.days ?? 42));
  const last = until.toISOString().slice(0, 10);
  const { data, error } = await contentAdmin().from("content_plans").select("draft,approved")
    .gte("month", today.slice(0, 7)).lte("month", last.slice(0, 7));
  if (error) throw new Error(error.message);
  const topics = (data || []).flatMap((row) => (
    // 승인 전 초안도 봅니다. 인터뷰 질문지가 승인보다 먼저 나오기 때문입니다.
    (Array.isArray(row.approved) && row.approved.length ? row.approved : row.draft || []) as PlanTopic[]))
    .filter((topic) => topic.keyword && topic.date >= today && topic.date <= last)
    .sort((a, b) => a.date.localeCompare(b.date));
  // 포트폴리오 글은 편성 칸이 없어 검색어를 작업물 종류로 고릅니다. 그 검색어들도 미리 채워 둡니다.
  const portfolioTopics = PORTFOLIO_KEYWORDS.map((keyword) => ({
    keyword, channel: "naver_design", category: "포트폴리오", title: null as string | null,
  }));
  const candidates = [
    ...topics.map((topic) => ({ keyword: topic.keyword as string, channel: topic.channel, category: topic.category, title: topic.title as string | null })),
    ...portfolioTopics,
  ];
  const known = await loadSearchIntents(candidates.map((topic) => topic.keyword));
  const seen = new Set<string>();
  const missing = candidates.filter((topic) => {
    const key = normalizeKeyword(topic.keyword);
    if (known[key] || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const filled: string[] = [];
  for (const topic of missing.slice(0, options.max ?? 1)) {
    await analyzeSearchIntent({
      keyword: topic.keyword, channel: topic.channel, category: topic.category,
      title: topic.title, actor: "automation@woolimcompany.kr",
    });
    filled.push(topic.keyword);
  }
  return { filled, remaining: Math.max(0, missing.length - filled.length) };
}
