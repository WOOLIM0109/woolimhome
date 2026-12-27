import { createAdminClient } from "@/lib/supabase/admin";
import type { PlanTopic } from "@/lib/planner/types";
import type { ColumnBrand } from "./brands";
import type { ColumnKeyword } from "./column-writing";

/** 주제 기획에 넘기는 검색어 수. 많으면 지시문만 길어지고 고르는 데는 도움이 안 됩니다. */
const KEYWORD_LIMIT = 200;

/** 칼럼이 고를 수 있는 검색어. 이번 달 블로그와 최근 칼럼이 쓴 말은 뺍니다. 같은 질문에 두 번 답하지 않으려는 것입니다. */
export async function loadColumnKeywords(
  recentPosts: { generation_metadata?: Record<string, unknown> | null }[],
  brand: ColumnBrand = "consulting",
): Promise<ColumnKeyword[]> {
  const db = createAdminClient();
  const month = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" }).slice(0, 7);
  const [keywords, plan] = await Promise.all([
    db.from("content_keywords").select("category,keyword,monthly_search").eq("channel", brand === "design" ? "naver_design" : "naver_consulting")
      .order("monthly_search", { ascending: false }).limit(500),
    db.from("content_plans").select("draft,approved").eq("month", month).maybeSingle(),
  ]);
  if (keywords.error) throw new Error(keywords.error.message);
  const approved = (plan.data?.approved || []) as PlanTopic[];
  const topics = approved.length ? approved : (plan.data?.draft || []) as PlanTopic[];
  const used = new Set([
    ...topics.map((topic) => topic.keyword),
    ...recentPosts.map((post) => (post.generation_metadata?.writing as { keyword?: string } | undefined)?.keyword),
  ]);
  return (keywords.data || [])
    .filter((row) => !used.has(row.keyword))
    .slice(0, KEYWORD_LIMIT)
    .map((row) => ({ category: row.category as string, keyword: row.keyword as string, monthlySearch: Number(row.monthly_search || 0) }));
}
