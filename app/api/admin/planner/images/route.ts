import { NextResponse } from "next/server";
import { authenticatedAdmin } from "@/lib/content-ops/data";
import { isItemNoteRef } from "@/lib/content-ops/case-note";
import { addPlanImage, listPlanImages, PlanImageError, removePlanImage } from "@/lib/planner/images";
import { readPlanImage, savePlanImageReading } from "@/lib/planner/image-reading";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const HEADERS = { "Cache-Control": "private, no-store", Vary: "Cookie" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: HEADERS });
}

function failed(error: unknown) {
  if (error instanceof PlanImageError) return json({ error: error.message }, error.status);
  console.error("[편성 이미지]", error instanceof Error ? error.message : error);
  return json({ error: "이미지를 처리하지 못했습니다. 잠시 뒤 다시 해 주세요." }, 500);
}

function sameOrigin(request: Request) {
  return request.headers.get("origin") === new URL(request.url).origin;
}

export async function GET(request: Request) {
  if (!await authenticatedAdmin()) return json({ error: "관리자 로그인이 필요합니다." }, 401);
  const topicIds = (new URL(request.url).searchParams.get("topicIds") || "").split(",").slice(0, 80);
  try {
    return json({ images: await listPlanImages(topicIds) });
  } catch (error) {
    return failed(error);
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({ error: "요청을 알아볼 수 없습니다." }, 403);
  const user = await authenticatedAdmin();
  if (!user?.email) return json({ error: "관리자 로그인이 필요합니다." }, 401);
  const form = await request.formData().catch(() => null);
  const topicId = form?.get("topicId");
  const files = (form?.getAll("files") || []).filter((value): value is File => value instanceof File);
  if (typeof topicId !== "string" || !files.length) return json({ error: "올릴 이미지를 골라 주세요." }, 400);
  // 후기 캡처에는 이름과 프로필 사진이 들어 있기 쉽습니다. 외주 작가에게 넘어가기 전에 확인을 받습니다.
  if (isItemNoteRef(topicId) && form?.get("masked") !== "yes") {
    return json({ error: "이름·프로필 사진·회사명을 가렸는지 확인해 주세요." }, 400);
  }
  try {
    for (const file of files) await addPlanImage(topicId, file, user.email);
    return json({ images: await listPlanImages([topicId]) });
  } catch (error) {
    return failed(error);
  }
}

/** 이미지에 담긴 내용을 AI로 읽거나(read), 직원이 고친 것을 저장합니다(save). */
export async function PATCH(request: Request) {
  if (!sameOrigin(request) || !request.headers.get("content-type")?.startsWith("application/json")) {
    return json({ error: "요청을 알아볼 수 없습니다." }, 403);
  }
  const user = await authenticatedAdmin();
  if (!user?.email) return json({ error: "관리자 로그인이 필요합니다." }, 401);
  const input = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (typeof input?.id !== "string" || !UUID.test(input.id)) return json({ error: "이미지를 알아볼 수 없습니다." }, 400);
  try {
    if (input.action === "read") return json({ images: await readPlanImage(input.id, user.email) });
    if (input.action === "save") return json({ images: await savePlanImageReading(input.id, input.reading) });
    return json({ error: "요청을 알아볼 수 없습니다." }, 400);
  } catch (error) {
    return failed(error);
  }
}

export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return json({ error: "요청을 알아볼 수 없습니다." }, 403);
  if (!await authenticatedAdmin()) return json({ error: "관리자 로그인이 필요합니다." }, 401);
  const id = new URL(request.url).searchParams.get("id") || "";
  if (!UUID.test(id)) return json({ error: "이미지를 알아볼 수 없습니다." }, 400);
  try {
    await removePlanImage(id);
    return json({ ok: true });
  } catch (error) {
    return failed(error);
  }
}
