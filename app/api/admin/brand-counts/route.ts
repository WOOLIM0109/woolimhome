import { NextResponse } from "next/server";
import type { ChannelCounts } from "@/lib/admin-brands";
import { BRANDS } from "@/lib/admin-brands";
import { columnBrandOf } from "@/lib/columns/brands";
import { authenticatedAdmin, contentAdmin } from "@/lib/content-ops/data";
import { REVIEW_QUEUE_STATUS } from "@/lib/content-ops/work-queue-view";

export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "private, no-store", Vary: "Cookie" };

/** 메뉴와 전체 현황에 붙는 숫자. 글 본문은 읽지 않습니다. */
export async function GET() {
  if (!await authenticatedAdmin()) {
    return NextResponse.json({ error: "관리자 로그인이 필요합니다." }, { status: 401, headers: HEADERS });
  }
  const db = contentAdmin();
  const [reviews, columns, social] = await Promise.all([
    db.from("content_work_items").select("channel,review_note").eq("status", REVIEW_QUEUE_STATUS),
    db.from("column_posts").select("category").eq("published", false),
    db.from("content_reuse_drafts").select("channel,work_item_id,content_work_items!inner(channel)").in("channel", ["instagram", "threads"]),
  ]);
  const error = reviews.error || columns.error || social.error;
  if (error) {
    console.error("[브랜드 숫자]", error.message);
    return NextResponse.json({ error: "숫자를 불러오지 못했습니다." }, { status: 500, headers: HEADERS });
  }

  const counts: ChannelCounts = {};
  for (const brand of BRANDS.filter((item) => item.open)) {
    // 취소한 글은 검토 화면에서도 보이지 않으므로 세지 않습니다.
    counts[`${brand.id}/blog`] = {
      review: (reviews.data || []).filter((row) => row.channel === brand.blog
        && !String(row.review_note || "").startsWith("generation-cancelled:")).length,
    };
    for (const channel of ["instagram", "threads"] as const) {
      const made = ((social.data || []) as unknown as { channel: string; content_work_items: { channel: string } }[])
        .filter((row) => row.channel === channel && row.content_work_items.channel === brand.blog).length;
      counts[`${brand.id}/${channel}`] = { review: 0, made };
    }
  }
  for (const brand of ["consulting", "design"] as const) {
    counts[`${brand}/column`] = { review: (columns.data || []).filter((row) => columnBrandOf(row.category) === brand).length };
  }
  return NextResponse.json({ counts }, { headers: HEADERS });
}
