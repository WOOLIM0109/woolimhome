import { createClient } from "@supabase/supabase-js";
import type { ColumnPost } from "./types";
import { restoreEscapedStrong } from "@/lib/content-ops/editorial-style";
import { sanitizeGeneratedHtml } from "@/lib/security/html";

function publicClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export type PublishedColumnsResult = {
  posts: ColumnPost[];
  available: boolean;
};

export async function getPublishedColumnsResult(): Promise<PublishedColumnsResult> {
  const supabase = publicClient();
  if (!supabase) return { posts: [], available: false };

  const { data, error } = await supabase
    .from("column_posts")
    .select("*")
    .eq("published", true)
    .lte("published_at", new Date().toISOString())
    .order("published_at", { ascending: false });

  if (error) {
    console.error("Failed to load columns", error);
    return { posts: [], available: false };
  }
  return { posts: data as ColumnPost[], available: true };
}

export async function getPublishedColumns(): Promise<ColumnPost[]> {
  return (await getPublishedColumnsResult()).posts;
}

export async function getPublishedColumn(slug: string): Promise<ColumnPost | null> {
  const supabase = publicClient();
  if (!supabase) return null;

  const { data, error } = await supabase
    .from("column_posts")
    .select("*")
    .eq("slug", slug)
    .eq("published", true)
    .lte("published_at", new Date().toISOString())
    .maybeSingle();

  if (error) return null;
  return data as ColumnPost | null;
}

export function safeArticleHtml(html: string) {
  // 예전 칼럼의 FAQ 답에는 굵은 글씨 표시가 글자로 저장돼 있어 화면에 그대로 보였습니다.
  return sanitizeGeneratedHtml(restoreEscapedStrong(html));
}

export function metadataArray<T>(post: ColumnPost, key: string): T[] {
  const value = post.generation_metadata?.[key];
  return Array.isArray(value) ? value as T[] : [];
}
