import { NextResponse } from "next/server";
import { isOwner } from "@/lib/auth";
import { authenticatedAdmin } from "@/lib/content-ops/data";
import { PlannerActionError, runPlannerAction } from "@/lib/planner/actions";
import { GeminiAutomationBlocked } from "@/lib/gemini/automation";
import { approvalMail, sendApprovalMail, testMail } from "@/lib/planner/approval-mail";
import { createMonthPlan } from "@/lib/planner/next-month-plan";
import { loadPlanner, savePlanner } from "@/lib/planner/store";

export const dynamic = "force-dynamic";
// 다음 달 초안은 AI가 제목을 쓰는 동안 1~2분 걸립니다.
export const maxDuration = 180;

const HEADERS = { "Cache-Control": "private, no-store", Vary: "Cookie" };

function json(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: HEADERS });
}

function failed(error: unknown) {
  if (error instanceof GeminiAutomationBlocked) return json({ error: error.message }, 429);
  if (error instanceof PlannerActionError) return json({ error: error.message }, error.status);
  console.error("[편성]", error instanceof Error ? error.message : error);
  return json({ error: "편성 자료를 처리하지 못했습니다. 잠시 뒤 다시 눌러 주세요." }, 500);
}

export async function GET(request: Request) {
  const user = await authenticatedAdmin();
  if (!user) return json({ error: "관리자 로그인이 필요합니다." }, 401);
  try {
    const state = await loadPlanner(new URL(request.url).searchParams.get("month"));
    return json({ ...state, owner: isOwner(user.email) });
  } catch (error) {
    return failed(error);
  }
}

export async function POST(request: Request) {
  // 다른 사이트에 심어 둔 양식이 로그인된 브라우저를 빌려 승인하지 못하게 합니다.
  if (request.headers.get("origin") !== new URL(request.url).origin
    || !request.headers.get("content-type")?.startsWith("application/json")) {
    return json({ error: "요청을 알아볼 수 없습니다." }, 403);
  }
  const user = await authenticatedAdmin();
  if (!user?.email) return json({ error: "관리자 로그인이 필요합니다." }, 401);
  try {
    const input = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!input || typeof input !== "object" || typeof input.month !== "string") {
      throw new PlannerActionError("요청을 알아볼 수 없습니다.");
    }
    const state = await loadPlanner(input.month);
    // 화면이 보고 있던 것과 지금 저장된 것이 다르면 누르지 않은 것으로 칩니다.
    if (state.month !== input.month || state.planVersion !== input.planVersion
      || state.boardVersion !== input.boardVersion) {
      throw new PlannerActionError("다른 사람이 먼저 고쳤습니다. 새로 불러온 내용을 확인해 주세요.", 409);
    }
    const owner = isOwner(user.email);
    // 메일 설정을 바꾼 뒤 실제로 가는지 볼 때 씁니다. 편성은 건드리지 않습니다.
    if (input.action === "test-mail") {
      if (!owner) throw new PlannerActionError("대표만 시험할 수 있습니다.", 403);
      return json({ mailed: await sendApprovalMail(testMail()) });
    }
    if (input.action === "draft-plan") {
      if (state.keywords.length === 0) throw new PlannerActionError("편성에 쓸 검색어가 없습니다.");
      if (await createMonthPlan(state, user.email) === "exists") throw new PlannerActionError("이미 편성이 있습니다.", 409);
      return json({ ...await loadPlanner(input.month), owner });
    }
    const result = runPlannerAction({ ...state, owner }, input);
    const saved = await savePlanner({
      actor: user.email, action: String(input.action), ...result,
      planVersion: state.planVersion, boardVersion: state.boardVersion,
    });
    if (saved === "conflict") {
      throw new PlannerActionError("다른 사람이 먼저 고쳤습니다. 새로 불러온 내용을 확인해 주세요.", 409);
    }
    // 대표가 직접 올린 것은 알리지 않습니다.
    const mail = owner ? null : approvalMail(String(input.action), result);
    const mailed = mail ? await sendApprovalMail(mail) : null;
    return json({ ...await loadPlanner(input.month), owner, mailed });
  } catch (error) {
    return failed(error);
  }
}
