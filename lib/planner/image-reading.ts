import sharp from "sharp";
import { contentAdmin } from "@/lib/content-ops/data";
import { IMAGE_READING_LIMIT, caseNoteProblem, cleanImageReading, imageReadingPrompt } from "@/lib/content-ops/case-note";
import { generateGeminiText } from "@/lib/gemini/client";
import { GEMINI_AUTOMATION_MODEL, GeminiAutomationBlocked, runBudgetedGeminiAutomation } from "@/lib/gemini/automation";
import { listPlanImages, PLAN_IMAGE_BUCKET, PlanImageError } from "./images";

/**
 * 직원이 올린 이미지를 AI가 읽습니다 (2026-12-25).
 *
 * 글자를 옮기고 무엇이 담겼는지 적어 둡니다. 글을 쓸 때는 이미지가 아니라 이 글을 봅니다.
 * 직원이 미리 읽어 보고 틀린 곳을 고칠 수 있게 하려는 것입니다.
 */

async function imageRow(id: string) {
  const { data, error } = await contentAdmin().from("content_plan_images")
    .select("id,topic_id,path").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new PlanImageError("이미 지운 이미지입니다.", 404);
  return data as { id: string; topic_id: string; path: string };
}

async function store(id: string, reading: string, source: "ai" | "staff") {
  const { error } = await contentAdmin().from("content_plan_images")
    .update({ reading, reading_source: source, read_at: new Date().toISOString() }).eq("id", id);
  if (error) throw new Error(error.message);
}

export async function readPlanImage(id: string, actor: string) {
  const row = await imageRow(id);
  const { data: file, error } = await contentAdmin().storage.from(PLAN_IMAGE_BUCKET).download(row.path);
  if (error || !file) throw new Error(error?.message || "이미지를 내려받지 못했습니다.");
  // 카톡 캡처는 세로로 깁니다. 글자가 뭉개지지 않게 세로는 넉넉히 둡니다.
  const picture = await sharp(Buffer.from(await file.arrayBuffer())).rotate()
    .resize({ width: 1600, height: 4000, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" }).jpeg({ quality: 88 }).toBuffer();
  const result = await runBudgetedGeminiAutomation({
    operation: "plan-image-reading", actor, plannedCalls: 1,
    estimatedInputTokens: 4_000, estimatedOutputTokens: 3_000,
  }, () => generateGeminiText({
    model: GEMINI_AUTOMATION_MODEL,
    parts: [{ text: imageReadingPrompt() }, { inlineData: { mimeType: "image/jpeg", data: picture.toString("base64") } }],
    generationConfig: { temperature: 0, maxOutputTokens: 8_000 },
    timeoutMs: 45_000,
  })).catch((failure) => {
    if (failure instanceof GeminiAutomationBlocked) throw new PlanImageError(failure.message, 429);
    throw failure;
  });
  const reading = cleanImageReading(result.text);
  if (!reading) throw new PlanImageError("이미지에서 읽은 내용이 없습니다. 다시 읽거나 직접 적어 주세요.", 502);
  await store(id, reading, "ai");
  return listPlanImages([row.topic_id]);
}

/** 직원이 고친 것을 저장합니다. 비우면 글에 쓰지 않습니다. */
export async function savePlanImageReading(id: string, value: unknown) {
  if (typeof value !== "string") throw new PlanImageError("내용을 확인해 주세요.");
  const reading = value.trim();
  if (reading.length > IMAGE_READING_LIMIT) throw new PlanImageError(`${IMAGE_READING_LIMIT.toLocaleString("ko-KR")}자까지 적을 수 있습니다.`);
  const problem = caseNoteProblem(reading, IMAGE_READING_LIMIT);
  if (problem) throw new PlanImageError(problem);
  const row = await imageRow(id);
  await store(id, reading, "staff");
  return listPlanImages([row.topic_id]);
}
