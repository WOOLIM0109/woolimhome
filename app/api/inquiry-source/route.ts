import { NextResponse } from "next/server";
import { cleanInquiry } from "@/lib/inquiries/source";
import { saveInquiry } from "@/lib/inquiries/store";
import { createRateLimiter, requesterKey } from "@/lib/rate-limit";

export const runtime = "nodejs";

/**
 * 상담요청서 폼(별도 프로젝트)의 서버가 「어디서 온 문의인지」만 알려 주는 자리.
 *
 * 이름·연락처·문의 내용은 받지 않고, 와도 버립니다. 그래서 열쇠 없이 열어 둡니다.
 * 지어낸 값을 보내면 집계가 조금 틀어질 뿐, 새어 나갈 것도 바깥으로 나가는 비용도 없습니다.
 */
const limiter = createRateLimiter({ limit: 60, windowMs: 60 * 60 * 1_000 });

export async function POST(request: Request) {
  if (!limiter.check(requesterKey(request.headers)).allowed) {
    return NextResponse.json({ ok: false }, { status: 429 });
  }
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ ok: false }, { status: 400 });
  try {
    await saveInquiry(cleanInquiry(body, "request_form"));
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[문의 온 곳]", error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
