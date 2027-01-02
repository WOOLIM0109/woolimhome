import { contentAdmin } from "@/lib/content-ops/data";
import { GEMINI_AUTOMATION_MODEL, runBudgetedGeminiAutomation } from "@/lib/gemini/automation";
import { generateGeminiText } from "@/lib/gemini/client";
import { isVisibleToPartner, PARTNER_CHANNELS } from "@/lib/partner-portal";
import { listPlanImages } from "@/lib/planner/images";
import {
  IMAGE_REQUEST_SCHEMA, imageRequestPrompt, imageRequestSignature, needsImageRequests, readImageRequests,
  type ImageRequestRecord,
} from "./image-requests";

/** 외주가 아직 올리지 않은 글의 상태. */
const WAITING = ["approved", "naver_ready", "scheduled"];
const COLUMNS = "id,channel,format,title,status,metadata,updated_at";
const LOOKBACK_DAYS = 30;
const TIMEOUT_MS = 50_000;

type Row = {
  id: string; channel: string; format: string; title: string; status: string; updated_at: string;
  metadata: (NonNullable<Parameters<typeof isVisibleToPartner>[0]["metadata"]> & {
    generated?: { bodyHtml?: unknown; sourceUrls?: unknown } | null;
    writingPlan?: { topicId?: string | null };
    imageRequests?: ImageRequestRecord;
    trial?: boolean;
  }) | null;
};

/** 포트폴리오는 완성된 작업 이미지가 따라가므로 부탁할 것이 없습니다. */
function wantsRequests(row: Row) {
  return row.format !== "portfolio" && WAITING.includes(row.status) && row.metadata?.trial !== true
    && typeof row.metadata?.generated?.bodyHtml === "string" && isVisibleToPartner(row);
}

async function fillRow(row: Row, actor: string): Promise<"made" | "failed" | "kept"> {
  const generated = row.metadata?.generated;
  const topicId = row.metadata?.writingPlan?.topicId;
  const input = {
    title: row.title,
    bodyHtml: String(generated?.bodyHtml || ""),
    sourceUrls: Array.isArray(generated?.sourceUrls) ? generated.sourceUrls as string[] : [],
    images: typeof topicId === "string" ? await listPlanImages([topicId]) : [],
  };
  const signature = imageRequestSignature(input);
  const before = row.metadata?.imageRequests;
  if (!needsImageRequests(before, signature)) return "kept";

  const result = await runBudgetedGeminiAutomation({
    operation: "partner-image-requests", actor, plannedCalls: 1,
    estimatedInputTokens: 7_000, estimatedOutputTokens: 4_000,
  }, () => generateGeminiText({
    model: GEMINI_AUTOMATION_MODEL,
    parts: [{ text: imageRequestPrompt(input) }],
    generationConfig: {
      responseMimeType: "application/json", responseSchema: IMAGE_REQUEST_SCHEMA,
      temperature: 0.3, maxOutputTokens: 8_000,
    },
    timeoutMs: TIMEOUT_MS,
    attempts: 1,
  }));
  const made = readImageRequests(result.text, input);
  const record: ImageRequestRecord = {
    signature,
    status: made ? "ready" : "failed",
    attempts: (before?.signature === signature ? before.attempts : 0) + 1,
    createdAt: new Date().toISOString(),
    requests: made?.requests || [],
    placements: made?.placements || {},
  };
  /*
   * 그 사이 사람이 글을 고쳤으면 저장하지 않습니다. 고친 내용을 옛것으로 덮으면 안 됩니다.
   * updated_at 은 그대로 둡니다. 바꾸면 화면을 열어 둔 사람의 저장이 막힙니다.
   */
  const { data, error } = await contentAdmin().from("content_work_items")
    .update({ metadata: { ...row.metadata, imageRequests: record } })
    .eq("id", row.id).eq("updated_at", row.updated_at).select("id");
  if (error) throw new Error(error.message);
  return made && data?.length ? "made" : "failed";
}

/** 승인 직후 한 편. 실패해도 승인에는 영향이 없고, 정기 작업이 다시 시도합니다. */
export async function fillImageRequestsFor(id: string, actor: string) {
  try {
    const { data, error } = await contentAdmin().from("content_work_items").select(COLUMNS).eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    if (data && wantsRequests(data as Row)) await fillRow(data as Row, actor);
  } catch (error) {
    console.error("[이미지 부탁 목록]", error instanceof Error ? error.message : error);
  }
}

/** 빠진 글과 고친 글을 정기 작업이 채웁니다. */
export async function fillWaitingImageRequests(options: { max: number }) {
  const since = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000).toISOString();
  const { data, error } = await contentAdmin().from("content_work_items").select(COLUMNS)
    .in("channel", PARTNER_CHANNELS).in("status", WAITING).neq("format", "portfolio")
    .gte("scheduled_at", since).order("scheduled_at", { ascending: true });
  if (error) throw new Error(error.message);
  const outcome = { made: 0, failed: 0 };
  for (const row of (data || []) as Row[]) {
    if (outcome.made + outcome.failed >= options.max) break;
    if (!wantsRequests(row)) continue;
    const result = await fillRow(row, "cron");
    if (result !== "kept") outcome[result] += 1;
  }
  return outcome;
}
