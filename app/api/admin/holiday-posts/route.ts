import { after, NextResponse } from "next/server";
import { authenticatedAdmin } from "@/lib/content-ops/data";
import { HolidayPostError, pendingHolidayPosts, startHolidayPost } from "@/lib/content-ops/holiday-ahead-run";
import { kstDateOf } from "@/lib/content-ops/holiday-ahead";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// 글 한 편을 그 자리에서 만듭니다.
export const maxDuration = 300;

const HEADERS = { "Cache-Control": "private, no-store", Vary: "Cookie" };

function json(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: HEADERS });
}

/** 방금 승인한 글의 예정 시각 → 한국 날짜. 없거나 이상하면 오늘부터 봅니다. */
function dayOf(value: unknown) {
  const time = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? kstDateOf(time) : undefined;
}

function failed(error: unknown) {
  if (error instanceof HolidayPostError) return json({ error: error.message }, error.status);
  console.error("[공휴일 글]", error instanceof Error ? error.message : error);
  return json({ error: "공휴일 글을 확인하지 못했습니다. 잠시 뒤 다시 해 주세요." }, 500);
}

export async function GET(request: Request) {
  if (!await authenticatedAdmin()) return json({ error: "관리자 로그인이 필요합니다." }, 401);
  const params = new URL(request.url).searchParams;
  try {
    return json({ posts: await pendingHolidayPosts({
      channel: params.get("channel") || undefined,
      after: dayOf(params.get("after")),
    }) });
  } catch (error) {
    return failed(error);
  }
}

export async function POST(request: Request) {
  const startedAt = Date.now();
  if (request.headers.get("origin") !== new URL(request.url).origin
    || !request.headers.get("content-type")?.startsWith("application/json")) {
    return json({ error: "요청을 알아볼 수 없습니다." }, 403);
  }
  const user = await authenticatedAdmin();
  if (!user?.email) return json({ error: "관리자 로그인이 필요합니다." }, 401);
  const input = await request.json().catch(() => null) as { date?: unknown; slotKey?: unknown; after?: unknown } | null;
  if (typeof input?.date !== "string" || typeof input.slotKey !== "string") return json({ error: "요청을 알아볼 수 없습니다." }, 400);
  try {
    const { write } = await startHolidayPost({
      date: input.date, slotKey: input.slotKey, after: dayOf(input.after), actor: user.email, startedAt,
    });
    if (write) after(write);
    return json({ started: true }, 202);
  } catch (error) {
    return failed(error);
  }
}
