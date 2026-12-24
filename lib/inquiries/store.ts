import { createAdminClient } from "@/lib/supabase/admin";
import type { Inquiry, InquiryInput } from "./source";

export async function saveInquiry(input: InquiryInput, createdBy: string | null = null) {
  const { error } = await createAdminClient().from("content_inquiries").insert({ ...input, created_by: createdBy });
  if (error) throw new Error(error.message);
}

/** 표시(schedule_key 또는 item-id)로 글을 찾습니다. */
export async function postsBySourceKey(keys: string[]) {
  const unique = [...new Set(keys)];
  const result: Record<string, { title: string; keyword: string | null }> = {};
  if (!unique.length) return result;
  const db = createAdminClient();
  const ids = unique.filter((key) => /^item-[0-9a-f-]{36}$/.test(key)).map((key) => key.slice(5));
  const [byKey, byId] = await Promise.all([
    db.from("content_work_items").select("id,schedule_key,title,metadata").in("schedule_key", unique),
    ids.length ? db.from("content_work_items").select("id,schedule_key,title,metadata").in("id", ids) : { data: [], error: null },
  ]);
  const error = byKey.error || byId.error;
  if (error) throw new Error(error.message);
  const entry = (row: { title: string; metadata: unknown }) => ({
    title: row.title,
    keyword: (row.metadata as { writingPlan?: { keyword?: string | null } } | null)?.writingPlan?.keyword || null,
  });
  for (const row of byKey.data || []) result[row.schedule_key as string] = entry(row);
  for (const row of byId.data || []) result[`item-${row.id}`] = entry(row);
  return result;
}

export async function loadInquiries(days: number): Promise<Inquiry[]> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const { data, error } = await createAdminClient().from("content_inquiries")
    .select("*").gte("received_at", since).order("received_at", { ascending: false }).limit(1000);
  if (error) throw new Error(error.message);
  const rows = (data || []) as Inquiry[];
  const posts = await postsBySourceKey(rows.flatMap((row) => (row.source_key ? [row.source_key] : [])));
  return rows.map((row) => ({ ...row, title: (row.source_key && posts[row.source_key]?.title) || null }));
}

/** 직원이 잘못 적은 것만 지웁니다. 폼에서 들어온 기록은 지울 수 없습니다. */
export async function removeManualInquiry(id: string) {
  const { data, error } = await createAdminClient().from("content_inquiries")
    .delete().eq("id", id).not("created_by", "is", null).select("id");
  if (error) throw new Error(error.message);
  return Boolean(data?.length);
}

/** 카톡·전화 문의를 적을 때 고를 최근 글. */
export async function recentPosts() {
  const { data, error } = await createAdminClient().from("content_work_items")
    .select("schedule_key,title,scheduled_at").in("channel", ["naver_consulting", "naver_design"])
    .in("status", ["approved", "naver_ready", "scheduled", "published"]).not("schedule_key", "is", null)
    .order("scheduled_at", { ascending: false }).limit(60);
  if (error) throw new Error(error.message);
  return (data || []).map((row) => ({ key: row.schedule_key as string, title: row.title as string, date: String(row.scheduled_at || "").slice(0, 10) }));
}
