import { NextResponse } from "next/server";
import { authenticatedAdmin } from "@/lib/content-ops/data";
import { cleanInquiry, type InquiryRoute } from "@/lib/inquiries/source";
import { loadInquiries, recentPosts, removeManualInquiry, saveInquiry } from "@/lib/inquiries/store";

export const dynamic = "force-dynamic";
const HEADERS = { "Cache-Control": "private, no-store", Vary: "Cookie" };
const MANUAL = new Set<unknown>(["kakao", "phone", "other"]);

function json(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: HEADERS });
}

async function guarded(request: Request, job: (email: string) => Promise<Response>) {
  if (request.method !== "GET" && request.headers.get("origin") !== new URL(request.url).origin) {
    return json({ error: "요청을 알아볼 수 없습니다." }, 403);
  }
  const user = await authenticatedAdmin();
  if (!user?.email) return json({ error: "관리자 로그인이 필요합니다." }, 401);
  try {
    return await job(user.email);
  } catch (error) {
    console.error("[문의 온 곳]", error instanceof Error ? error.message : error);
    return json({ error: "문의 기록을 처리하지 못했습니다. 잠시 뒤 다시 해 주세요." }, 500);
  }
}

export async function GET(request: Request) {
  return guarded(request, async () => {
    const [items, posts] = await Promise.all([loadInquiries(90), recentPosts()]);
    return json({ items, posts });
  });
}

export async function POST(request: Request) {
  return guarded(request, async (email) => {
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body || !MANUAL.has(body.route)) return json({ error: "어디로 온 문의인지 골라 주세요." }, 400);
    const input = cleanInquiry(body, body.route as InquiryRoute);
    if (!input.heard && !input.source_key) return json({ error: "알게 된 곳이나 글 중 하나는 골라 주세요." }, 400);
    await saveInquiry(input, email);
    return json({ ok: true }, 201);
  });
}

export async function DELETE(request: Request) {
  return guarded(request, async () => {
    const id = new URL(request.url).searchParams.get("id") || "";
    if (!/^[0-9a-f-]{36}$/.test(id)) return json({ error: "지울 기록을 찾지 못했습니다." }, 400);
    return await removeManualInquiry(id) ? json({ ok: true }) : json({ error: "직접 적은 기록만 지울 수 있습니다." }, 409);
  });
}
