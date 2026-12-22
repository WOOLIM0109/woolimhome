import { NextResponse } from "next/server";
import { authenticatedAdmin } from "@/lib/content-ops/data";
import {
  analyzeSearchIntent,
  loadSearchIntents,
  saveSearchIntent,
  SearchIntentError,
} from "@/lib/planner/search-intents";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const HEADERS = { "Cache-Control": "private, no-store", Vary: "Cookie" };
const CHANNELS = new Set(["naver_consulting", "naver_design"]);

function json(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: HEADERS });
}

function failed(error: unknown) {
  if (error instanceof SearchIntentError) return json({ error: error.message }, error.status);
  console.error("[검색 의도]", error instanceof Error ? error.message : error);
  return json({ error: "검색 의도를 처리하지 못했습니다. 잠시 뒤 다시 해 주세요." }, 500);
}

function sameOrigin(request: Request) {
  return request.headers.get("origin") === new URL(request.url).origin;
}

function text(value: unknown, limit: number) {
  return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

export async function GET(request: Request) {
  if (!await authenticatedAdmin()) return json({ error: "관리자 로그인이 필요합니다." }, 401);
  const keywords = (new URL(request.url).searchParams.get("keywords") || "").split(",").slice(0, 120);
  try {
    return json({ intents: await loadSearchIntents(keywords) });
  } catch (error) {
    return failed(error);
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({ error: "요청을 알아볼 수 없습니다." }, 403);
  const user = await authenticatedAdmin();
  if (!user?.email) return json({ error: "관리자 로그인이 필요합니다." }, 401);
  const input = await request.json().catch(() => null) as Record<string, unknown> | null;
  const keyword = text(input?.keyword, 60);
  if (!keyword) return json({ error: "검색어가 없습니다." }, 400);
  try {
    if (input?.action === "analyze") {
      const channel = text(input.channel, 40);
      if (!CHANNELS.has(channel)) return json({ error: "채널을 알아볼 수 없습니다." }, 400);
      const intent = await analyzeSearchIntent({
        keyword,
        channel,
        category: text(input.category, 40),
        title: text(input.title, 120) || null,
        actor: user.email,
        force: input.force === true,
      });
      return json({ intent });
    }
    if (input?.action === "save") {
      return json({ intent: await saveSearchIntent(keyword, input.intent, user.email) });
    }
    return json({ error: "요청을 알아볼 수 없습니다." }, 400);
  } catch (error) {
    return failed(error);
  }
}
