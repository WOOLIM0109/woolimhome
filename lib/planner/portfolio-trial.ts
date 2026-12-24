import { contentAdmin } from "@/lib/content-ops/data";
import { runBudgetedGeminiAutomation } from "@/lib/gemini/automation";
import { createPortfolioDraft } from "@/lib/portfolio/draft";
import type { GeneratedPortfolioAsset } from "@/lib/portfolio/mockup";
import type { PortfolioVisualReview } from "@/lib/portfolio/visual-review";
import { parseLocalRedactionManifest } from "@/lib/portfolio/redaction-proof";
import { manifestPublicTitles } from "@/lib/pc-worker/redaction-manifest";
import { portfolioKeywordFor, portfolioWritingFrom } from "@/lib/content-ops/portfolio-writing-rules";
import { itemNoteRef } from "@/lib/content-ops/case-note";
import { loadCaseMaterial } from "./case-notes";
import { analyzeSearchIntent, loadSearchIntent } from "./search-intents";
import { TRIAL_NOTE, TRIAL_PREFIX } from "./writing-trials";

/** 포트폴리오 시험 글의 편성 칸 자리. 실제 편성 칸 id 와 겹치지 않습니다. */
export const PORTFOLIO_TRIAL_PREFIX = `${TRIAL_PREFIX}portfolio-`;

export class PortfolioTrialError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

function isAsset(value: unknown): value is GeneratedPortfolioAsset {
  if (!value || typeof value !== "object") return false;
  const asset = value as Record<string, unknown>;
  return (asset.kind === "thumbnail" || asset.kind === "body_image")
    && typeof asset.url === "string" && typeof asset.bucket === "string" && typeof asset.path === "string";
}

/**
 * 이미 목업까지 끝난 최근 포트폴리오로 새 기준 글을 시험해 봅니다.
 *
 * 저장된 완성 목업(가림 처리가 끝나 블로그에 그대로 올라갈 그림)만 씁니다. 원본 PPT를
 * 다시 열거나 목업을 다시 만들지 않습니다. 원래 글은 건드리지 않고, 시험 글은 따로
 * 보류로 저장해 「글쓰기 기준」 탭에서 원래 글과 나란히 봅니다.
 */
export async function writePortfolioTrial(actor: string) {
  const db = contentAdmin();
  const { data: items, error } = await db.from("content_work_items")
    .select("id,title,schedule_key,metadata")
    .eq("channel", "naver_design").eq("format", "portfolio")
    .not("metadata->generated", "is", null)
    .not("schedule_key", "like", `${TRIAL_PREFIX}%`)
    .order("created_at", { ascending: false }).limit(10);
  if (error) throw new Error(error.message);
  const source = (items || []).find((item) => {
    const metadata = (item.metadata || {}) as Record<string, unknown>;
    return metadata.portfolioReview && Array.isArray(metadata.portfolioAssets)
      && metadata.portfolioAssets.some(isAsset);
  });
  if (!source) throw new PortfolioTrialError("목업까지 끝난 포트폴리오가 없습니다.", 404);
  const metadata = source.metadata as Record<string, unknown>;
  const review = metadata.portfolioReview as PortfolioVisualReview;
  const assets = (metadata.portfolioAssets as unknown[]).filter(isAsset);

  // 장표에서 읽은 공개용 제목. 없으면 문서 종류만으로 검색어를 고릅니다.
  const { data: jobs } = await db.from("content_jobs")
    .select("result").eq("work_item_id", source.id).not("result->localRedactionManifest", "is", null)
    .order("updated_at", { ascending: false }).limit(1);
  const raw = (jobs?.[0]?.result as Record<string, unknown> | undefined)?.localRedactionManifest;
  const slideCount = raw && typeof raw === "object" ? Number((raw as { slideCount?: unknown }).slideCount) : 0;
  const manifest = raw ? parseLocalRedactionManifest(raw, slideCount) : null;
  const publicTitles = manifest ? manifestPublicTitles(manifest) : [];

  const keyword = portfolioKeywordFor(review.documentType, publicTitles);
  const intent = await loadSearchIntent(keyword) || await analyzeSearchIntent({
    keyword, channel: "naver_design", category: "포트폴리오", title: null, actor,
  });
  const writing = portfolioWritingFrom(keyword, intent, await loadCaseMaterial(itemNoteRef(source.id)));

  const scheduleKey = `${PORTFOLIO_TRIAL_PREFIX}${source.schedule_key || source.id}`;
  await db.from("content_work_items").delete().eq("schedule_key", scheduleKey);
  const base = {
    channel: "naver_design", format: "portfolio", status: "on_hold", schedule_key: scheduleKey,
    created_by: actor, title: `[시험] ${source.title}`,
  };
  const trialMetadata = {
    manual: true, trial: true, portfolioSourceId: source.id,
    writingPlan: { category: "포트폴리오", topicId: scheduleKey.slice(TRIAL_PREFIX.length), keyword, intent },
  };
  const { error: insertError } = await db.from("content_work_items").insert({
    ...base, summary: "새 글쓰기 기준으로 포트폴리오 시험 글을 쓰고 있습니다.",
    review_note: TRIAL_NOTE, metadata: trialMetadata,
  });
  if (insertError) throw new Error(insertError.message);

  try {
    const { draft } = await runBudgetedGeminiAutomation({
      operation: "portfolio-draft-trial", actor, plannedCalls: 3,
      estimatedInputTokens: 60_000, estimatedOutputTokens: 60_000,
    }, () => createPortfolioDraft({ review, assets, publicTitles, writing }));
    await db.from("content_work_items").update({
      title: `[시험] ${draft.title}`, summary: draft.summary, review_note: TRIAL_NOTE,
      metadata: { ...trialMetadata, generated: draft },
      updated_at: new Date().toISOString(),
    }).eq("schedule_key", scheduleKey);
  } catch (writeError) {
    const message = writeError instanceof Error ? writeError.message : "시험 글을 쓰지 못했습니다.";
    await db.from("content_work_items").update({
      review_note: `시험 글을 쓰지 못했습니다: ${message}`, updated_at: new Date().toISOString(),
    }).eq("schedule_key", scheduleKey);
    throw new PortfolioTrialError(message, 502);
  }
  return { sourceTitle: source.title, keyword };
}
