import { NextResponse } from "next/server";
import { authorizeCron } from "@/lib/cron-auth";
import { lastKeywordCheck, refreshKeywordReport } from "@/lib/planner/keyword-report";
import { keywordToolReady } from "@/lib/planner/keyword-tool";
import { createMonthPlan } from "@/lib/planner/next-month-plan";
import { createPlanInterviewRequest, lastPlanInterviewDate } from "@/lib/planner/interview-requests";
import { dueMonthlyWork } from "@/lib/planner/monthly-work";
import { koreaToday, loadPlanner } from "@/lib/planner/store";

export const runtime = "nodejs";
export const maxDuration = 300;

const ACTOR = "automation@woolimcompany.kr";

/**
 * 다음 달 준비. 매일 새벽 돌지만 할 일이 있는 날에만 움직입니다.
 *
 * 1일부터 검색량 조회 → 2일부터 다음 달 초안 → 26일부터 인터뷰 질문지.
 * 직원 보고는 20일, 대표 승인은 25일까지라 질문지는 확정된 글로 만듭니다 (2027-01-02).
 * 하루 실패해도 다음 날 다시 합니다. 이미 만든 것은 다시 만들지 않습니다.
 */
export async function GET(request: Request) {
  const unauthorized = authorizeCron(request);
  if (unauthorized) return unauthorized;
  const today = koreaToday();
  const progress: Record<string, unknown> = { today };
  const step = async (name: string, job: () => Promise<unknown>) => {
    try {
      progress[name] = await job();
    } catch (error) {
      progress[name] = { failed: error instanceof Error ? error.message : "실패" };
      console.error("[다음 달 준비]", name, error instanceof Error ? error.message : error);
    }
  };
  await step("keywords", async () => {
    if (!keywordToolReady()) return "네이버 검색광고 열쇠 없음";
    return dueMonthlyWork(today, 1, await lastKeywordCheck()) ? refreshKeywordReport(ACTOR) : "할 일 없음";
  });
  await step("plan", async () => {
    if (!dueMonthlyWork(today, 2, null)) return "할 일 없음";
    const { months } = await loadPlanner(null);
    return createMonthPlan(await loadPlanner(months[1]), ACTOR);
  });
  await step("interview", async () => {
    if (!dueMonthlyWork(today, 26, await lastPlanInterviewDate())) return "할 일 없음";
    const result = await createPlanInterviewRequest(ACTOR);
    return result.created ? "만듦" : result.reason;
  });
  return NextResponse.json(progress);
}
