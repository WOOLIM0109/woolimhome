import { NextResponse } from "next/server";
import { authorizeCron } from "@/lib/cron-auth";
import { runFieldMappingTask } from "@/lib/program-review/field-mapping-runner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const COUNTS = ["subjects", "pending", "mapped", "empty", "failed", "calls", "remaining", "dropped"] as const;
const FLAGS = ["budgetSkipped", "stoppedForTime", "profilesSkipped", "deferred"] as const;

/** 분야 트리로 옮기기 (저장만). 숫자만 돌려준다 — 문구·회사 이름·오류 본문은 내보내지 않는다. */
export async function GET(request: Request) {
  const unauthorized = authorizeCron(request);
  if (unauthorized) {
    unauthorized.headers.set("Cache-Control", "no-store");
    return unauthorized;
  }
  try {
    const result = await runFieldMappingTask();
    const body: Record<string, number | boolean | string> = { status: result.failed ? "partial" : "completed" };
    for (const key of COUNTS) body[key] = result[key];
    for (const key of FLAGS) body[key] = result[key];
    return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ status: "failed", failed: 1 }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
