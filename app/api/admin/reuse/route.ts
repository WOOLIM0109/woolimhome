import { NextResponse } from "next/server";
import { authenticatedAdmin } from "@/lib/content-ops/data";
import { GeminiAutomationBlocked } from "@/lib/gemini/automation";
import { createReuse, loadReuseItems, ReuseError, saveReuse } from "@/lib/reuse/store";

export const dynamic = "force-dynamic";
// 칼럼은 조사와 확인까지 몇 분이 걸립니다.
export const maxDuration = 300;

const HEADERS = { "Cache-Control": "private, no-store", Vary: "Cookie" };

function json(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: HEADERS });
}

function failed(error: unknown) {
  if (error instanceof ReuseError) return json({ error: error.message }, error.status);
  if (error instanceof GeminiAutomationBlocked) return json({ error: error.message }, 409);
  console.error("[다시 쓰기]", error instanceof Error ? error.message : error);
  return json({ error: "처리하지 못했습니다. 잠시 뒤 다시 해 주세요." }, 500);
}

export async function GET() {
  if (!await authenticatedAdmin()) return json({ error: "관리자 로그인이 필요합니다." }, 401);
  try {
    return json({ items: await loadReuseItems() });
  } catch (error) {
    return failed(error);
  }
}

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin
    || !request.headers.get("content-type")?.startsWith("application/json")) {
    return json({ error: "요청을 알아볼 수 없습니다." }, 403);
  }
  const user = await authenticatedAdmin();
  if (!user?.email) return json({ error: "관리자 로그인이 필요합니다." }, 401);
  const input = await request.json().catch(() => null) as Record<string, unknown> | null;
  try {
    if (input?.action === "create") return json({ draft: await createReuse(input.id, input.channel, user.email) }, 201);
    if (input?.action === "save") return json({ draft: await saveReuse(input.id, input.channel, input.body, user.email) });
    return json({ error: "요청을 알아볼 수 없습니다." }, 400);
  } catch (error) {
    return failed(error);
  }
}
