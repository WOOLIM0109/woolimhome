import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { contentAdmin } from "@/lib/content-ops/data";
import { isItemNoteRef } from "@/lib/content-ops/case-note";

/**
 * 편성 칸에 붙이는 이미지.
 *
 * 글을 쓰는 AI는 이미지를 만들지 않습니다. 실제 작업 화면이나 사례 사진은
 * 사람만 줄 수 있어서, 직원이 편성 칸에 올려 두면 외주 작가가 포스팅할 때
 * 내려받아 넣습니다. 없어도 글은 나갑니다.
 *
 * 포트폴리오는 편성 칸 대신 작업 항목(item-uuid)에 후기 이미지를 붙입니다.
 */

export const PLAN_IMAGE_BUCKET = "planner-images";
export const PLAN_IMAGE_LIMITS = { perTopic: 10, bytes: 10 * 1024 * 1024 } as const;
const TYPES: Record<string, string> = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" };
const TOPIC_ID = /^20\d{2}-\d{2}-\d{2}-naver_(consulting|design)$/;
const SIGNED_SECONDS = 60 * 60;

export type PlanImage = { id: string; topicId: string; fileName: string; url: string; createdAt: string;
  /** AI가 읽거나 직원이 고친 내용. null 이면 아직 읽지 않았습니다. */
  reading: string | null; readingSource: "ai" | "staff" | null };

export function validTopicId(value: unknown): value is string {
  return typeof value === "string" && TOPIC_ID.test(value);
}

/** 이미지를 붙일 수 있는 자리. 편성 칸이거나 포트폴리오 작업 항목. */
export function validImageRef(value: unknown): value is string {
  return validTopicId(value) || isItemNoteRef(value);
}

export class PlanImageError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export async function listPlanImages(topicIds: string[]): Promise<PlanImage[]> {
  const ids = topicIds.filter(validImageRef);
  if (!ids.length) return [];
  const db = contentAdmin();
  const { data, error } = await db.from("content_plan_images")
    .select("id,topic_id,path,file_name,created_at,reading,reading_source").in("topic_id", ids).order("created_at");
  if (error) throw new Error(error.message);
  if (!data?.length) return [];
  const { data: signed, error: signError } = await db.storage.from(PLAN_IMAGE_BUCKET)
    .createSignedUrls(data.map((row) => row.path), SIGNED_SECONDS);
  if (signError) throw new Error(signError.message);
  const urls = new Map((signed || []).map((item) => [item.path, item.signedUrl]));
  return data.flatMap((row) => {
    const url = urls.get(row.path);
    return url ? [{ id: row.id, topicId: row.topic_id, fileName: row.file_name, url, createdAt: row.created_at,
      reading: row.reading, readingSource: row.reading_source }] : [];
  });
}

export async function addPlanImage(topicId: string, file: File, actor: string) {
  if (!validImageRef(topicId)) throw new PlanImageError("이미지를 붙일 글을 알아볼 수 없습니다.");
  if (file.size <= 0) throw new PlanImageError("빈 파일입니다.");
  if (file.size > PLAN_IMAGE_LIMITS.bytes) throw new PlanImageError(`${file.name}: 한 장에 10MB를 넘을 수 없습니다.`);
  const db = contentAdmin();
  const { count, error: countError } = await db.from("content_plan_images")
    .select("id", { count: "exact", head: true }).eq("topic_id", topicId);
  if (countError) throw new Error(countError.message);
  if ((count || 0) >= PLAN_IMAGE_LIMITS.perTopic) {
    throw new PlanImageError(`글 하나에 이미지는 ${PLAN_IMAGE_LIMITS.perTopic}장까지입니다.`);
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  // 이름이나 브라우저가 알려 준 형식은 믿지 않고 내용을 열어 봅니다.
  const format = await sharp(bytes).metadata().then((meta) => meta.format).catch(() => undefined);
  const contentType = format ? TYPES[format] : undefined;
  if (!contentType) throw new PlanImageError(`${file.name}: PNG, JPG, WEBP, GIF 이미지만 올릴 수 있습니다.`);
  const extension = format === "jpeg" ? "jpg" : format;
  const path = `${topicId}/${randomUUID()}.${extension}`;
  const fileName = file.name.replace(/[\\/\u0000-\u001f]/g, "").slice(0, 200) || `image.${extension}`;
  const { error: uploadError } = await db.storage.from(PLAN_IMAGE_BUCKET)
    .upload(path, bytes, { contentType, upsert: false });
  if (uploadError) throw new Error(uploadError.message);
  const { error } = await db.from("content_plan_images").insert({
    topic_id: topicId, path, file_name: fileName, content_type: contentType,
    size_bytes: bytes.length, uploaded_by: actor,
  });
  if (error) {
    await db.storage.from(PLAN_IMAGE_BUCKET).remove([path]);
    throw new Error(error.message);
  }
}

export async function removePlanImage(id: string) {
  const db = contentAdmin();
  const { data, error } = await db.from("content_plan_images").select("path").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new PlanImageError("이미 지운 이미지입니다.", 404);
  const { error: storageError } = await db.storage.from(PLAN_IMAGE_BUCKET).remove([data.path]);
  if (storageError) throw new Error(storageError.message);
  const { error: deleteError } = await db.from("content_plan_images").delete().eq("id", id);
  if (deleteError) throw new Error(deleteError.message);
}
