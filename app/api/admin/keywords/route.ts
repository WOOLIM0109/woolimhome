import { NextResponse } from "next/server";
import { authenticatedAdmin } from "@/lib/content-ops/data";
import { decideCandidate, loadKeywordReport, refreshKeywordReport } from "@/lib/planner/keyword-report";
import { keywordToolReady } from "@/lib/planner/keyword-tool";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;
const HEADERS = { "Cache-Control": "private, no-store", Vary: "Cookie" };

function json(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: HEADERS });
}

function failed(error: unknown) {
  console.error("[검색어 보고서]", error instanceof Error ? error.message : error);
  return json({ error: "검색어 자료를 처리하지 못했습니다. 잠시 뒤 다시 해 주세요." }, 500);
}

export async function GET() {
  if (!await authenticatedAdmin()) return json({ error: "관리자 로그인이 필요합니다." }, 401);
  try {
    return json(await loadKeywordReport());
  } catch (error) {
    return failed(error);
  }
}

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "요청을 알아볼 수 없습니다." }, 403);
  const user = await authenticatedAdmin();
  if (!user?.email) return json({ error: "관리자 로그인이 필요합니다." }, 401);
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  try {
    if (body?.action === "refresh") {
      if (!keywordToolReady()) return json({ error: "네이버 검색광고 열쇠가 아직 없어 조회할 수 없습니다." }, 409);
      await refreshKeywordReport(user.email);
      return json(await loadKeywordReport());
    }
    if ((body?.action === "add" || body?.action === "skip") && typeof body.keyword === "string"
      && (body.channel === "naver_consulting" || body.channel === "naver_design")) {
      await decideCandidate({
        channel: body.channel, keyword: body.keyword, add: body.action === "add", actor: user.email,
        category: typeof body.category === "string" ? body.category : undefined,
      });
      return json(await loadKeywordReport());
    }
    return json({ error: "요청을 알아볼 수 없습니다." }, 400);
  } catch (error) {
    return failed(error);
  }
}
