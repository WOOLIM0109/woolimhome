import { NextResponse } from "next/server";
import { authenticatedAdmin } from "@/lib/content-ops/data";
import { CaseNoteError, loadCaseNotes, saveCaseNote } from "@/lib/planner/case-notes";

export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "private, no-store", Vary: "Cookie" };

function json(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: HEADERS });
}

function failed(error: unknown) {
  if (error instanceof CaseNoteError) return json({ error: error.message }, error.status);
  console.error("[사례 메모]", error instanceof Error ? error.message : error);
  return json({ error: "메모를 처리하지 못했습니다. 잠시 뒤 다시 해 주세요." }, 500);
}

export async function GET(request: Request) {
  if (!await authenticatedAdmin()) return json({ error: "관리자 로그인이 필요합니다." }, 401);
  const refs = (new URL(request.url).searchParams.get("refs") || "").split(",").slice(0, 120);
  try {
    return json({ notes: await loadCaseNotes(refs) });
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
    return json({ note: await saveCaseNote(input?.ref, input?.note, user.email) });
  } catch (error) {
    return failed(error);
  }
}
