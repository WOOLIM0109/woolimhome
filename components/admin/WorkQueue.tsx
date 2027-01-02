"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, RotateCcw, Search, Sparkles, Trash2, Upload } from "lucide-react";
import StatusBadge from "./StatusBadge";
import StoryMaterials from "./StoryMaterials";
import { useHolidayPosts } from "./HolidayPosts";
import { holidayDayLabel, kstDateOf } from "@/lib/content-ops/holiday-ahead";
import { ConsistencyPanel } from "./ConsistencyPanel";
import type { ConsistencyRecord } from "@/lib/content-ops/consistency-check";
import { itemNoteRef } from "@/lib/content-ops/case-note";
import { portfolioDisplayState } from "@/lib/portfolio/display-state";
import { portfolioStallState } from "@/lib/portfolio/stall-state";
import ProductionMockupEditor from "./ProductionMockupEditor";
import type { ContentChannel, WorkflowStatus } from "@/lib/content-ops/types";
import { faqAnswerHtml, faqQuestionHtml } from "@/lib/content-ops/editorial-style";
import { formatSentenceLineBreaks } from "@/lib/content-ops/sentence-line-breaks";
import { readJsonResponse } from "@/lib/http/read-json";
import { actorLabel, statusHistoryOf } from "@/lib/content-ops/status-history";
import { CHANNELS, STATUS_LABELS } from "@/lib/content-ops/config";
import {
  filterWorkQueueItems,
  isChannelWorkspaceItem,
  isReviewQueueItem,
} from "@/lib/content-ops/work-queue-view";
import {
  PRIVATE_PORTFOLIO_SOURCE_NOTE,
  sourceSectionHtml,
} from "@/lib/content-ops/source-section";
import { HYUNDAI_MANUAL_MOCKUP_LEGACY_TITLE } from "@/lib/portfolio/hyundai-manual-mockups";

type PortfolioMockupMode = "short_psd" | "six_grid";
type PortfolioAspectClass = "16:9" | "4:3" | "4:3_portrait" | "a4_landscape" | "a4_portrait" | "mixed" | "unknown";
type PortfolioRedactionStatus = "verified" | "blocked";

type PortfolioMockupMetadata = {
  mode?: PortfolioMockupMode;
  bodyBoardCount?: number;
  aspectClass?: PortfolioAspectClass;
  selectedSlideIndexes?: number[];
  selectionReasons?: string[];
  redactionRegionCount?: number;
  redactionCoverage?: number;
  redactionStatus?: PortfolioRedactionStatus;
  redactionSummary?: {
    slideIndex?: number;
    description?: string;
    reasons?: { reason?: string; label?: string; count?: number }[];
  }[];
  manualSelectiveRedaction?: boolean;
};

type LegacyPortfolioAsset = {
  kind?: "thumbnail" | "body_image";
  slideIndexes?: number[];
  slideAspectRatio?: number;
};

type PortfolioJob = {
  id: string;
  job_type: "mockup" | "draft";
  status: string;
  next_retry_at: string | null;
  last_error_code: string | null;
  updated_at: string;
  payload?: { recoverStoredMockup?: boolean; portfolioImageSetId?: string | null };
  checkpointed?: boolean;
};

type WorkItem = {
  id: string;
  /** 어느 채널의 작업인지. 발행 완료 등록 화면을 네이버 채널에만 보여 주는 데 씁니다. */
  channel: string;
  title: string;
  summary: string;
  format: string;
  status: WorkflowStatus;
  source_label: string | null;
  source_reference?: string | null;
  scheduled_at: string | null;
  /** 아직 오지 않은 공휴일에 나갈 글이면 그날 이름. */
  holiday?: string | null;
  updated_at: string;
  review_note: string | null;
  metadata?: {
    candidateId?: string;
    /** 관리자가 고르거나 직접 쓴 표지 문구 */
    coverTitle?: { title?: string; source?: string; savedAt?: string };
    /** 관리자가 직접 올린 이미지를 쓰는 중이라는 표시 */
    manualMockupOverride?: { kind?: string; approvedAt?: string; approvedBy?: string };
    generated?: {
      bodyHtml?: string;
      faq?: {
        question: string;
        answer: string;
        displayQuestionHtml?: string;
        displayAnswerHtml?: string;
      }[];
      tags?: string[];
      sourceUrls?: string[];
    };
    portfolioReview?: {
      suitable?: boolean;
      confidence?: number;
      documentType?: string;
      industry?: string;
      reasons?: string[];
      rejectionReasons?: string[];
      sensitiveRegions?: unknown[];
    };
    validation?: { plainLength?: number; h2Count?: number; faqCount?: number; figureCount?: number; issues?: string[] };
    /** 글을 쓴 직후 앞뒤가 맞는지 본 결과. */
    consistencyCheck?: ConsistencyRecord;
    novelty?: {
      duplicate?: boolean;
      blockedReason?: "missing_knowledge" | "duplicate";
      riskScore?: number;
      threshold?: number;
      rationale?: string;
      lookbackDays?: number;
      matches?: { id: string; title: string; format: string; score: number; reasons: string[] }[];
      attempts?: { title: string; riskScore: number; duplicate: boolean; issues: string[] }[];
      plan?: {
        topicFamily?: string;
        primaryTopic?: string;
        angle?: string;
        audience?: string;
        keyEntities?: string[];
      };
    };
    /** 새 기준 글의 편성 칸. 사례 메모가 여기에 붙습니다. */
    writingPlan?: { topicId?: string | null };
    trial?: boolean;
    pendingRevision?: {
      note?: string;
      requestedAt?: string;
    };
    lastRevision?: {
      note?: string;
      appliedAt?: string;
    };
    partnerReleaseOverride?: {
      approvedAt?: string;
      approvedBy?: string;
      /** 관리자가 어떤 사유를 넘기고 보냈는지 기록 */
      overriddenReasons?: string[];
    };
    publicationValidation?: {
      duplicateLegacyUrl?: boolean;
      duplicateOf?: string;
    };
    partnerHandoff?: {
      forceApproved?: boolean;
      forceApprovalMemo?: string;
      completedAt?: string;
      completedBy?: string;
      publishedUrl?: string;
    };
    portfolioMockup?: PortfolioMockupMetadata;
    portfolioAssets?: LegacyPortfolioAsset[];
    redactionMode?: "standard" | "confidential";
    confidentialRegions?: unknown[];
    portfolioStage?: "design_completed" | "draft_retry_wait" | "draft_completed" | "draft_failed";
    /** 표지를 못 써서 다른 장표를 대표 이미지로 쓴 경우의 안내 */
    coverSubstitution?: { reason?: string; usedSourceSlideNumber?: number; notice?: string };
  };
  content_review_assets?: { id: string; asset_type: "thumbnail" | "body_image" | "article_preview"; public_url: string; sort_order?: number; review_note?: string }[];
  portfolio_jobs?: PortfolioJob[];
  cover_title_suggestions?: string[];
  /** 외주 작업실 노출 여부와 막힌 사유. 서버가 외주 화면과 같은 함수로 계산합니다. */
  partner_visibility?: {
    blockers: { code: string; message: string }[];
  };
};

const mockupModeLabels: Record<PortfolioMockupMode, string> = {
  short_psd: "장표 교체형 목업 · 본문 4장",
  six_grid: "긴 문서 · 6장 구성",
};

const aspectClassLabels: Record<PortfolioAspectClass, string> = {
  "16:9": "16:9",
  "4:3": "4:3",
  "4:3_portrait": "세로 4:3",
  a4_landscape: "A4 가로",
  a4_portrait: "A4 세로",
  mixed: "혼합 규격",
  unknown: "규격 확인 필요",
};

const formatLabels: Record<string, string> = {
  column: "칼럼",
  informational: "정보형",
  authority: "울림 콘텐츠형",
  portfolio: "포트폴리오",
  design_insight: "기획·디자인",
};

function isMockupMode(value: unknown): value is PortfolioMockupMode {
  return value === "short_psd" || value === "six_grid";
}

function isAspectClass(value: unknown): value is PortfolioAspectClass {
  return value === "16:9"
    || value === "4:3"
    || value === "4:3_portrait"
    || value === "a4_landscape"
    || value === "a4_portrait"
    || value === "mixed"
    || value === "unknown";
}

function isRedactionStatus(value: unknown): value is PortfolioRedactionStatus {
  return value === "verified" || value === "blocked";
}

function PortfolioRetryStatus({ jobs }: { jobs?: PortfolioJob[] }) {
  const [currentTime, setCurrentTime] = useState(0);
  useEffect(() => {
    const update = () => setCurrentTime(Date.now());
    const initialTimer = window.setTimeout(update, 0);
    const interval = window.setInterval(update, 60_000);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
    };
  }, []);

  const retryJobs = (jobs || []).filter((job) => (
    job.status !== "completed"
    && typeof job.next_retry_at === "string"
    && Number.isFinite(Date.parse(job.next_retry_at))
  ));
  if (!retryJobs.length) return null;

  return (
    <section className="mt-4 space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
      {retryJobs.map((job) => {
        const retryAt = Date.parse(job.next_retry_at || "");
        const stage = job.job_type === "mockup"
          ? "기밀 검수·우수 장표 선정·목업 생성"
          : "본문 초안 생성";
        const schedule = currentTime > 0 && retryAt <= currentTime
          ? "재시도 실행 대기"
          : new Date(retryAt).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" });
        return (
          <p key={job.id}>
            <strong>AI 자동 재시도 예정</strong>
            {` · ${stage} · ${schedule}`}
            {job.last_error_code ? ` · ${job.last_error_code}` : ""}
          </p>
        );
      })}
    </section>
  );
}

function safeSlideIndexes(value: unknown) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((index): index is number => (
    typeof index === "number" && Number.isInteger(index) && index >= 0
  )))];
}

function safeReasons(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.filter((reason): reason is string => typeof reason === "string" && reason.trim().length > 0);
}

function classifyAspectRatio(ratio: number): Exclude<PortfolioAspectClass, "mixed"> {
  if (Math.abs(ratio - 16 / 9) <= 0.08) return "16:9";
  if (Math.abs(ratio - 4 / 3) <= 0.06) return "4:3";
  if (Math.abs(ratio - Math.SQRT2) <= 0.06) return "a4_landscape";
  if (Math.abs(ratio - 3 / 4) <= (3 / 4) * 0.025) return "4:3_portrait";
  if (Math.abs(ratio - 1 / Math.SQRT2) <= 0.05) return "a4_portrait";
  return "unknown";
}

function legacyAspectClass(assets: LegacyPortfolioAsset[]): PortfolioAspectClass | undefined {
  const aspectClasses = new Set(assets
    .map((asset) => asset.slideAspectRatio)
    .filter((ratio): ratio is number => typeof ratio === "number" && Number.isFinite(ratio) && ratio > 0)
    .map(classifyAspectRatio));
  if (!aspectClasses.size) return undefined;
  if (aspectClasses.size > 1) return "mixed";
  return [...aspectClasses][0];
}

function legacyMockupMode(assets: LegacyPortfolioAsset[]): PortfolioMockupMode | undefined {
  const bodyAssets = assets.filter((asset) => asset.kind === "body_image");
  if (bodyAssets.length >= 5 || bodyAssets.some((asset) => safeSlideIndexes(asset.slideIndexes).length >= 6)) {
    return "six_grid";
  }
  if (bodyAssets.length === 4) return "short_psd";
  return undefined;
}

/**
 * 단계마다 언제 넘어갔는지 보여 줍니다.
 *
 * 표에는 updated_at 하나뿐이고 그건 덮어씁니다. 그래서 "어제 10시 글이 왜
 * 안 나왔지" 를 알아보려면 매번 저장소에 직접 질의해야 했습니다.
 *
 * 이 기능이 생기기 전에 만들어진 글은 기록이 없습니다. 그때는 빈 표 대신
 * 아무것도 그리지 않습니다. 빈 표를 보여 주면 고장으로 읽힙니다.
 */
function StatusTimeline({ metadata }: { metadata?: WorkItem["metadata"] }) {
  const history = statusHistoryOf(metadata);
  if (!history.length) return null;
  return (
    <dl className="mt-3 grid grid-cols-[auto_auto_1fr] gap-x-3 gap-y-1 text-xs text-[var(--muted)]">
      {history.map((change) => (
        <div key={`${change.status}-${change.at}`} className="contents">
          <dt className="font-bold text-[var(--foreground)]">
            {STATUS_LABELS[change.status] || change.status}
          </dt>
          <dd>
            {new Date(change.at).toLocaleString("ko-KR", {
              timeZone: "Asia/Seoul",
              month: "2-digit",
              day: "2-digit",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </dd>
          <dd className="truncate">{actorLabel(change.by)}</dd>
        </div>
      ))}
    </dl>
  );
}

function PortfolioMockupDetails({ metadata }: { metadata?: WorkItem["metadata"] }) {
  if (!metadata) return null;

  const mockup = metadata.portfolioMockup;
  const legacyAssets = Array.isArray(metadata.portfolioAssets) ? metadata.portfolioAssets : [];
  const legacySlideIndexes = safeSlideIndexes(legacyAssets.flatMap((asset) => safeSlideIndexes(asset.slideIndexes)));
  const selectedSlideIndexes = safeSlideIndexes(mockup?.selectedSlideIndexes);
  const selectedSlideCount = selectedSlideIndexes.length || legacySlideIndexes.length;
  const bodyBoardCount = typeof mockup?.bodyBoardCount === "number"
    && Number.isInteger(mockup.bodyBoardCount)
    && mockup.bodyBoardCount >= 1
    && mockup.bodyBoardCount <= 5
    ? mockup.bodyBoardCount
    : legacyAssets.filter((asset) => asset.kind === "body_image").length || undefined;
  const selectionReasons = safeReasons(mockup?.selectionReasons);
  const mode = isMockupMode(mockup?.mode) ? mockup.mode : legacyMockupMode(legacyAssets);
  const aspectClass = isAspectClass(mockup?.aspectClass)
    ? mockup.aspectClass
    : legacyAspectClass(legacyAssets);
  const manualSelectiveRedaction = mockup?.manualSelectiveRedaction === true;
  const canonicalRegionCount = !manualSelectiveRedaction && typeof mockup?.redactionRegionCount === "number"
    && Number.isFinite(mockup.redactionRegionCount)
    && mockup.redactionRegionCount >= 0
    ? Math.floor(mockup.redactionRegionCount)
    : undefined;
  const legacyRegionCount = !manualSelectiveRedaction && Array.isArray(metadata.confidentialRegions)
    ? metadata.confidentialRegions.length
    : undefined;
  const redactionRegionCount = canonicalRegionCount ?? legacyRegionCount;
  const redactionCoverage = !manualSelectiveRedaction
    && typeof mockup?.redactionCoverage === "number"
    && Number.isFinite(mockup.redactionCoverage)
    ? Math.min(1, Math.max(0, mockup.redactionCoverage))
    : undefined;
  const redactionStatus = isRedactionStatus(mockup?.redactionStatus) ? mockup.redactionStatus : undefined;
  /*
   * 장표마다 무엇을 왜 가렸는지.
   *
   * 지금까지는 "가림 영역 12곳" 처럼 개수만 보였습니다. 그래서 뿌옇게 된 것을
   * 보고도 왜 그런지 알 수가 없었고, 규칙이 틀렸을 때 어디를 고쳐야 하는지도
   * 알 수 없었습니다. 근거가 보여야 사람이 짚어낼 수 있습니다.
   */
  const redactionSummary = (Array.isArray(mockup?.redactionSummary) ? mockup.redactionSummary : [])
    .filter((slide) => (
      slide
      && typeof slide.slideIndex === "number"
      && Number.isInteger(slide.slideIndex)
      && slide.slideIndex >= 0
    ))
    .map((slide) => ({
      slideIndex: slide.slideIndex as number,
      description: typeof slide.description === "string" && slide.description.trim()
        ? slide.description
        : "가린 곳 없음",
    }))
    .slice(0, 40);
  const hasLegacyRedaction = !redactionStatus && metadata.redactionMode === "confidential";
  const hasDetails = Boolean(
    mode
    || aspectClass
    || selectedSlideCount
    || bodyBoardCount
    || selectionReasons.length
    || redactionRegionCount !== undefined
    || redactionCoverage !== undefined
    || redactionStatus
    || manualSelectiveRedaction
    || hasLegacyRedaction
    || redactionSummary.length,
  );

  if (!hasDetails) return null;

  return (
    <section className="mt-5 rounded-xl border border-sky-200 bg-sky-50/60 p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-bold text-sky-950">포트폴리오 목업</span>
        {mode && (
          <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-sky-900">
            {mockupModeLabels[mode]}
          </span>
        )}
        {aspectClass && (
          <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-sky-900">
            규격 {aspectClassLabels[aspectClass]}
          </span>
        )}
        {selectedSlideCount > 0 && (
          <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-sky-900">
            선정 장표 {selectedSlideCount}장
          </span>
        )}
        {bodyBoardCount !== undefined && (
          <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-sky-900">
            본문 목업 {bodyBoardCount}장
          </span>
        )}
        {manualSelectiveRedaction && (
          <span className="rounded-full bg-violet-100 px-3 py-1 text-xs font-bold text-violet-800">
            관리자 수동 선택 블러
          </span>
        )}
        {redactionRegionCount !== undefined && (
          <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-sky-900">
            가림 영역 {redactionRegionCount}곳
          </span>
        )}
        {redactionCoverage !== undefined && (
          <span
            className="rounded-full bg-white px-3 py-1 text-xs font-bold text-sky-900"
            title="선정 장표에서 겹치는 가림 영역을 한 번만 계산한 평균 면적입니다."
          >
            실제 가림 면적 {Math.round(redactionCoverage * 100)}%
          </span>
        )}
        {redactionStatus === "verified" && (
          <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
            기밀 검수 상태: 통과
          </span>
        )}
        {redactionStatus === "blocked" && (
          <span className="rounded-full bg-red-100 px-3 py-1 text-xs font-bold text-red-800">
            기밀 검수 상태: 차단
          </span>
        )}
        {hasLegacyRedaction && (
          <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">
            기밀 검수 상태: 재검수 필요
          </span>
        )}
      </div>
      {redactionSummary.length > 0 && (
        <details className="mt-3 text-[var(--muted)]" open>
          <summary className="cursor-pointer font-bold text-sky-950">
            무엇을 왜 가렸는지 (장표 {redactionSummary.length}장)
          </summary>
          <ul className="mt-2 space-y-1">
            {redactionSummary.map((slide) => (
              <li key={slide.slideIndex} className="flex flex-wrap items-baseline gap-2">
                <span className="font-bold text-sky-950">{slide.slideIndex + 1}쪽</span>
                <span>{slide.description}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs">
            로고와 사람이 찍힌 사진만 가립니다. 딸기·농장 같은 소재 사진과 일러스트는 남깁니다.
            잘못 가린 곳이 있으면 알려 주세요. 기준을 고칠 수 있습니다.
          </p>
        </details>
      )}
      {selectionReasons.length > 0 && (
        <details className="mt-3 text-[var(--muted)]">
          <summary className="cursor-pointer font-bold text-sky-950">장표 선정 이유 {selectionReasons.length}개</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {selectionReasons.map((reason, index) => <li key={`${index}-${reason}`}>{reason}</li>)}
          </ul>
        </details>
      )}
    </section>
  );
}

function isPortfolioConversionHold(item: WorkItem) {
  if (item.format !== "portfolio" || item.status !== "on_hold") return false;
  if (item.review_note?.includes("MISSING_FONTS:")) return false;
  const failureContext = `${item.summary || ""} ${item.review_note || ""}`.toLowerCase();
  return failureContext.includes("pc worker retry limit reached")
    || failureContext.includes("insufficient_usable_slides")
    || failureContext.includes("shape_geometry_inspection_failed");
}

export default function WorkQueue({ channel, reviewMode = false }: { channel?: ContentChannel; reviewMode?: boolean }) {
  const [items, setItems] = useState<WorkItem[]>([]);
  const { ask: askHolidayPosts, element: holidayPanel } = useHolidayPosts(reviewMode);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // 눌렀을 때 무슨 일이 일어났는지 알려 주는 안내 문구입니다.
  const [notice, setNotice] = useState("");
  const [draftRewritingId, setDraftRewritingId] = useState<string | null>(null);
  const [draftExecutionIds, setDraftExecutionIds] = useState<string[]>([]);
  const [revisingId, setRevisingId] = useState<string | null>(null);
  // 문체 규칙에 걸려 승인이 막힌 작업. 사람이 판단해 넘길 수 있게 버튼을 띄웁니다.
  const [editorialBlocked, setEditorialBlocked] = useState<{ id: string; issues: string[] } | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [manualDrafts, setManualDrafts] = useState<Record<string, {
    title: string; bodyHtml: string; faq: { question: string; answer: string }[];
  }>>({});
  const [savingEditId, setSavingEditId] = useState("");
  const [coverDrafts, setCoverDrafts] = useState<Record<string, string>>({});
  const [savingCoverId, setSavingCoverId] = useState("");
  const [uploadingImagesId, setUploadingImagesId] = useState("");
  const [publishUrls, setPublishUrls] = useState<Record<string, string>>({});
  const [publishingId, setPublishingId] = useState("");
  const [rebuildingId, setRebuildingId] = useState<string | null>(null);
  const [mockupRebuildingId, setMockupRebuildingId] = useState<string | null>(null);
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
  const [sourceUploadingId, setSourceUploadingId] = useState<string | null>(null);
  const [sourceLinks, setSourceLinks] = useState<Record<string, string>>({});
  const [rewritingStyle, setRewritingStyle] = useState(false);
  const [styleResult, setStyleResult] = useState("");
  // 목록은 게시판처럼 먼저 훑을 수 있도록 전부 접힌 상태에서 시작합니다.
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [formatFilter, setFormatFilter] = useState("all");
  const [channelFilter, setChannelFilter] = useState("all");

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    // 걸러 낼 것을 서버에 먼저 알려 주면, 화면에서 버릴 것을 받아 오지 않습니다.
    const params = new URLSearchParams();
    if (channel) params.set("channel", channel);
    if (reviewMode) params.set("reviewMode", "1");
    else if (channel) params.set("workspaceMode", "1");
    const query = params.toString();
    const response = await fetch(`/api/admin/content${query ? `?${query}` : ""}`, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) setError(data.error || "작업 목록을 불러오지 못했습니다.");
    else {
      const activeItems = data.filter(
        (item: WorkItem) => !item.review_note?.startsWith("generation-cancelled:"),
      );
      const next: WorkItem[] = reviewMode
        ? activeItems.filter(isReviewQueueItem)
        : channel
          ? activeItems.filter(isChannelWorkspaceItem)
          : activeItems;
      const displayItems = next.map((item) => {
        const generated = item.metadata?.generated;
        if (!generated) return item;
        return {
          ...item,
          metadata: {
            ...item.metadata,
            generated: {
              ...generated,
              bodyHtml: generated.bodyHtml
                ? formatSentenceLineBreaks(generated.bodyHtml)
                : generated.bodyHtml,
              faq: generated.faq?.map((faq) => ({
                ...faq,
                displayQuestionHtml: formatSentenceLineBreaks(faqQuestionHtml(faq.question)),
                displayAnswerHtml: formatSentenceLineBreaks(faqAnswerHtml(faq.answer)),
              })),
            },
          },
        };
      });
      // 손이 필요한 것부터 위로 올립니다. 상태가 뒤섞여 보이지 않게 하려는 목적입니다.
      const statusOrder: Record<string, number> = {
        review_required: 0,
        on_hold: 1,
        draft_waiting: 1,
        creating: 2,
        researching: 3,
        topic_candidate: 4,
        approved: 5,
        naver_ready: 6,
        scheduled: 7,
        published: 8,
      };
      const sortedItems = [...displayItems].sort((left, right) => {
        const orderGap = (statusOrder[left.status] ?? 9) - (statusOrder[right.status] ?? 9);
        if (orderGap !== 0) return orderGap;
        // 공휴일 글은 쉬기 전에 승인해야 하므로 맨 위에 둡니다.
        if (reviewMode && Boolean(left.holiday) !== Boolean(right.holiday)) return left.holiday ? -1 : 1;
        // 같은 상태끼리는 예정일이 빠른 것부터
        return String(left.scheduled_at || "").localeCompare(String(right.scheduled_at || ""));
      });
      setItems(sortedItems);
      setExpandedIds((current) => new Set(
        [...current].filter((id) => sortedItems.some((item) => item.id === id)),
      ));
      if (!quiet) {
        setNotes(Object.fromEntries(sortedItems.map((item) => [item.id, item.review_note || ""])));
        setError("");
      }
    }
    setLoading(false);
  }, [channel, reviewMode]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const draftInProgress = items.some((item) => {
    const draft = item.portfolio_jobs?.find((job) => job.job_type === "draft");
    if (draft?.status === "running") return true;
    if (draft?.status !== "queued") return false;
    const state = portfolioDisplayState(item);
    return state?.label === "본문 작성 대기" || state?.label === "이어서 쓰는 중" || state?.label === "이어쓰기 대기";
  });
  useEffect(() => {
    if (!draftInProgress || draftExecutionIds.length > 0) return;
    const timer = window.setInterval(() => {
      void load(true).catch(() => setError("본문 진행 상태를 불러오지 못했습니다. 다시 확인해 주세요."));
    }, 5_000);
    return () => window.clearInterval(timer);
  }, [draftInProgress, draftExecutionIds.length, load]);

  useEffect(() => {
    if (!draftExecutionIds.length) return;
    let cancelled = false;
    let polling = false;
    const poll = async () => {
      if (polling) return;
      polling = true;
      try {
        await Promise.all(draftExecutionIds.map(async (id) => {
          const response = await fetch(`/api/admin/content/${id}`, { cache: "no-store" });
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || "본문 진행 상태를 불러오지 못했습니다.");
          if (cancelled) return;
          if (data.execution === "completed") {
            setNotice(`본문 작성이 완료되었습니다. ${data.displayState?.detail || "내용을 확인해 주세요."}`);
          } else {
            setNotice(data.displayState?.detail || "본문을 작성하고 있습니다. 진행 상태를 자동으로 확인합니다.");
          }
          if (!["queued", "running", "continuing", "saving"].includes(data.execution)) {
            setDraftExecutionIds((current) => current.filter((value) => value !== id));
          }
        }));
        if (!cancelled) await load(true);
      } catch (failure) {
        if (!cancelled) setError(failure instanceof Error ? failure.message : "본문 진행 상태를 불러오지 못했습니다.");
      } finally {
        polling = false;
      }
    };
    const timer = window.setInterval(() => void poll(), 5_000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [draftExecutionIds, load]);

  useEffect(() => {
    if (loading) return;
    let frame: number | undefined;
    const revealLinkedItem = () => {
      const linkedId = window.location.hash.match(/^#work-item-(.+)$/)?.[1];
      if (!linkedId || !items.some((item) => item.id === linkedId)) return;
      setExpandedIds((current) => new Set(current).add(linkedId));
      setSearchQuery("");
      setStatusFilter("all");
      setFormatFilter("all");
      setChannelFilter("all");
      frame = window.requestAnimationFrame(() => {
        document.getElementById(`work-item-${linkedId}`)?.scrollIntoView({ block: "start" });
      });
    };
    const timer = window.setTimeout(revealLinkedItem, 0);
    window.addEventListener("hashchange", revealLinkedItem);
    return () => {
      window.clearTimeout(timer);
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", revealLinkedItem);
    };
  }, [items, loading]);

  async function update(
    id: string,
    patch: { action?: "regenerate" | "replace_topic" | "release_to_partner" | "retry_missing_fonts" | "retry_portfolio_conversion" | "restore_portfolio_draft" | "reflow_portfolio_images" | "correct_hyundai_content" | "clear_hold" | "retry_portfolio_draft"; status?: WorkflowStatus; review_note?: string; overrideEditorial?: boolean },
  ) {
    const regenerating = patch.action === "regenerate"
      || patch.action === "replace_topic"
      || patch.action === "retry_missing_fonts"
      || patch.action === "retry_portfolio_conversion"
      || patch.action === "restore_portfolio_draft"
      || patch.action === "reflow_portfolio_images"
      || patch.action === "correct_hyundai_content"
      || patch.status === "creating";
    if (regenerating) setRegeneratingId(id);
    setError("");
    try {
      const response = await fetch(`/api/admin/content/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!response.ok) {
        const data = await response.json();
        setError(data.error || "저장하지 못했습니다.");
        // 문체 규칙 때문에 막힌 경우에는 그대로 승인할 방법을 함께 보여 줍니다.
        if (data.details?.canOverride && Array.isArray(data.details?.issues)) {
          setEditorialBlocked({ id, issues: data.details.issues });
          setExpandedIds((current) => new Set(current).add(id));
        }
        return;
      }
      setEditorialBlocked(null);
      const approved = patch.status === "approved" || patch.action === "release_to_partner"
        ? items.find((item) => item.id === id) : undefined;
      await load();
      if (approved) void askHolidayPosts(approved.channel, approved.scheduled_at);
    } finally {
      if (regenerating) setRegeneratingId(null);
    }
  }

  async function replaceTopic(item: WorkItem) {
    if (!window.confirm(
      `"${item.title}" 초안을 최근 글과 겹치지 않는 완전히 다른 주제로 교체할까요?\n현재 초안은 새 초안으로 대체됩니다.`,
    )) return;
    await update(item.id, { action: "replace_topic" });
  }

  async function remove(item: WorkItem, confirmPublished = false) {
    if (!confirmPublished
      && !window.confirm(`"${item.title}" 작업을 삭제할까요?\n연결된 자동화 작업과 검토 이미지도 함께 정리됩니다.`)) return;
    const response = await fetch(
      `/api/admin/content/${item.id}${confirmPublished ? "?confirmPublished=1" : ""}`,
      { method: "DELETE" },
    );
    if (!response.ok) {
      const data = await response.json();
      // 발행 완료 항목은 한 번 더 확인한 뒤에만 지웁니다.
      // 같은 글이 두 번 등록되어 외주 작업실에서 발행 주소를 저장하지 못하는 경우에 필요합니다.
      if (data.requiresConfirmation === "confirmPublished") {
        if (window.confirm(`"${item.title}" 은 발행 완료 상태입니다.\n중복 등록을 정리하려는 것이 맞다면 삭제합니다. 계속할까요?`)) {
          await remove(item, true);
        }
        return;
      }
      setError(data.error || "작업을 삭제하지 못했습니다.");
      return;
    }
    await load();
  }

  /**
   * 목업 이미지를 직접 올려 교체합니다.
   * 올린 이미지에는 수동 확정 표시가 붙어 '다시 만들기'로 덮이지 않습니다.
   */
  async function uploadMockupImages(item: WorkItem, form: HTMLFormElement) {
    setUploadingImagesId(item.id);
    try {
      const response = await fetch(`/api/admin/content/${item.id}/mockup-images`, {
        method: "POST",
        body: new FormData(form),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || "이미지를 올리지 못했습니다.");
        return;
      }
      form.reset();
      await load();
    } finally {
      setUploadingImagesId("");
    }
  }

  /**
   * 발행 완료를 관리자가 직접 등록합니다.
   * 외주 작업실에서만 가능하던 절차라, 작가가 등록하지 못하면 승인 완료에 머물렀습니다.
   * 검증과 중복 확인은 외주 화면과 동일하게 거칩니다.
   */
  async function markPublished(item: WorkItem) {
    const url = (publishUrls[item.id] || "").trim();
    if (!url) {
      setError("발행한 네이버 블로그 글 주소를 입력해 주세요.");
      return;
    }
    setPublishingId(item.id);
    try {
      const response = await fetch(`/api/admin/content/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "mark_published", publishedUrl: url }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || "발행 완료로 등록하지 못했습니다.");
        return;
      }
      setPublishUrls((current) => {
        const next = { ...current };
        delete next[item.id];
        return next;
      });
      await load();
    } finally {
      setPublishingId("");
    }
  }

  /** 표지 문구를 저장합니다. AI를 부르지 않습니다. */
  async function saveCoverTitle(item: WorkItem, title: string, fromSuggestion: boolean) {
    if (!title.trim()) return;
    setSavingCoverId(item.id);
    try {
      const response = await fetch(`/api/admin/content/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "set_cover_title",
          coverTitle: title.trim(),
          chosenFromSuggestion: fromSuggestion,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || "표지 문구를 저장하지 못했습니다.");
        return;
      }
      setCoverDrafts((current) => {
        const next = { ...current };
        delete next[item.id];
        return next;
      });
      await load();
    } finally {
      setSavingCoverId("");
    }
  }

  /** 사람이 직접 고쳐 저장합니다. AI를 부르지 않으므로 요금이 들지 않고 바로 반영됩니다. */
  async function saveManualEdit(item: WorkItem) {
    const draft = manualDrafts[item.id];
    if (!draft) return;
    setSavingEditId(item.id);
    try {
      const response = await fetch(`/api/admin/content/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "manual_edit", title: draft.title, bodyHtml: draft.bodyHtml,
          ...(draft.faq.length ? { faq: draft.faq } : {}),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || "수정 내용을 저장하지 못했습니다.");
        return;
      }
      setManualDrafts((current) => {
        const next = { ...current };
        delete next[item.id];
        return next;
      });
      await load();
    } finally {
      setSavingEditId("");
    }
  }

  async function rebuild(item: WorkItem) {
    setRebuildingId(item.id);
    setError("");
    try {
      const draftOnly = item.metadata?.portfolioStage === "draft_failed";
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const response = await fetch(`/api/admin/content/${item.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: draftOnly ? "retry_portfolio_draft" : "rebuild_portfolio",
          }),
        });
        const data = await response.json();
        if (!response.ok) {
          setError(data.error || "목업과 본문을 다시 만들지 못했습니다.");
          return;
        }
        if (draftOnly && (data.status === "queued" || data.alreadyRunning)) {
          setDraftExecutionIds((current) => current.includes(item.id) ? current : [...current, item.id]);
          setNotice(data.message || "본문을 작성하고 있습니다. 진행 상태를 자동으로 확인합니다.");
        }
        if (draftOnly || data.status !== "creating" || data.retryAt || data.alreadyRunning) break;
        await new Promise((resolve) => window.setTimeout(resolve, 900));
      }
      await load();
    } finally {
      setRebuildingId(null);
    }
  }

  /**
   * 적어 둔 요청사항을 인공지능이 기존 글에 반영합니다.
   *
   * '수정 요청'은 글을 처음부터 다시 쓰는 버튼이고, 포트폴리오에서는 아예
   * 막혀 있어 목업부터 다시 만들라는 안내만 나왔습니다. 이 버튼은 목업
   * 이미지에 손대지 않고, 이미 쓴 글에서 요청받은 부분만 고칩니다.
   */
  async function reviseDraft(item: WorkItem) {
    const note = (notes[item.id] || "").trim();
    if (!note) {
      setError("무엇을 고칠지 아래 입력창에 적어 주세요.");
      return;
    }
    setRevisingId(item.id);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/admin/content/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "revise_draft", review_note: note }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || "요청사항을 반영하지 못했습니다.");
        return;
      }
      // 어디까지 반영됐는지 그대로 전합니다. 일부만 됐을 때 그것을 숨기면
      // 결과를 보고도 왜 그런지 알 수가 없습니다.
      const failed = Array.isArray(data.failures) && data.failures.length
        ? ` (구간 ${data.failures.map((failure: { position: number }) => failure.position).join(", ")}은 원문 그대로 두었습니다)`
        : "";
      // 보류였다면 왜 보류인지 함께 보여 줍니다. 글은 고쳐졌는데 승인이 막히는
      // 이유를, 승인 버튼을 눌러 본 뒤에야 알게 되는 일이 없도록 합니다.
      const held = data.heldReason
        ? ` 보류 상태는 그대로입니다 — ${data.heldReason}`
        : "";
      setNotice(`${data.message || "요청을 반영했습니다."}${failed} 목업 이미지는 그대로입니다.${held}`);
      await load();
    } finally {
      setRevisingId(null);
    }
  }

  /**
   * 이미지는 그대로 두고 글만 다시 씁니다.
   *
   * 지금까지는 글만 고치고 싶어도 이미지까지 전부 다시 만드는 버튼밖에 없었습니다.
   * 이미 마음에 드는 이미지가 지워지고 시간도 훨씬 오래 걸렸습니다.
   */
  async function rewriteDraftOnly(item: WorkItem) {
    setDraftRewritingId(item.id);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/admin/content/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "retry_portfolio_draft" }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || "본문만 다시 쓰지 못했습니다.");
        return;
      }
      setNotice(data.alreadyRunning
        ? "본문을 작성하고 있습니다. 진행 상태를 자동으로 확인합니다."
        : data.message || "본문 작성을 시작합니다. 진행 상태를 자동으로 확인합니다.");
      if (data.status === "queued" || data.alreadyRunning) {
        setDraftExecutionIds((current) => current.includes(item.id) ? current : [...current, item.id]);
      }
      await load();
    } finally {
      setDraftRewritingId(null);
    }
  }

  async function rebuildMockupsOnly(item: WorkItem) {
    setMockupRebuildingId(item.id);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/admin/content/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "rebuild_portfolio_mockups" }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || "본문은 유지하고 목업 이미지만 다시 만들지 못했습니다.");
        return;
      }
      // 눌러도 아무 일이 없는 것처럼 보이던 경우들을 문장으로 알려 줍니다.
      setNotice(
        data.conversionRequeued
          ? "원본 PPT를 다시 변환해야 해서 PC 워커에 작업을 넘겼습니다. 변환이 끝나면 이미지가 새로 만들어집니다."
          : data.conversionActive
            ? "원본 변환이 아직 진행 중입니다. 끝난 뒤에 다시 눌러 주세요."
            : data.alreadyRunning
              ? "이미 이미지를 다시 만드는 중입니다. 잠시 뒤 새로고침해 주세요."
              : "목업 이미지를 새 가림 규칙으로 다시 만들었습니다.",
      );
      await load();
    } finally {
      setMockupRebuildingId(null);
    }
  }

  async function connectPortfolioSource(item: WorkItem, file: File) {
    setSourceUploadingId(item.id);
    setError("");
    try {
      const fileBytes = await file.arrayBuffer();
      const digest = await window.crypto.subtle.digest("SHA-256", fileBytes);
      const fileHash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
      const signatureHex = Array.from(new Uint8Array(fileBytes.slice(0, 8)), (byte) => byte.toString(16).padStart(2, "0")).join("");
      const fileDetails = {
        fileName: file.name,
        fileSize: file.size,
        mimeType: file.type,
        fileHash,
        signatureHex,
      };
      const prepareResponse = await fetch(`/api/admin/content/${item.id}/portfolio-source`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "prepare", ...fileDetails }),
      });
      const prepared = await readJsonResponse(prepareResponse);
      if (!prepareResponse.ok) {
        setError(typeof prepared.error === "string" ? prepared.error : "원본 업로드를 준비하지 못했습니다.");
        return;
      }

      const authorization = String(prepared.uploadAuthorization || "");
      const apiKey = authorization.replace(/^Bearer\s+/i, "");
      const uploadUrl = String(prepared.uploadUrl || "");
      if (!uploadUrl || !authorization || !apiKey) {
        setError("원본 업로드 주소 또는 인증 정보를 받지 못했습니다.");
        return;
      }
      const uploadBody = new FormData();
      uploadBody.append("cacheControl", "3600");
      uploadBody.append("", file);
      const uploadResponse = await fetch(uploadUrl, {
        method: "PUT",
        headers: {
          Authorization: authorization,
          apikey: apiKey,
          "x-upsert": "false",
        },
        body: uploadBody,
      });
      if (!uploadResponse.ok) {
        const uploadFailure = await readJsonResponse(uploadResponse);
        const message = typeof uploadFailure.message === "string"
          ? uploadFailure.message
          : typeof uploadFailure.error === "string"
            ? uploadFailure.error
            : `HTTP ${uploadResponse.status}`;
        setError(`원본 파일 업로드에 실패했습니다. (${message})`);
        return;
      }

      const commitResponse = await fetch(`/api/admin/content/${item.id}/portfolio-source`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "commit",
          uploadId: prepared.uploadId,
          ...fileDetails,
        }),
      });
      const committed = await readJsonResponse(commitResponse);
      if (!commitResponse.ok) {
        setError(typeof committed.error === "string" ? committed.error : "업로드한 원본을 작업물에 연결하지 못했습니다.");
        return;
      }
      await load();
    } catch (uploadError) {
      setError(uploadError instanceof Error
        ? uploadError.message
        : "원본 연결 중 네트워크 오류가 발생했습니다.");
    } finally {
      setSourceUploadingId(null);
    }
  }

  async function connectPortfolioSourceLink(item: WorkItem) {
    const shareUrl = sourceLinks[item.id]?.trim();
    if (!shareUrl) {
      setError("네이버웍스 공유 주소를 입력해주세요.");
      return;
    }
    setSourceUploadingId(item.id);
    setError("");
    try {
      const response = await fetch(`/api/admin/content/${item.id}/portfolio-source`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "connect_link", shareUrl }),
      });
      const data = await readJsonResponse(response);
      if (!response.ok) {
        setError(typeof data.error === "string" ? data.error : "공유 원본을 연결하지 못했습니다.");
        return;
      }
      setSourceLinks((current) => ({ ...current, [item.id]: "" }));
      await load();
    } finally {
      setSourceUploadingId(null);
    }
  }

  async function rewritePendingStyle() {
    if (!channel || reviewMode) return;
    setRewritingStyle(true);
    setStyleResult("");
    setError("");
    try {
      const response = await fetch("/api/admin/content/rewrite-pending-style", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || "외주 대기 원고의 말투를 다듬지 못했습니다.");
        return;
      }
      const failureDetails = (data.results || [])
        .filter((result: { success: boolean }) => !result.success)
        .map((result: { title: string; error: string }) => `${result.title}: ${result.error}`)
        .join(" / ");
      // 줄바꿈만 들어간 건과 말투까지 다듬은 건을 나눠서 알려 줍니다.
      const styleNotes = (data.results || [])
        .filter((result: { success: boolean; note?: string }) => result.success && result.note)
        .map((result: { title: string; note?: string }) => `${result.title}: ${result.note}`)
        .join(" / ");
      setStyleResult(
        `대기 원고 ${data.found}건 중 ${data.updated}건을 정리했습니다.`
        + (data.styleSkipped ? ` 그중 ${data.styleSkipped}건은 줄바꿈만 적용하고 말투는 원문을 유지했습니다.${styleNotes ? ` 사유: ${styleNotes}` : ""}` : "")
        + (data.failed ? ` 실패 ${data.failed}건은 원문을 유지했습니다.${failureDetails ? ` 사유: ${failureDetails}` : ""}` : ""),
      );
      await load();
    } finally {
      setRewritingStyle(false);
    }
  }

  const filteredItems = useMemo(() => filterWorkQueueItems(items, {
    query: searchQuery,
    status: statusFilter,
    format: formatFilter,
    channel: channelFilter,
  }), [channelFilter, formatFilter, items, searchQuery, statusFilter]);
  const availableStatuses = useMemo(() => Object.entries(STATUS_LABELS)
    .filter(([value]) => items.some((item) => item.status === value)), [items]);
  const availableFormats = useMemo(() => [...new Set(items.map((item) => item.format))], [items]);
  const hasActiveFilters = Boolean(searchQuery.trim())
    || statusFilter !== "all"
    || formatFilter !== "all"
    || channelFilter !== "all";

  function toggleExpanded(id: string) {
    setExpandedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function resetFilters() {
    setSearchQuery("");
    setStatusFilter("all");
    setFormatFilter("all");
    setChannelFilter("all");
  }

  if (loading) return <p className="mt-6 text-sm text-[var(--muted)]">작업 목록을 불러오고 있습니다.</p>;
  if (!items.length) return (
    <div className="mt-6 space-y-4">
      {holidayPanel}
      {error && <p className="rounded-xl bg-red-50 p-4 text-sm font-bold text-red-700" role="alert">{error}</p>}
      {notice && <p className="rounded-xl bg-emerald-50 p-4 text-sm font-bold text-emerald-900" role="status">{notice}</p>}
      <p className="rounded-xl border border-dashed border-[var(--line)] bg-white p-7 text-center text-sm text-[var(--muted)]">현재 대기 중인 작업이 없습니다.</p>
    </div>
  );

  return (
    <div className="mt-6 space-y-4">
      {holidayPanel}
      {channel && !reviewMode && (
        <section className="flex flex-col gap-3 rounded-xl border border-orange-200 bg-orange-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-bold text-orange-950">검토 요청·포스팅 대기 원고 규칙 정리</p>
            <p className="mt-1 text-sm leading-6 text-orange-900/80">
              100자 이하의 짧은 문장, 간결한 FAQ, 자연스러운 말투와 핵심어 강조를 적용합니다. 검토 요청 글도 함께 정리하며 수치·링크·이미지는 보존합니다.
            </p>
            {styleResult && <p className="mt-2 text-sm font-bold text-emerald-700">{styleResult}</p>}
          </div>
          <button
            type="button"
            onClick={() => void rewritePendingStyle()}
            disabled={rewritingStyle}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 py-3 text-sm font-bold text-white hover:bg-orange-700 disabled:cursor-wait disabled:opacity-60"
          >
            <Sparkles size={16} className={rewritingStyle ? "animate-spin" : ""} />
            {rewritingStyle ? "원고 규칙 확인 중…" : "검토·대기 원고 정리"}
          </button>
        </section>
      )}
      {error && (
        <p className="rounded-xl bg-red-50 p-4 text-sm font-bold text-red-700" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="rounded-xl bg-emerald-50 p-4 text-sm font-bold text-emerald-900" role="status">
          {notice}
        </p>
      )}
      <section className="rounded-xl border border-[var(--line)] bg-white p-4" aria-label="작업 목록 필터">
        <div className={`grid gap-3 ${reviewMode && !channel ? "lg:grid-cols-[minmax(260px,1fr)_repeat(3,minmax(140px,auto))]" : "lg:grid-cols-[minmax(260px,1fr)_repeat(2,minmax(140px,auto))]"}`}>
          <label className="relative block">
            <span className="sr-only">제목·요약·원본명 검색</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" size={17} />
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              className="input w-full pl-10"
              placeholder="제목·요약·원본명 검색"
            />
          </label>
          <label>
            <span className="sr-only">상태 필터</span>
            <select className="input w-full" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="all">모든 상태</option>
              {availableStatuses.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label>
            <span className="sr-only">글 종류 필터</span>
            <select className="input w-full" value={formatFilter} onChange={(event) => setFormatFilter(event.target.value)}>
              <option value="all">모든 글 종류</option>
              {availableFormats.map((value) => <option key={value} value={value}>{formatLabels[value] || value}</option>)}
            </select>
          </label>
          {reviewMode && !channel && (
            <label>
              <span className="sr-only">채널 필터</span>
              <select className="input w-full" value={channelFilter} onChange={(event) => setChannelFilter(event.target.value)}>
                <option value="all">모든 채널</option>
                {CHANNELS.map((entry) => <option key={entry.value} value={entry.value}>{entry.shortLabel}</option>)}
              </select>
            </label>
          )}
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-3">
          <p className="text-sm font-bold text-[var(--muted)]" aria-live="polite">
            전체 {items.length}건 · 현재 {filteredItems.length}건
          </p>
          <div className="flex flex-wrap gap-2">
            {hasActiveFilters && (
              <button type="button" onClick={resetFilters} className="rounded-lg px-3 py-2 text-xs font-bold text-[var(--muted)] hover:bg-stone-100">
                필터 초기화
              </button>
            )}
            <button
              type="button"
              onClick={() => setExpandedIds((current) => new Set([...current, ...filteredItems.map((item) => item.id)]))}
              className="rounded-lg border border-[var(--line)] bg-white px-3 py-2 text-xs font-bold hover:bg-stone-50"
            >
              현재 목록 전체 펼치기
            </button>
            <button
              type="button"
              onClick={() => setExpandedIds((current) => {
                const next = new Set(current);
                filteredItems.forEach((item) => next.delete(item.id));
                return next;
              })}
              className="rounded-lg border border-[var(--line)] bg-white px-3 py-2 text-xs font-bold hover:bg-stone-50"
            >
              현재 목록 전체 접기
            </button>
          </div>
        </div>
      </section>
      {!filteredItems.length && (
        <p className="rounded-xl border border-dashed border-[var(--line)] bg-white p-7 text-center text-sm text-[var(--muted)]">
          조건에 맞는 작업이 없습니다.
        </p>
      )}
      {filteredItems.length > 0 && (
      <div className="space-y-2">
        <div className="hidden grid-cols-[minmax(105px,0.6fr)_minmax(0,3fr)_minmax(150px,1.2fr)_auto_20px] gap-3 px-5 text-xs font-bold text-[var(--muted)] sm:grid">
          <span>글 종류</span>
          <span>제목</span>
          <span className="text-right">출처·예정일</span>
          <span>상태</span>
          <span aria-hidden="true" />
        </div>
      {filteredItems.map((item) => {
        const expanded = expandedIds.has(item.id);
        const detailsId = `work-item-details-${item.id}`;
        const canHold = Array.from((notes[item.id] || "").replace(/\s/g, "")).length >= 2;
        const displayState = item.channel === "naver_design" ? portfolioDisplayState(item) : null;
        const stall = item.channel === "naver_design" && item.format === "portfolio" ? portfolioStallState(item) : null;
        return (
        <article key={item.id} id={`work-item-${item.id}`} className={`card scroll-mt-24 overflow-hidden p-0 ${stall ? "ring-2 ring-amber-400" : ""}`}>
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={detailsId}
            onClick={() => toggleExpanded(item.id)}
            className={`grid w-full items-center gap-3 px-4 py-4 text-left sm:grid-cols-[minmax(105px,0.6fr)_minmax(0,3fr)_minmax(150px,1.2fr)_auto_auto] sm:px-5 ${stall ? "bg-amber-50 hover:bg-amber-100" : "hover:bg-stone-50"}`}
          >
            <span className="text-xs font-bold text-[var(--primary)]">{formatLabels[item.format] || item.format}</span>
            <span className="min-w-0">
              {item.holiday && item.scheduled_at && (
                <span className="mb-1 inline-block rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-950">
                  공휴일 글{item.status === "review_required" ? " · 먼저 봐 주세요" : ""} · {holidayDayLabel(kstDateOf(item.scheduled_at))} {item.holiday}
                </span>
              )}
              <span className="block truncate font-bold">{item.title}</span>
              {stall && (
                <span className="mt-1 block text-sm font-bold text-amber-950">
                  멈춤 · {stall.reason} · {stall.days}일째
                </span>
              )}
              {item.summary && <span className="mt-1 block truncate text-xs text-[var(--muted)]">{item.summary}</span>}
              {displayState?.detail && (
                <span className="mt-1 block whitespace-normal text-xs text-amber-900">{displayState.detail}</span>
              )}
            </span>
            <span className="text-xs text-[var(--muted)] sm:text-right">
              <span className="block truncate">{item.source_label || "자동 일정"}</span>
              {item.scheduled_at && (
                <span className="mt-1 block">
                  {new Date(item.scheduled_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}
                </span>
              )}
            </span>
            <StatusBadge status={item.status} label={displayState?.label} />
            <ChevronDown
              aria-hidden="true"
              size={20}
              className={`text-[var(--muted)] transition-transform ${expanded ? "rotate-180" : ""}`}
            />
          </button>
          {item.format === "portfolio" && (
            <div className="flex flex-wrap items-center gap-3 border-t border-[var(--line)] px-4 py-3 sm:px-5">
              <ProductionMockupEditor workItemId={item.id} title={item.title}
                currentAssets={item.content_review_assets || []} onActivated={load}
                disabled={rebuildingId === item.id || mockupRebuildingId === item.id || uploadingImagesId === item.id || sourceUploadingId === item.id} />
              <span className="text-xs text-[var(--muted)]">완성 이미지 확인·교체</span>
              {reviewMode && item.status === "review_required" && (
                <button
                  onClick={() => void rebuildMockupsOnly(item)}
                  disabled={regeneratingId === item.id || rebuildingId === item.id || mockupRebuildingId === item.id}
                  className="inline-flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-bold text-sky-950 hover:bg-sky-100 disabled:cursor-wait disabled:opacity-60"
                >
                  <RotateCcw size={15} className={mockupRebuildingId === item.id ? "animate-spin" : ""} />
                  {mockupRebuildingId === item.id
                    ? "이미지 다시 만드는 중…"
                    : "이미지만 다시 만들기 · 글은 그대로"}
                </button>
              )}
            </div>
          )}
          {expanded && (
          <div id={detailsId} className="border-t border-[var(--line)] p-5">
          <StatusTimeline metadata={item.metadata} />
          {editorialBlocked?.id === item.id && (
            <section className="mt-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm leading-6 text-amber-950" role="alert">
              <p className="font-bold">문체 규칙에 걸려 승인이 막혔습니다</p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {editorialBlocked.issues.map((issue) => <li key={issue}>{issue}</li>)}
              </ul>
              <p className="mt-2 text-xs opacity-80">
                내용에 문제가 없다고 판단하셨다면 이대로 승인할 수 있습니다.
                기밀 가림과 발행 검증은 그대로 지켜집니다. 누가 넘겼는지는 기록에 남습니다.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  onClick={() => void update(item.id, { status: "approved", overrideEditorial: true })}
                  className="bg-[#262626] px-4 py-2 text-xs font-bold text-white hover:bg-[#404040]"
                >
                  규칙 넘기고 이대로 승인
                </button>
                <button
                  onClick={() => { setEditorialBlocked(null); setError(""); }}
                  className="rounded-xl border border-amber-300 bg-white px-4 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100"
                >
                  닫기
                </button>
              </div>
            </section>
          )}
          {item.status === "published"
            && item.metadata?.partnerHandoff?.forceApproved === true
            && item.metadata.partnerHandoff.forceApprovalMemo && (
            <section className="mt-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm leading-6 text-amber-950">
              <p className="font-bold">강제승인 메모</p>
              <p className="mt-1 whitespace-pre-wrap break-all">
                {item.metadata.partnerHandoff.forceApprovalMemo}
              </p>
              <p className="mt-2 text-xs opacity-75">
                주소 형식을 확인하지 않고 발행 완료로 옮긴 기록입니다. 이 메모를 복사해 직접 확인해 주세요.
              </p>
            </section>
          )}
          {item.format === "portfolio" && <PortfolioRetryStatus jobs={item.portfolio_jobs} />}
          {item.format === "portfolio"
            && ["design_completed", "draft_retry_wait"].includes(String(item.metadata?.portfolioStage || "")) && (
            <section className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm leading-6 text-emerald-950">
              <p className="font-bold">디자인 목업 완료</p>
              <p>로컬 템플릿과 기밀 블러로 만든 이미지는 아래에서 바로 확인할 수 있습니다. Gemini는 본문 글쓰기만 별도로 처리합니다.</p>
            </section>
          )}
          {item.metadata?.portfolioReview && (
            <section className="mt-5 rounded-xl border border-violet-200 bg-violet-50/60 p-4 text-sm">
              <div className="flex flex-wrap items-center gap-2 font-bold">
                <span>로컬 장표 분석</span>
                <span className="rounded-full bg-white px-3 py-1 text-xs">
                  신뢰도 {Math.round(Number(item.metadata.portfolioReview.confidence || 0) * 100)}%
                </span>
                {item.metadata.portfolioReview.documentType && (
                  <span className="rounded-full bg-white px-3 py-1 text-xs">{item.metadata.portfolioReview.documentType}</span>
                )}
                {item.metadata.portfolioReview.industry && (
                  <span className="rounded-full bg-white px-3 py-1 text-xs">{item.metadata.portfolioReview.industry}</span>
                )}
              </div>
              {(item.metadata.portfolioReview.reasons || []).length > 0 && (
                <ul className="mt-3 list-disc space-y-1 pl-5 text-[var(--muted)]">
                  {item.metadata.portfolioReview.reasons?.map((reason) => <li key={reason}>{reason}</li>)}
                </ul>
              )}
              <p className="mt-3 text-xs text-[var(--muted)]">
                자동 가림 후보 {item.metadata.portfolioReview.sensitiveRegions?.length || 0}곳
                {item.metadata.validation?.plainLength ? ` · 본문 ${item.metadata.validation.plainLength.toLocaleString()}자` : ""}
                {item.metadata.validation?.figureCount ? ` · 완성 이미지 ${item.metadata.validation.figureCount + 1}장` : ""}
              </p>
            </section>
          )}
          <PortfolioMockupDetails metadata={item.metadata} />
          {item.metadata?.novelty && item.format !== "portfolio" && (
            <section className={`mt-5 rounded-xl border p-4 text-sm ${
              item.metadata.novelty.duplicate
                ? "border-red-200 bg-red-50 text-red-900"
                : item.metadata.novelty.blockedReason === "missing_knowledge"
                  ? "border-amber-300 bg-amber-50 text-amber-950"
                : "border-emerald-200 bg-emerald-50/70 text-emerald-950"
            }`}>
              <div className="flex flex-wrap items-center gap-2 font-bold">
                <span>최근 {item.metadata.novelty.lookbackDays || 90}일 중복 검사</span>
                <span className="rounded-full bg-white px-3 py-1 text-xs">
                  중복 위험 {item.metadata.novelty.riskScore || 0}점
                </span>
                <span className="rounded-full bg-white px-3 py-1 text-xs">
                  {item.metadata.novelty.duplicate
                    ? "자동 차단"
                    : item.metadata.novelty.blockedReason === "missing_knowledge"
                      ? "원천자료 확인 필요"
                      : "통과"}
                </span>
              </div>
              {item.metadata.novelty.plan && (
                <p className="mt-3 leading-6">
                  <strong>{item.metadata.novelty.plan.topicFamily || "선정 주제"}</strong>
                  {item.metadata.lastRevision
                    ? " · 사용자의 최신 수정 요청에 따라 기존 글 보완"
                    : item.metadata.novelty.plan.angle
                      ? ` · ${item.metadata.novelty.plan.angle}`
                      : ""}
                </p>
              )}
              {item.metadata.novelty.rationale && (
                <p className="mt-1 leading-6 opacity-80">차별점: {item.metadata.novelty.rationale}</p>
              )}
              {item.metadata.novelty.matches?.length ? (
                <div className="mt-3">
                  <p className="font-bold">가장 유사한 기존 글</p>
                  <ul className="mt-1 list-disc space-y-1 pl-5 opacity-80">
                    {item.metadata.novelty.matches.map((match) => (
                      <li key={match.id}>
                        {match.title} · {match.score}점
                        {match.reasons.length ? ` · ${match.reasons.join(", ")}` : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </section>
          )}
          {item.metadata?.pendingRevision?.note && (
            <section className="mt-5 rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm leading-6 text-sky-950">
              <p className="font-bold">보존된 수정 요청</p>
              <p className="mt-1 whitespace-pre-wrap">{item.metadata.pendingRevision.note}</p>
              <p className="mt-2 text-xs opacity-70">
                생성에 실패해도 이 요청은 사라지지 않으며, 아래 재시도 버튼이 같은 요청을 다시 반영합니다.
              </p>
            </section>
          )}
          {item.metadata?.coverSubstitution?.notice && (
            <section className="mt-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm leading-6 text-amber-950" role="alert">
              <p className="font-bold">대표 썸네일이 표지가 아닙니다</p>
              <p className="mt-1">{item.metadata.coverSubstitution.notice}</p>
            </section>
          )}
          {item.metadata?.publicationValidation?.duplicateLegacyUrl && (
            <section className="mt-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm leading-6 text-amber-950" role="alert">
              <p className="font-bold">기존 발행 URL 중복 확인 필요</p>
              <p className="mt-1">
                이 작업의 발행 주소가 다른 과거 작업과 중복되어 링크를 외주 화면에서 숨겼습니다.
                실제 네이버 글을 확인한 뒤 올바른 작업과 URL을 정정해 주세요.
              </p>
            </section>
          )}
          {/*
            승인했는데 외주 작업실에 안 보이는 상태를 눈에 보이게 만듭니다.
            여기 뜨는 사유는 외주 화면이 쓰는 판단 결과 그대로입니다.
          */}
          {["approved", "naver_ready", "scheduled"].includes(item.status)
            && item.partner_visibility
            && item.partner_visibility.blockers.length > 0 && (
            <section className="mt-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm leading-6 text-amber-950" role="alert">
              <p className="font-bold">외주 작업실에 아직 보이지 않습니다</p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {item.partner_visibility.blockers.map((blocker, index) => (
                  <li key={`${blocker.code}-${index}`}>{blocker.message}</li>
                ))}
              </ul>
              <p className="mt-2 text-xs opacity-80">
                사유를 정리해 다시 만들거나, 지금 상태 그대로 최작가님께 넘길 수 있습니다.
              </p>
              <button
                onClick={() => void update(item.id, { action: "release_to_partner" })}
                className="mt-3 bg-[#262626] px-4 py-2 text-xs font-bold text-white hover:bg-[#404040]"
              >
                이 상태 그대로 외주 작업실에 전달
              </button>
            </section>
          )}
          {item.metadata?.partnerReleaseOverride?.approvedAt
            && item.status !== "published" && (
            <section className="mt-5 rounded-xl border border-[var(--line)] bg-white p-4 text-xs leading-6 text-[var(--muted)]">
              <p>
                관리자가 규칙 검사를 넘기고 외주 작업실에 전달한 작업입니다.
                {item.metadata.partnerReleaseOverride.approvedBy
                  ? ` (${item.metadata.partnerReleaseOverride.approvedBy})`
                  : ""}
              </p>
              {item.metadata.partnerReleaseOverride.overriddenReasons?.length ? (
                <ul className="mt-1 list-disc space-y-1 pl-5">
                  {item.metadata.partnerReleaseOverride.overriddenReasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              ) : null}
            </section>
          )}
          {/*
            보류 상태에서는 사유가 없어도 상자를 띄웁니다.
            사유가 비어 있으면 "왜 보류인지 모르겠다"는 상태가 되어 손을 못 댑니다.
          */}
          {item.status === "on_hold" ? (
            <section className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm leading-6 text-red-800">
              <p className="font-bold">보류 사유</p>
              {item.review_note && <p className="mt-1">{item.review_note}</p>}
              {item.metadata?.validation?.issues?.length ? (
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {item.metadata.validation.issues.map((issue) => <li key={issue}>{issue}</li>)}
                </ul>
              ) : null}
              {!item.review_note && !item.metadata?.validation?.issues?.length ? (
                <p className="mt-1">
                  기록된 사유가 없습니다. 예전에 걸렸던 보류가 그대로 남아 있는 경우입니다.
                </p>
              ) : null}
              <p className="mt-2 text-xs opacity-80">
                목업 이미지를 다시 만들어도 보류는 자동으로 풀리지 않습니다.
                내용을 확인하셨다면 아래에서 직접 해제해 주세요. AI를 부르지 않습니다.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  onClick={() => void update(item.id, { action: "clear_hold" })}
                  className="rounded-xl border border-red-300 bg-white px-4 py-2 text-xs font-bold text-red-800 hover:bg-red-100"
                >
                  보류 해제 · 검토요청으로
                </button>
                <button
                  onClick={() => void update(item.id, { status: "approved" })}
                  className="rounded-xl bg-red-800 px-4 py-2 text-xs font-bold text-white hover:bg-red-700"
                >
                  확인했습니다 · 바로 승인
                </button>
              </div>
            </section>
          ) : null}
          {item.content_review_assets?.some((asset) =>
            reviewMode || Boolean(item.metadata?.portfolioStage) || asset.asset_type === "thumbnail") ? (
            <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[...item.content_review_assets]
                .sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0))
                .filter((asset) => reviewMode || Boolean(item.metadata?.portfolioStage) || asset.asset_type === "thumbnail")
                .map((asset, index) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={asset.id}
                  src={asset.public_url}
                  alt={`${item.title} 검토 이미지 ${index + 1}`}
                  className="w-full rounded-xl border border-[var(--line)]"
                />
              ))}
            </div>
          ) : null}
          {item.status !== "published" && !item.metadata?.trial && item.metadata?.generated?.bodyHtml
            && (item.format === "portfolio" || item.metadata.writingPlan?.topicId) && (
            <StoryMaterials
              noteRef={item.format === "portfolio" ? itemNoteRef(item.id) : item.metadata.writingPlan!.topicId!}
              portfolio={item.format === "portfolio"}
              canRewrite={item.status === "review_required" || item.status === "on_hold"}
              rewriting={draftRewritingId === item.id || regeneratingId === item.id}
              onRewrite={() => void (item.format === "portfolio"
                ? rewriteDraftOnly(item)
                : update(item.id, {
                  action: "regenerate",
                  // 요청을 적어 보내야 주제와 조사해 둔 사실을 그대로 두고 다시 씁니다.
                  review_note: "사례 메모와 이미지에 담긴 실제 이야기를 본문에 녹여 주세요. 주제와 확인된 사실은 그대로 둡니다.",
                }))}
            />
          )}
          {item.status !== "published" && item.metadata?.consistencyCheck && item.metadata.generated && (
            <ConsistencyPanel record={item.metadata.consistencyCheck} generated={item.metadata.generated} />
          )}
          {item.metadata?.generated?.bodyHtml && (
            <details className="mt-5 rounded-xl border border-[var(--line)] bg-white p-5">
              <summary className="cursor-pointer font-bold">이미지가 배치된 글 전체 미리보기</summary>
              <div className="column-body mt-5" dangerouslySetInnerHTML={{ __html: item.metadata.generated.bodyHtml }} />
              {item.metadata.generated.faq?.length ? <section className="mt-7 border-t border-[var(--line)] pt-5"><h3 className="text-lg font-bold">FAQ</h3>{item.metadata.generated.faq.map((faq) => <div key={faq.question} className="mt-4"><p className="font-bold" dangerouslySetInnerHTML={{ __html: faq.displayQuestionHtml || faqQuestionHtml(faq.question) }} /><p className="mt-1 text-sm leading-6 text-[var(--muted)]" dangerouslySetInnerHTML={{ __html: faq.displayAnswerHtml || faqAnswerHtml(faq.answer) }} /></div>)}</section> : null}
              {(item.metadata.generated.sourceUrls?.length || item.format === "portfolio") ? (
                <div
                  className="column-body mt-7 border-t border-[var(--line)] pt-5"
                  dangerouslySetInnerHTML={{
                    __html: sourceSectionHtml(item.metadata.generated.sourceUrls, {
                      note: item.format === "portfolio" ? PRIVATE_PORTFOLIO_SOURCE_NOTE : null,
                    }),
                  }}
                />
              ) : null}
            </details>
          )}
          {/* 작가가 등록하지 못한 경우를 대비해 관리자도 발행 완료를 등록할 수 있게 합니다. */}
          {!reviewMode
            && (item.channel === "naver_consulting" || item.channel === "naver_design")
            && (item.status === "approved" || item.status === "naver_ready" || item.status === "scheduled") && (
            <div className="mt-5 rounded-xl border border-teal-200 bg-teal-50/60 p-4">
              <p className="text-sm font-bold text-teal-950">발행 완료 등록</p>
              <p className="mt-1 text-xs text-teal-900">
                네이버에 이미 올린 글이라면 그 주소를 넣어 발행 완료로 옮깁니다. 외주 작업실에서 등록하지 못했을 때 쓰세요.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <input
                  className="input flex-1"
                  placeholder="https://blog.naver.com/계정/게시글번호"
                  value={publishUrls[item.id] ?? ""}
                  onChange={(event) => setPublishUrls((current) => ({ ...current, [item.id]: event.target.value }))}
                />
                <button
                  onClick={() => void markPublished(item)}
                  disabled={publishingId === item.id || !(publishUrls[item.id] || "").trim()}
                  className="rounded-xl border border-teal-300 bg-white px-4 py-2 text-sm font-bold text-teal-950 disabled:opacity-50"
                >
                  {publishingId === item.id ? "등록 중…" : "발행 완료로 등록"}
                </button>
              </div>
            </div>
          )}
          {/* 만들어진 이미지가 마음에 들지 않으면 직접 만든 이미지로 바꿉니다. */}
          {item.format === "portfolio" && item.status !== "published" && (
            <form
              className="mt-5 rounded-xl border border-violet-200 bg-violet-50/60 p-4"
              onSubmit={(event) => {
                event.preventDefault();
                void uploadMockupImages(item, event.currentTarget);
              }}
            >
              <p className="text-sm font-bold text-violet-950">이미지 직접 올리기</p>
              <p className="mt-1 text-xs text-violet-900">
                직접 만드신 이미지로 바꿉니다. 올린 이미지는 &lsquo;다시 만들기&rsquo;를 눌러도 확인 없이 지워지지 않습니다.
                PNG · JPG · WEBP, 한 장에 12MB까지.
              </p>
              {item.metadata?.manualMockupOverride ? (
                <p className="mt-2 rounded-lg bg-violet-100 px-3 py-2 text-xs font-bold text-violet-950">
                  지금 이 작업은 직접 올린 이미지를 쓰고 있습니다.
                </p>
              ) : null}
              <label className="mt-3 block text-xs font-bold text-violet-950">대표 썸네일 (1장)</label>
              <input type="file" name="thumbnail" accept="image/png,image/jpeg,image/webp" className="mt-1 block w-full text-sm" />
              <label className="mt-3 block text-xs font-bold text-violet-950">본문 이미지 (여러 장 선택 가능)</label>
              <input type="file" name="bodyImages" accept="image/png,image/jpeg,image/webp" multiple className="mt-1 block w-full text-sm" />
              <button
                type="submit"
                disabled={uploadingImagesId === item.id}
                className="mt-3 rounded-xl border border-violet-300 bg-white px-4 py-2 text-sm font-bold text-violet-950 disabled:cursor-wait disabled:opacity-60"
              >
                {uploadingImagesId === item.id ? "올리는 중…" : "이 이미지로 교체"}
              </button>
            </form>
          )}
          {/* 표지 문구는 사람이 고르거나 직접 씁니다. 고른 문구는 다음 추천에 반영됩니다. */}
          {item.format === "portfolio" && item.status !== "published" && (
            <div className="mt-5 rounded-xl border border-sky-200 bg-sky-50/60 p-4">
              <p className="text-sm font-bold text-sky-950">표지 문구</p>
              <p className="mt-1 text-xs text-sky-900">
                지금 문구: <b>{item.metadata?.coverTitle?.title || "아직 정하지 않음 (자동 생성)"}</b>
              </p>
              {item.cover_title_suggestions?.length ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  {item.cover_title_suggestions.map((suggestion) => (
                    <button
                      key={suggestion}
                      onClick={() => void saveCoverTitle(item, suggestion, true)}
                      disabled={savingCoverId === item.id}
                      className="rounded-full border border-sky-300 bg-white px-3.5 py-2 text-sm font-bold text-sky-950 disabled:cursor-wait disabled:opacity-60"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-2">
                <input
                  className="input flex-1"
                  placeholder="직접 쓰기 (2~40자)"
                  value={coverDrafts[item.id] ?? ""}
                  onChange={(event) => setCoverDrafts((current) => ({ ...current, [item.id]: event.target.value }))}
                />
                <button
                  onClick={() => void saveCoverTitle(item, coverDrafts[item.id] || "", false)}
                  disabled={savingCoverId === item.id || !(coverDrafts[item.id] || "").trim()}
                  className="rounded-xl border border-sky-300 bg-white px-4 py-2 text-sm font-bold text-sky-950 disabled:opacity-50"
                >
                  {savingCoverId === item.id ? "저장 중…" : "이 문구로 저장"}
                </button>
              </div>
              <p className="mt-2 text-xs text-sky-900">
                저장한 뒤 아래 &lsquo;② 이미지만 다시 만들기&rsquo;를 누르면 표지에 반영됩니다.
              </p>
            </div>
          )}
          {reviewMode && (
            <div className="mt-5 border-t border-[var(--line)] pt-5">
              {/* 사람이 직접 고쳐 저장합니다. AI를 부르지 않아 요금이 들지 않고 즉시 반영됩니다. */}
              {manualDrafts[item.id] ? (
                <div className="mb-4 rounded-xl border border-emerald-300 bg-emerald-50/60 p-4">
                  <p className="text-sm font-bold text-emerald-950">직접 수정</p>
                  <p className="mt-1 text-xs text-emerald-900">
                    고치고 저장하면 바로 반영됩니다. AI를 부르지 않아 요금이 들지 않고 기다릴 필요도 없습니다.
                  </p>
                  <label className="mt-3 block text-xs font-bold text-emerald-950">제목</label>
                  <input
                    className="input mt-1"
                    value={manualDrafts[item.id].title}
                    onChange={(event) => setManualDrafts((current) => ({
                      ...current,
                      [item.id]: { ...current[item.id], title: event.target.value },
                    }))}
                  />
                  <label className="mt-3 block text-xs font-bold text-emerald-950">
                    본문 (h2, h3, p, ul, ol, li, strong, blockquote, a 태그를 쓸 수 있습니다)
                  </label>
                  <textarea
                    className="input mt-1 font-mono text-xs"
                    rows={16}
                    value={manualDrafts[item.id].bodyHtml}
                    onChange={(event) => setManualDrafts((current) => ({
                      ...current,
                      [item.id]: { ...current[item.id], bodyHtml: event.target.value },
                    }))}
                  />
                  {manualDrafts[item.id].faq.map((faq, index) => {
                    const change = (part: { question?: string; answer?: string }) => setManualDrafts((current) => ({
                      ...current,
                      [item.id]: {
                        ...current[item.id],
                        faq: current[item.id].faq.map((entry, at) => (at === index ? { ...entry, ...part } : entry)),
                      },
                    }));
                    return (
                      <div key={index} className="mt-3">
                        <p className="text-xs font-bold text-emerald-950">FAQ {index + 1}</p>
                        <input
                          className="input mt-1"
                          aria-label={`FAQ ${index + 1} 질문`}
                          value={faq.question}
                          onChange={(event) => change({ question: event.target.value })}
                        />
                        <textarea
                          className="input mt-1 text-sm"
                          rows={3}
                          aria-label={`FAQ ${index + 1} 답`}
                          value={faq.answer}
                          onChange={(event) => change({ answer: event.target.value })}
                        />
                      </div>
                    );
                  })}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      onClick={() => void saveManualEdit(item)}
                      disabled={savingEditId === item.id}
                      className="btn-gradient rounded-xl px-4 py-2 text-sm font-bold text-white disabled:cursor-wait disabled:opacity-60"
                    >
                      {savingEditId === item.id ? "저장 중…" : "수정 내용 저장"}
                    </button>
                    <button
                      onClick={() => setManualDrafts((current) => {
                        const next = { ...current };
                        delete next[item.id];
                        return next;
                      })}
                      className="rounded-xl bg-stone-100 px-4 py-2 text-sm font-bold"
                    >
                      취소
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  onClick={() => setManualDrafts((current) => ({
                    ...current,
                    [item.id]: {
                      title: item.title || "",
                      bodyHtml: String(item.metadata?.generated?.bodyHtml || ""),
                      faq: (item.metadata?.generated?.faq || []).map(({ question, answer }) => ({ question, answer })),
                    },
                  }))}
                  className="mb-4 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2 text-sm font-bold text-emerald-950"
                >
                  직접 수정하기 (AI 호출 없음)
                </button>
              )}
              <textarea className="input" rows={3} value={notes[item.id] || ""} onChange={(event) => setNotes((current) => ({ ...current, [item.id]: event.target.value }))} placeholder="수정 요청이나 가려야 할 내용을 적어주세요." />
              <div className="mt-3 flex flex-wrap gap-2">
                {/*
                  적어 둔 요청사항만 인공지능이 반영합니다. 목업 이미지는 그대로 둡니다.
                  아래 '처음부터 다시 쓰기'와 달리 이미 쓴 글을 살려 둡니다.
                */}
                <button
                  onClick={() => void reviseDraft(item)}
                  disabled={revisingId === item.id || regeneratingId === item.id}
                  className="btn-gradient rounded-xl px-4 py-2 text-sm font-bold text-white disabled:cursor-wait disabled:opacity-60"
                >
                  {revisingId === item.id ? "요청 반영 중…" : "AI로 이 요청만 반영 (이미지 그대로)"}
                </button>
                {/*
                  포트폴리오에서는 이 버튼이 언제나 오류만 냅니다. 서버가
                  '목업·본문 다시 만들기를 쓰라'고 되돌려 보내기 때문입니다.
                  누를 수 있는데 늘 실패하는 버튼은 없는 것만 못합니다.
                */}
                {item.format !== "portfolio" && (
                  <button
                    onClick={() => void update(item.id, { status: "creating", review_note: notes[item.id] || "" })}
                    disabled={regeneratingId === item.id || revisingId === item.id}
                    className="rounded-xl border border-[var(--line)] bg-white px-4 py-2 text-sm font-bold disabled:cursor-wait disabled:opacity-60"
                  >
                    {regeneratingId === item.id ? "다시 쓰는 중" : "처음부터 다시 쓰기"}
                  </button>
                )}
                {item.format !== "portfolio" && (
                  <button
                    onClick={() => void replaceTopic(item)}
                    disabled={regeneratingId === item.id}
                    className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-bold text-amber-950 disabled:cursor-wait disabled:opacity-60"
                  >
                    {regeneratingId === item.id ? "새 주제 선정 중" : "다른 주제로 교체"}
                  </button>
                )}
                <button onClick={() => void update(item.id, { status: "approved", review_note: notes[item.id] || "" })} className="btn-gradient rounded-xl px-4 py-2 text-sm font-bold text-white">완성본 승인</button>
                <button
                  onClick={() => void update(item.id, { status: "on_hold", review_note: (notes[item.id] || "").trim() })}
                  disabled={!canHold}
                  aria-describedby={!canHold ? `hold-reason-hint-${item.id}` : undefined}
                  className="rounded-xl bg-stone-100 px-4 py-2 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-50"
                >
                  보류
                </button>
                {!canHold && (
                  <p id={`hold-reason-hint-${item.id}`} className="self-center text-xs text-[var(--muted)]">
                    보류는 사유를 적어야 걸 수 있습니다.
                  </p>
                )}
              </div>
            </div>
          )}
          {!reviewMode && (
            <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-[var(--line)] pt-4">
              {/* 다시 만들기 계열은 발행 전에만 의미가 있습니다. 삭제는 발행 완료 항목에도 필요합니다. */}
              {item.status !== "published" && item.format === "portfolio" && (
                <p className="w-full text-right text-xs text-[var(--muted)]">
                  ① 이미 있는 이미지의 자리만 정리 · ② 이미지를 새로 그림(블러 규칙도 여기서 다시 적용) · ③ 이미지와 글을 처음부터 (AI 요금 발생)
                </p>
              )}
              {item.status !== "published" && item.format === "portfolio" && (
                <>
                  {!item.metadata?.candidateId && (
                    <>
                      <div className="flex min-w-[320px] flex-1 flex-wrap justify-end gap-2">
                        <input
                          type="url"
                          aria-label={`${item.title} 네이버웍스 공유 주소`}
                          className="min-w-[250px] flex-1 rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs"
                          placeholder="https://works.do/..."
                          value={sourceLinks[item.id] || ""}
                          disabled={sourceUploadingId === item.id}
                          onChange={(event) => setSourceLinks((current) => ({
                            ...current,
                            [item.id]: event.target.value,
                          }))}
                        />
                        <button
                          type="button"
                          onClick={() => void connectPortfolioSourceLink(item)}
                          disabled={sourceUploadingId === item.id}
                          className="inline-flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-950 hover:bg-emerald-100 disabled:cursor-wait disabled:opacity-60"
                        >
                          <Upload size={15} />
                          {sourceUploadingId === item.id ? "공유 원본 연결 중…" : "공유 주소로 원본 연결"}
                        </button>
                      </div>
                      <label
                        className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-950 hover:bg-emerald-100 has-[:disabled]:cursor-wait has-[:disabled]:opacity-60"
                        aria-disabled={sourceUploadingId === item.id}
                      >
                        <input
                          type="file"
                          accept=".ppt,.pptx,.pptm,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation"
                          className="sr-only"
                          disabled={sourceUploadingId === item.id}
                          onChange={(event) => {
                            const file = event.currentTarget.files?.[0];
                            event.currentTarget.value = "";
                            if (file) void connectPortfolioSource(item, file);
                          }}
                        />
                        <Upload size={15} />
                        {sourceUploadingId === item.id
                          ? "원본 연결·재생성 요청 중…"
                          : "원본 PPT 연결 후 재생성"}
                      </label>
                    </>
                  )}
                  {isPortfolioConversionHold(item) && (
                    <button
                      onClick={() => void update(item.id, { action: "retry_portfolio_conversion" })}
                      disabled={regeneratingId === item.id || rebuildingId === item.id || mockupRebuildingId === item.id}
                      className="inline-flex items-center gap-2 rounded-xl border border-blue-300 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-950 hover:bg-blue-100 disabled:cursor-wait disabled:opacity-60"
                    >
                      <RotateCcw size={15} className={regeneratingId === item.id ? "animate-spin" : ""} />
                      {regeneratingId === item.id ? "원본 PPT 변환 다시 시도 중…" : "원본 PPT 변환 다시 시도"}
                    </button>
                  )}
                  {item.status === "on_hold" && item.review_note?.startsWith("MISSING_FONTS:") && (
                    <button
                      onClick={() => void update(item.id, { action: "retry_missing_fonts" })}
                      disabled={regeneratingId === item.id}
                      className="inline-flex items-center gap-2 rounded-xl border border-cyan-300 bg-cyan-50 px-3 py-2 text-xs font-bold text-cyan-950 disabled:cursor-wait disabled:opacity-60"
                    >
                      <RotateCcw size={15} className={regeneratingId === item.id ? "animate-spin" : ""} />
                      {regeneratingId === item.id ? "글꼴 확인 후 재요청 중" : "글꼴 설치 후 다시 처리"}
                    </button>
                  )}
                  {!item.metadata?.generated?.bodyHtml && (
                    <button
                      onClick={() => void update(item.id, { action: "restore_portfolio_draft" })}
                      disabled={regeneratingId === item.id || rebuildingId === item.id || mockupRebuildingId === item.id}
                      className="inline-flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-950 hover:bg-emerald-100 disabled:cursor-wait disabled:opacity-60"
                    >
                      <RotateCcw size={15} className={regeneratingId === item.id ? "animate-spin" : ""} />
                      {regeneratingId === item.id ? "기존 본문 복구 중…" : "기존 본문 복구"}
                    </button>
                  )}
                  {item.metadata?.generated?.bodyHtml && (
                    <button
                      onClick={() => void update(item.id, { action: "reflow_portfolio_images" })}
                      disabled={regeneratingId === item.id || rebuildingId === item.id || mockupRebuildingId === item.id}
                      className="inline-flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-950 hover:bg-emerald-100 disabled:cursor-wait disabled:opacity-60"
                    >
                      <RotateCcw size={15} className={regeneratingId === item.id ? "animate-spin" : ""} />
                      {regeneratingId === item.id ? "배치 정리 중…" : "① 이미지 배치만 정리 · 새로 안 만듦"}
                    </button>
                  )}
                  {item.title === HYUNDAI_MANUAL_MOCKUP_LEGACY_TITLE && (
                    <button
                      onClick={() => void update(item.id, { action: "correct_hyundai_content" })}
                      disabled={regeneratingId === item.id || rebuildingId === item.id || mockupRebuildingId === item.id}
                      className="inline-flex items-center gap-2 rounded-xl border border-orange-300 bg-orange-50 px-3 py-2 text-xs font-bold text-orange-950 hover:bg-orange-100 disabled:cursor-wait disabled:opacity-60"
                    >
                      <Sparkles size={15} />
                      {regeneratingId === item.id
                        ? "생활폐기물 입찰 내용 정정 중…"
                        : "생활폐기물 입찰 내용으로 정정"}
                    </button>
                  )}
                  <button
                    onClick={() => void rebuildMockupsOnly(item)}
                    disabled={regeneratingId === item.id || rebuildingId === item.id || mockupRebuildingId === item.id}
                    className="inline-flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-bold text-sky-950 hover:bg-sky-100 disabled:cursor-wait disabled:opacity-60"
                  >
                    <RotateCcw size={15} className={mockupRebuildingId === item.id ? "animate-spin" : ""} />
                    {mockupRebuildingId === item.id
                      ? "이미지 다시 만드는 중…"
                      : "② 이미지만 다시 만들기 · 글은 그대로 (블러는 여기)"}
                  </button>
                  <button
                    onClick={() => void rewriteDraftOnly(item)}
                    disabled={regeneratingId === item.id || rebuildingId === item.id
                      || mockupRebuildingId === item.id || draftRewritingId === item.id}
                    className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-950 hover:bg-emerald-100 disabled:cursor-wait disabled:opacity-60"
                  >
                    <RotateCcw size={15} className={draftRewritingId === item.id ? "animate-spin" : ""} />
                    {draftRewritingId === item.id
                      ? "글 다시 쓰는 중…"
                      : "③ 글만 다시 쓰기 · 이미지는 그대로 (AI 사용)"}
                  </button>
                  <button
                    onClick={() => void rebuild(item)}
                    disabled={regeneratingId === item.id || rebuildingId === item.id
                      || mockupRebuildingId === item.id || draftRewritingId === item.id}
                    className="inline-flex items-center gap-2 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-bold text-violet-950 hover:bg-violet-100 disabled:cursor-wait disabled:opacity-60"
                  >
                    <RotateCcw size={15} className={rebuildingId === item.id ? "animate-spin" : ""} />
                    {rebuildingId === item.id
                      ? item.metadata?.portfolioStage === "draft_failed"
                        ? "본문만 다시 생성 중…"
                        : "이미지와 글 전부 다시 만드는 중…"
                      : item.metadata?.portfolioStage === "draft_failed"
                        ? "본문만 다시 생성"
                        : "④ 이미지와 글 전부 다시 만들기 · AI 사용"}
                  </button>
                </>
              )}
              {/*
                예약 일정이 만들어 둔 '주제 후보' 를 실제로 시작하는 버튼입니다.

                크론은 비용 보호를 위해 자리만 만들어 두고 AI를 부르지 않습니다.
                그런데 사람이 확인해서 시작할 버튼이 없어서, 이 항목들이 아무것도
                하지 않은 채 계속 쌓이기만 했습니다. 요약 문구는 "관리자 확인 후에만
                실행됩니다"라고 하는데 확인할 방법이 없던 상태입니다.
                홈페이지 칼럼은 칼럼 관리자에서 따로 만들므로 제외합니다.
              */}
              {item.format !== "portfolio"
                && item.channel !== "homepage"
                && item.status === "topic_candidate" && (
                <button
                  onClick={() => void update(item.id, { action: "regenerate" })}
                  disabled={regeneratingId === item.id}
                  className="inline-flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-950 hover:bg-emerald-100 disabled:cursor-wait disabled:opacity-60"
                >
                  <RotateCcw size={15} className={regeneratingId === item.id ? "animate-spin" : ""} />
                  {regeneratingId === item.id
                    ? "주제 조사부터 만드는 중…"
                    : "지금 원고 만들기 · AI 사용"}
                </button>
              )}
              {item.format !== "portfolio"
                && (
                  item.status === "creating"
                  || item.status === "on_hold"
                  || Boolean(item.metadata?.pendingRevision?.note)
                ) && (
                <button
                  onClick={() => void update(item.id, { action: "regenerate" })}
                  disabled={regeneratingId === item.id}
                  className="inline-flex items-center gap-2 rounded-xl border border-[var(--line)] bg-white px-3 py-2 text-xs font-bold hover:bg-stone-50 disabled:cursor-wait disabled:opacity-60"
                >
                  <RotateCcw size={15} className={regeneratingId === item.id ? "animate-spin" : ""} />
                  {regeneratingId === item.id
                    ? "초안 다시 만드는 중"
                    : item.metadata?.pendingRevision?.note
                      ? "보존된 수정 요청 다시 반영"
                      : "멈춘 초안 다시 만들기"}
                </button>
              )}
              {item.format !== "portfolio"
                && (item.status === "review_required" || item.status === "on_hold" || item.status === "approved") && (
                <button
                  onClick={() => void replaceTopic(item)}
                  disabled={regeneratingId === item.id}
                  className="inline-flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-950 hover:bg-amber-100 disabled:cursor-wait disabled:opacity-60"
                >
                  <RotateCcw size={15} className={regeneratingId === item.id ? "animate-spin" : ""} />
                  {regeneratingId === item.id ? "새 주제 선정 중" : "중복 검사 후 다른 주제로 교체"}
                </button>
              )}
              <button
                onClick={() => void remove(item)}
                className="inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-50"
              >
                <Trash2 size={15} /> 작업 삭제
              </button>
            </div>
          )}
          </div>
          )}
        </article>
        );
      })}
      </div>
      )}
    </div>
  );
}
