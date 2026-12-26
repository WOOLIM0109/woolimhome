import { contentAdmin } from "@/lib/content-ops/data";
import { generateGeminiText } from "@/lib/gemini/client";
import { GEMINI_AUTOMATION_MODEL, runBudgetedGeminiAutomation } from "@/lib/gemini/automation";
import { loadInquiries, postsBySourceKey } from "@/lib/inquiries/store";
import { candidatePool, candidatePrompt, KEYWORD_CATEGORIES, matchVolumes, parseCandidates, type KeywordCandidate } from "./keyword-report-rules";
import { fetchKeywordTool, keywordToolReady } from "./keyword-tool";
import { koreaToday } from "./store";
import type { BlogChannel, PlannerKeyword, PlanTopic } from "./types";

export type KeywordRow = PlannerKeyword & {
  /** 바로 앞 조회 때의 검색량. 처음이면 null. */
  previous: number | null;
  /** 승인된 편성에서 이 검색어로 쓰는 글 수와 마지막 날짜. */
  posts: number;
  lastDate: string | null;
  inquiries: number;
};
export type KeywordReport = {
  ready: boolean;
  checkedOn: string | null;
  previousOn: string | null;
  rows: KeywordRow[];
  candidates: KeywordCandidate[];
};

async function knownKeywords(): Promise<PlannerKeyword[]> {
  const { data, error } = await contentAdmin().from("content_keywords")
    .select("channel,category,keyword,monthly_search,topic").limit(1000);
  if (error) throw new Error(error.message);
  return (data || []).map((row) => ({ channel: row.channel, category: row.category, keyword: row.keyword, monthlySearch: row.monthly_search, topic: row.topic }));
}

export async function lastKeywordCheck() {
  const { data, error } = await contentAdmin().from("content_keyword_checks")
    .select("checked_on").order("checked_on", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.checked_on as string | undefined) || null;
}

/** 검색량을 새로 조회해 적고, 같이 찾는 말 중 새로 다룰 것을 골라 둡니다. */
export async function refreshKeywordReport(actor: string) {
  const db = contentAdmin();
  const today = koreaToday();
  const known = await knownKeywords();
  const rows = await fetchKeywordTool(known.map((item) => item.keyword));
  const checked = matchVolumes(known, rows);
  if (!checked.length) throw new Error("네이버가 우리 검색어의 검색량을 돌려주지 않았습니다.");
  const history = await db.from("content_keyword_checks").upsert(checked.map((item) => ({
    channel: item.channel, keyword: item.keyword, checked_on: today, monthly_search: item.monthlySearch,
  })));
  if (history.error) throw new Error(history.error.message);
  const current = await db.from("content_keywords").upsert(checked.map((item) => ({
    channel: item.channel, keyword: item.keyword, category: item.category, monthly_search: item.monthlySearch, checked_on: today,
  })));
  if (current.error) throw new Error(current.error.message);

  // 새 검색어 고르기가 안 돼도 조회한 검색량은 남깁니다.
  let found = 0;
  try {
    const { data: decided, error } = await db.from("content_keyword_candidates").select("keyword").limit(1000);
    if (error) throw new Error(error.message);
    const pool = candidatePool(rows, [...known.map((item) => item.keyword), ...(decided || []).map((row) => row.keyword as string)]);
    if (pool.length) {
      const { text } = await runBudgetedGeminiAutomation({
        operation: "keyword-candidates", actor, plannedCalls: 1, estimatedInputTokens: 6_000, estimatedOutputTokens: 5_000,
      }, () => generateGeminiText({
        model: GEMINI_AUTOMATION_MODEL, parts: [{ text: candidatePrompt(pool) }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 10_000, responseMimeType: "application/json" },
        timeoutMs: 90_000,
      }));
      const picked = parseCandidates(text, pool);
      if (picked.length) {
        const saved = await db.from("content_keyword_candidates").upsert(picked.map((item) => ({
          channel: item.channel, keyword: item.keyword, category: item.category,
          monthly_search: item.monthlySearch, reason: item.reason, found_on: today,
        })), { onConflict: "channel,keyword", ignoreDuplicates: true });
        if (saved.error) throw new Error(saved.error.message);
      }
      found = picked.length;
    }
  } catch (error) {
    console.error("[검색어 후보]", error instanceof Error ? error.message : error);
  }
  return { checked: checked.length, found };
}

export async function loadKeywordReport(): Promise<KeywordReport> {
  const db = contentAdmin();
  const [known, checks, candidates, plans, inquiries] = await Promise.all([
    knownKeywords(),
    db.from("content_keyword_checks").select("channel,keyword,checked_on,monthly_search").order("checked_on", { ascending: false }).limit(1000),
    db.from("content_keyword_candidates").select("*").eq("status", "new").order("monthly_search", { ascending: false }),
    db.from("content_plans").select("approved").order("month", { ascending: false }).limit(12),
    loadInquiries(90),
  ]);
  const error = checks.error || candidates.error || plans.error;
  if (error) throw new Error(error.message);

  const history = new Map<string, { date: string; volume: number }[]>();
  for (const row of checks.data || []) {
    const key = `${row.channel}|${row.keyword}`;
    history.set(key, [...(history.get(key) || []), { date: row.checked_on, volume: row.monthly_search }]);
  }
  const topics = (plans.data || []).flatMap((row) => (Array.isArray(row.approved) ? row.approved as PlanTopic[] : []));
  const posts = await postsBySourceKey(inquiries.flatMap((item) => (item.source_key ? [item.source_key] : [])));
  const byKeyword = new Map<string, number>();
  for (const item of inquiries) {
    const keyword = item.source_key && posts[item.source_key]?.keyword;
    if (keyword) byKeyword.set(keyword, (byKeyword.get(keyword) || 0) + 1);
  }
  const all = [...history.values()].flat().map((item) => item.date).sort();
  const checkedOn = all[all.length - 1] || null;
  const previousDates = [...history.values()].flatMap((list) => (list[1] ? [list[1].date] : [])).sort();
  return {
    ready: keywordToolReady(),
    checkedOn,
    previousOn: previousDates[previousDates.length - 1] || null,
    rows: known.map((item) => {
      const used = topics.filter((topic) => topic.channel === item.channel && topic.keyword === item.keyword);
      return {
        ...item,
        previous: history.get(`${item.channel}|${item.keyword}`)?.[1]?.volume ?? null,
        posts: used.length,
        lastDate: used.map((topic) => topic.date).sort().at(-1) || null,
        inquiries: byKeyword.get(item.keyword) || 0,
      };
    }).sort((a, b) => b.monthlySearch - a.monthlySearch),
    candidates: (candidates.data || []).map((row) => ({
      channel: row.channel, keyword: row.keyword, category: row.category, monthlySearch: row.monthly_search, reason: row.reason,
    })),
  };
}

/** 직원이 새 검색어를 편성 목록에 넣거나 뺍니다. 넣어도 글이 바로 나가지는 않습니다. */
export async function decideCandidate(input: { channel: BlogChannel; keyword: string; category?: string; add: boolean; actor: string }) {
  const db = contentAdmin();
  const { data, error } = await db.from("content_keyword_candidates").select("*")
    .eq("channel", input.channel).eq("keyword", input.keyword).eq("status", "new").maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return false;
  if (input.add) {
    const category = input.category && KEYWORD_CATEGORIES[input.channel].includes(input.category) ? input.category : data.category;
    const added = await db.from("content_keywords").upsert({
      channel: input.channel, keyword: input.keyword, category, monthly_search: data.monthly_search, checked_on: data.found_on,
    }, { onConflict: "channel,keyword", ignoreDuplicates: true });
    if (added.error) throw new Error(added.error.message);
    const logged = await db.from("content_keyword_checks").upsert({
      channel: input.channel, keyword: input.keyword, checked_on: data.found_on, monthly_search: data.monthly_search,
    });
    if (logged.error) throw new Error(logged.error.message);
  }
  const done = await db.from("content_keyword_candidates")
    .update({ status: input.add ? "added" : "skipped", decided_by: input.actor })
    .eq("channel", input.channel).eq("keyword", input.keyword);
  if (done.error) throw new Error(done.error.message);
  return true;
}
