import { itemNoteRef } from "@/lib/content-ops/case-note";
import { partnerImageRequests, type ImageRequestRecord } from "@/lib/content-ops/image-requests";
import { listPlanImages } from "@/lib/planner/images";
import { kstDateOf, upcomingHolidayName } from "@/lib/content-ops/holiday-ahead";
import { loadHolidays } from "@/lib/content-ops/holiday-ahead-run";
import { NextResponse } from "next/server";
import { authenticatedPartner, contentAdmin } from "@/lib/content-ops/data";
import {
  PARTNER_CHANNELS,
  PARTNER_VISIBLE_STATUSES,
  isPartnerChannel,
  isVisibleToPartner,
  partnerAssetUrl,
  replaceAdminAssetUrls,
  replaceFiguresWithMarkers,
} from "@/lib/partner-portal";
import { expectedNaverAccount } from "@/lib/publication";
import { sanitizeGeneratedHtml } from "@/lib/security/html";
import { PRIVATE_PORTFOLIO_SOURCE_NOTE } from "@/lib/content-ops/source-section";
import {
  loadProductionImageManifests, projectProductionPortfolioImages, productionImageProjectionErrorCode,
} from "@/lib/portfolio/production-image-projection";

export const dynamic = "force-dynamic";

type GeneratedContent = {
  bodyHtml?: string;
  faq?: { question: string; answer: string }[];
  tags?: string[];
  sourceUrls?: string[];
};

type ReviewAsset = {
  id: string;
  asset_type: "thumbnail" | "body_image" | "article_preview";
  public_url: string;
  sort_order: number | null;
};

type WorkItemRow = {
  id: string;
  channel: "naver_consulting" | "naver_design";
  format: string;
  title: string;
  summary: string;
  status: string;
  scheduled_at: string | null;
  published_at: string | null;
  published_url: string | null;
  metadata: {
    generated?: GeneratedContent;
    novelty?: {
      duplicate?: boolean;
    };
    partnerReleaseOverride?: {
      approvedAt?: string;
    };
    validation?: {
      issues?: string[];
    };
    partnerHandoff?: {
      publishedUrl?: string;
      completedAt?: string;
      forceApproved?: boolean;
      forceApprovalMemo?: string;
    };
    publicationValidation?: {
      duplicateLegacyUrl?: boolean;
    };
    // 보존 정책이 발행 완료 원고의 본문을 비운 시각.
    bodyPurgedAt?: string;
    // 편성표에서 나온 글이면 그 칸 id. 직원이 올린 이미지를 찾는 데 씁니다.
    writingPlan?: { topicId?: string | null };
    // 외주 작가에게 찾아 달라고 부탁할 이미지 목록.
    imageRequests?: ImageRequestRecord;
  } | null;
  content_review_assets: ReviewAsset[] | null;
};

export async function GET(request: Request) {
  const user = await authenticatedPartner();
  if (!user) return NextResponse.json({ error: "접근 권한이 없습니다." }, { status: 401 });

  const url = new URL(request.url);
  const requestedChannel = url.searchParams.get("channel");
  if (requestedChannel && !isPartnerChannel(requestedChannel)) {
    return NextResponse.json({ error: "허용되지 않은 채널입니다." }, { status: 400 });
  }

  let query = contentAdmin()
    .from("content_work_items")
    .select(
      "id, channel, format, title, summary, status, scheduled_at, published_at, published_url, metadata, content_review_assets(id, asset_type, public_url, sort_order)",
    )
    .in("channel", PARTNER_CHANNELS)
    .in("status", PARTNER_VISIBLE_STATUSES)
    .order("published_at", { ascending: false, nullsFirst: false })
    .order("scheduled_at", { ascending: true, nullsFirst: false });

  if (requestedChannel) query = query.eq("channel", requestedChannel);

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  let visibleItems = ((data || []) as WorkItemRow[]).filter((item) => isVisibleToPartner(item));
  try {
    const manifests = await loadProductionImageManifests(visibleItems, contentAdmin());
    visibleItems = projectProductionPortfolioImages(visibleItems, manifests);
  } catch (projectionError) {
    return NextResponse.json({ error: "확정 이미지 연결을 확인하지 못했습니다. 관리자에게 알려 주세요.",
      code: productionImageProjectionErrorCode(projectionError) }, { status: 409 });
  }

  // 노출 판단은 lib/partner-portal 한 곳에서만 합니다.
  // 관리자 화면이 같은 함수로 사유를 보여 주므로, 여기서 조용히 빠지는 작업이 없습니다.
  const today = kstDateOf(new Date());
  const holidays = await loadHolidays(today);
  const mapped = visibleItems
    .map((item) => {
      const hasLegacyDuplicateUrl = item.metadata?.publicationValidation?.duplicateLegacyUrl === true;
      const forceApprovalMemo = item.metadata?.partnerHandoff?.forceApproved === true
        && typeof item.metadata.partnerHandoff.forceApprovalMemo === "string"
        ? item.metadata.partnerHandoff.forceApprovalMemo
        : null;
      const storedAssets = [...(item.content_review_assets || [])]
        .sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0));
      const uploadableAssets = storedAssets.filter((asset) => asset.asset_type !== "article_preview");
      const generated = item.metadata?.generated || {};
      const originalBodyHtml = sanitizeGeneratedHtml(generated.bodyHtml || "");
      let thumbnailNumber = 0;
      let bodyImageNumber = 0;

      return {
        id: item.id,
        channel: item.channel,
        format: item.format,
        title: item.title,
        summary: item.summary,
        status: item.status,
        scheduledAt: item.scheduled_at,
        holiday: item.status === "published" ? null : upcomingHolidayName(item.scheduled_at, holidays, today),
        publishedAt: item.published_at,
        publishedUrl: hasLegacyDuplicateUrl
          ? null
          : item.published_url || item.metadata?.partnerHandoff?.publishedUrl || null,
        publicationWarning: hasLegacyDuplicateUrl
          ? "기존 발행 URL이 다른 작업과 중복되어 관리자 확인이 필요합니다."
          : forceApprovalMemo
            ? "주소 형식을 확인하지 않고 메모로 강제승인한 항목입니다."
            : null,
        forceApprovalMemo,
        // 발행이 끝난 원고는 보존 정책이 본문을 비웁니다. 글이 없어진 것과
        // 정리된 것을 화면에서 구분할 수 있어야 작가가 헤매지 않습니다.
        bodyPurgedAt: item.metadata?.bodyPurgedAt || null,
        completedAt: item.metadata?.partnerHandoff?.completedAt || null,
        previewHtml: replaceAdminAssetUrls(originalBodyHtml, storedAssets),
        copyHtml: replaceFiguresWithMarkers(originalBodyHtml),
        faq: Array.isArray(generated.faq) ? generated.faq : [],
        tags: Array.isArray(generated.tags) ? generated.tags : [],
        sourceUrls: Array.isArray(generated.sourceUrls) ? generated.sourceUrls : [],
        sourceNote: item.format === "portfolio" ? PRIVATE_PORTFOLIO_SOURCE_NOTE : null,
        assets: uploadableAssets.map((asset) => {
          const order = asset.asset_type === "thumbnail"
            ? ++thumbnailNumber
            : ++bodyImageNumber;
          return {
            id: asset.id,
            type: asset.asset_type,
            order,
            previewUrl: partnerAssetUrl(asset.id),
            downloadUrl: partnerAssetUrl(asset.id, true),
          };
        }),
        imageRequests: item.format === "portfolio"
          ? { requests: [], places: {} as Record<string, string> }
          : partnerImageRequests(item.metadata?.imageRequests, originalBodyHtml),
        planTopicId: item.format === "portfolio"
          ? itemNoteRef(item.id)
          : typeof item.metadata?.writingPlan?.topicId === "string" ? item.metadata.writingPlan.topicId : null,
      };
    });

  /*
   * 편성 칸에 직원이 올린 이미지를 붙입니다. 글을 쓰는 AI는 이미지를 만들지 않아서,
   * 실제 작업 화면은 이렇게 사람이 올린 것만 들어갑니다. 못 읽어도 글은 보여 줍니다.
   */
  const topicIds = [...new Set(mapped.flatMap((item) => (item.planTopicId ? [item.planTopicId] : [])))];
  const planImages = topicIds.length ? await listPlanImages(topicIds).catch(() => []) : [];
  const items = mapped.map(({ planTopicId, imageRequests, ...item }) => ({
    ...item,
    imageRequests: imageRequests.requests,
    planImages: planImages.filter((image) => image.topicId === planTopicId)
      .map((image) => ({ id: image.id, fileName: image.fileName, url: image.url,
        place: imageRequests.places[image.id] || null })),
  }));

  const channels = PARTNER_CHANNELS.map((channel) => {
    const account = expectedNaverAccount(channel);
    return {
      value: channel,
      account,
      blogUrl: account ? `https://blog.naver.com/${account}` : null,
    };
  });

  return NextResponse.json({ items, channels }, {
    headers: { "Cache-Control": "private, no-store", Vary: "Cookie" },
  });
}
