import { contentAdmin } from "@/lib/content-ops/data";
import { FRIENDLY_EDITORIAL_STYLE_RULES, NEW_EDITORIAL_STYLE_RULES } from "@/lib/content-ops/editorial-style";
import {
  portfolioContactSection,
  portfolioWritingFor,
  portfolioWritingPrompt,
  type PortfolioWriting,
} from "@/lib/content-ops/portfolio-writing";
import { editorialPublicationIssues } from "@/lib/content-ops/editorial-policy";
import { insertSentenceBreaks } from "@/lib/content-ops/sentence-breaks-html";
import { validatePortfolioBodyHtml } from "@/lib/content-ops/portfolio-rules";
import { generateGeminiJson } from "./gemini";
import type { GeneratedPortfolioAsset } from "./mockup";
import type { PortfolioVisualReview } from "./visual-review";
import { fetchExistingDesignBlogTitles } from "./naver-blog";
import { sanitizeGeneratedHtml, sanitizeInlineHtml } from "@/lib/security/html";
import { yieldPortfolioCheckpointIfNeeded } from "./checkpoint";
import {
  PORTFOLIO_DRAFT_TEXT_TIMEOUT_MS,
  PORTFOLIO_DRAFT_VISION_TIMEOUT_MS,
} from "./draft-budget";
import sharp from "sharp";
import type { GeminiPart } from "@/lib/gemini/client";

/** AI에게 보여 줄 목업 이미지 최대 장수. 늘리면 그만큼 입력 비용이 늘어납니다. */
const MAX_VISION_IMAGES = 4;
/**
 * 보내기 전에 줄일 가로 크기.
 *
 * 본문 목업은 장표 6장을 한 판에 모아 붙인 그림입니다.
 * 너무 작게 줄이면 장표 안의 한글 제목이 뭉개져 무슨 문서인지 못 읽습니다.
 * 1200px 이면 한 장이 대략 400px 이라 큰 제목은 읽힙니다.
 * 더 키우면 응답이 느려져 제한 시간을 넘깁니다.
 */
const VISION_IMAGE_WIDTH = 1200;

/**
 * 완성된 목업 이미지를 AI가 볼 수 있게 준비합니다.
 *
 * 지금까지 AI는 문서를 한 번도 본 적이 없었습니다.
 * 문서 유형과 점수만 받아 쓰다 보니 색상과 내용을 지어냈습니다.
 * 실제로 "네이비 블루"라고 쓴 문서가 빨강·노랑 배색이었던 일이 있었습니다.
 *
 * 여기서 보내는 이미지는 가림 처리가 끝나 블로그에 그대로 올라갈 그림입니다.
 * 원본 PPT나 가리기 전 장표는 보내지 않으므로 새로 나가는 기밀은 없습니다.
 */
async function mockupImageParts(assets: GeneratedPortfolioAsset[]): Promise<GeminiPart[]> {
  const ordered = [
    ...assets.filter((asset) => asset.kind === "thumbnail"),
    ...assets.filter((asset) => asset.kind === "body_image"),
  ].slice(0, MAX_VISION_IMAGES);
  const parts: GeminiPart[] = [];
  for (const asset of ordered) {
    try {
      const { data, error } = await contentAdmin().storage.from(asset.bucket).download(asset.path);
      if (error || !data) continue;
      const bytes = Buffer.from(await data.arrayBuffer());
      const resized = await sharp(bytes)
        .resize({ width: VISION_IMAGE_WIDTH, fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 72 })
        .toBuffer();
      parts.push({ inlineData: { mimeType: "image/jpeg", data: resized.toString("base64") } });
    } catch {
      // 이미지 하나를 못 읽어도 글쓰기는 계속합니다.
    }
  }
  return parts;
}

export type PortfolioDraft = {
  title: string;
  summary: string;
  bodyHtml: string;
  faq: { question: string; answer: string }[];
  tags: string[];
  imageCaptions: string[];
  /** 새 글쓰기 기준으로 쓴 글이면 2. 발행 검사가 분량·FAQ 개수 기준을 빼고 봅니다. */
  writingVersion?: 2;
  /** 새 기준 글의 목표 검색어. */
  keyword?: string;
};

export type PortfolioDraftProgress = {
  attempt: number;
  generated: PortfolioDraft;
  validation: ReturnType<typeof draftIssues>;
};

function clean(value: string) {
  return value.replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function safeDraftHtml(value: string) {
  return sanitizeGeneratedHtml(value);
}

function figureHtml(asset: GeneratedPortfolioAsset, caption: string) {
  const safeCaption = (caption || asset.caption).replace(/[<>]/g, "");
  return `<figure><img src="${asset.url}" alt="${safeCaption}" /><figcaption>${safeCaption}</figcaption></figure>`;
}

function interleaveFigures(
  bodyHtml: string,
  assets: GeneratedPortfolioAsset[],
  captions: string[],
) {
  if (!assets.length) return bodyHtml;
  const paragraphCount = (bodyHtml.match(/<\/p>/gi) || []).length;
  if (!paragraphCount) {
    return `${bodyHtml}${assets.map((asset, index) => figureHtml(asset, captions[index] || asset.caption)).join("")}`;
  }
  const insertionPoints = new Map<number, string[]>();
  assets.forEach((asset, index) => {
    const remainingAssets = assets.length - index - 1;
    const idealPoint = Math.round(((index + 1) * paragraphCount) / (assets.length + 1));
    const previousPoint = [...insertionPoints.keys()].at(-1) || 0;
    const latestAllowedPoint = Math.max(1, paragraphCount - remainingAssets);
    const point = Math.max(previousPoint + 1, Math.min(idealPoint, latestAllowedPoint));
    insertionPoints.set(point, [figureHtml(asset, captions[index] || asset.caption)]);
  });
  let seen = 0;
  return bodyHtml.replace(/<\/p>/gi, (close) => {
    seen += 1;
    return `${close}${(insertionPoints.get(seen) || []).join("")}`;
  });
}

function writingPrompt(input: {
  review: PortfolioVisualReview;
  existingTitles: string[];
  bodyImageCount: number;
  previousIssues?: string[];
  /** 지난 본문 길이. 얼마나 더 써야 하는지 숫자로 알려 줍니다. */
  previousLength?: number;
  /** 장표에서 읽어낸 공개용 제목. 문서가 무엇에 대한 것인지 알려 줍니다. */
  publicTitles?: string[];
  /** 새 글쓰기 기준. 없으면 예전 방식(분량·H2·FAQ 개수)으로 씁니다. */
  writing?: PortfolioWriting | null;
}) {
  const writing = input.writing || null;
  return `당신은 기획 전문가가 이끄는 울림컴퍼니의 디자인 포트폴리오 편집자입니다.
실제 완성 문서의 시각 판정만 근거로 네이버 디자인 블로그에 올릴 비공개 검토 초안을 작성하세요.

원본 파일명과 저장 경로는 개인정보 보호를 위해 제공되지 않습니다. 이를 추측하거나 본문에 쓰지 마세요.
문서 유형: ${input.review.documentType}
업종: ${input.review.industry}
${input.publicTitles?.length
    ? `이 문서의 장표에서 실제로 읽어낸 제목들입니다. 무엇에 대한 문서인지 여기서 파악하고,
글의 주제와 예시를 이 내용에 맞춥니다. 고객사명·사람 이름·연락처는 여기 들어 있지 않습니다.
${JSON.stringify(input.publicTitles)}`
    : "장표 제목을 읽지 못했습니다. 문서 유형과 업종만으로 일반적인 설명을 씁니다."}
고객 분류: ${input.review.clientCategory === "large_company" ? "대기업" : input.review.clientCategory === "public_institution" ? "공공기관" : "일반 프로젝트"}
개인정보를 제외한 장표별 시각 점수와 도식 유형:
${JSON.stringify(input.review.slideAssessments.map((slide) => ({
    quality: slide.quality,
    diagramRichness: slide.diagramRichness,
    visualQuality: slide.visualQuality,
    rarity: slide.rarity,
    textDensity: slide.textDensity,
    diagramTypes: slide.diagramTypes,
  })))}

기존 초안 제목과 겹치지 않아야 합니다:
${JSON.stringify(input.existingTitles.slice(0, 30))}

위에 첨부한 이미지가 이 프로젝트의 완성 목업입니다. 실제로 블로그에 함께 올라갑니다.

가장 먼저 할 일은 이미지에서 읽히는 제목과 문구를 근거로
이 문서가 누구를 대상으로 무엇을 말하는 자료인지 파악하는 것입니다.
그 주제를 글 전체의 중심에 두고, 도입부와 소제목과 예시를 모두 그 주제에 맞춥니다.
문서의 주제를 밝히지 않은 채 디자인 일반론만 늘어놓은 글은 실패한 글입니다.
읽는 사람이 "이건 어떤 문서 이야기인지 알겠다"고 느껴야 합니다.

그 다음은 반드시 눈에 보이는 것만 근거로 쓰세요.
- 색상, 배색 비율, 레이아웃, 들어간 그림과 캐릭터, 도식 형태는 이미지에서 확인한 대로만 씁니다.
- 이미지에서 확인할 수 없는 색상 이름이나 서체 이름을 지어내지 않습니다.
- 흐릿하게 가려진 부분은 읽으려 하지 말고, 그 내용을 추측해 쓰지도 않습니다.
- 가려진 곳에 무엇이 있었는지, 가림 처리 자체를 본문에서 언급하지 않습니다.
- 이미지에 보이는 고객사명·사람 이름·연락처는 본문에 옮기지 않습니다.
- 문서의 주제와 대상 독자는 밝히되, 의뢰한 회사가 어디인지는 밝히지 않습니다.

작성 원칙:
- 울림의 전문성이 보이되, 전문 용어를 나열하지 말고 고객이 이해하기 쉬운 말로 설명합니다.
- 단순히 "예쁘게 디자인했다"가 아니라 정보의 우선순위, 독자의 읽는 순서, 페이지 간 일관성, 설득 구조를 구체적으로 해설합니다.
- 화면에서 확인할 수 없는 매출·성과·고객 반응·제작 기간·의뢰인의 요구를 만들지 않습니다.
- 공개하기 곤란한 고객명이나 개인정보를 본문에서 반복하지 않습니다.
- 원본 파일명, 내부 페이지·슬라이드 번호, 검수용 인덱스, 자동 판정 과정은 절대 노출하지 않습니다.
- 완성작을 깎아내리는 비평, 보완점, 아쉬운 점을 별도 문단으로 만들지 않습니다. 확인된 강점과 울림의 기획 의도를 중심으로 설명합니다.
- "모범적", "완벽한", "압도적", "훌륭한" 같은 근거 없는 자화자찬을 줄이고, 화면에서 확인되는 구체적인 구성으로 전문성을 보여줍니다.
${writing ? "" : `- 본문은 공백 제외 2,800~3,500자를 목표로 하며, 절대 2,500자 아래로 쓰지 않습니다.
- H2는 5개 이상 사용하고, 각 H2 아래에 서로 다른 관점의 설명 문단을 최소 2개씩 작성해 전체 문단을 12개 이상으로 구성합니다.
`}- 다량 문서의 강점은 한 장의 화려함보다 수십 페이지에 걸친 정보 구조, 반복 원칙, 구간별 변주와 읽는 흐름에 있습니다. 이 점을 구체적으로 해설합니다.
- 이미지 태그는 넣지 않습니다. 시스템이 문단 사이에 완성 목업 ${input.bodyImageCount}장을 자동 배치합니다.
${writing ? "" : `- FAQ는 실제 의뢰 고객이 물을 법한 질문과 현실적인 답변 4개로 작성합니다.
`}- 제목에 "포트폴리오", 내부 채널명, 파일명을 기계적으로 붙이지 말고 프로젝트의 기획적 차별점을 드러냅니다.
${writing ? `${portfolioWritingPrompt(writing)}
${NEW_EDITORIAL_STYLE_RULES}` : FRIENDLY_EDITORIAL_STYLE_RULES}
${input.previousIssues?.length ? `이전 결과에서 아래 문제가 있었습니다. 이번에는 반드시 고치세요.
${input.previousIssues.map((issue) => `- ${issue}`).join("\n")}
${input.previousLength && !writing ? `- 지난 본문은 공백 제외 ${input.previousLength}자였습니다. 최소 ${Math.max(400, 2900 - input.previousLength)}자를 더 써서 2,900자 이상으로 만드세요.` : ""}
괄호 안에 적힌 표현이 있다면 그 문장을 통째로 다른 말로 바꾸세요. 같은 낱말을 다시 쓰면 또 걸립니다.
${writing ? "" : "분량은 문장을 늘려서 채우지 말고, 이미지에서 확인한 장표를 하나 더 골라 그 구성과 의도를 새 문단으로 설명해 채우세요."}` : ""}

반드시 JSON만 반환하세요:
{
  "title": "",
  "summary": "",
  "bodyHtml": "<h2>...</h2><p>...</p>",
  "faq": [{"question": "", "answer": ""}],
  "tags": [""],
  "imageCaptions": [${Array.from({ length: input.bodyImageCount }, (_, index) => `"본문 목업 ${index + 1} 설명"`).join(", ")}]
}`;
}

function draftIssues(draft: PortfolioDraft, writing: PortfolioWriting | null = null) {
  // 포트폴리오 원고도 문장마다 줄을 바꿔 저장합니다. 다른 채널과 같은 모습이 됩니다.
  const bodyHtml = insertSentenceBreaks(safeDraftHtml(draft.bodyHtml || ""));
  const plainLength = clean(bodyHtml).replace(/\s/g, "").length;
  const h2Count = (bodyHtml.match(/<h2[\s>]/gi) || []).length;
  const paragraphCount = (bodyHtml.match(/<p[\s>]/gi) || []).length;
  const faqCount = Array.isArray(draft.faq) ? draft.faq.length : 0;
  const internalReferenceCount = (
    clean(bodyHtml).match(/(?:slide|슬라이드|page|페이지)\s*(?:no\.?\s*)?\d+/gi) || []
  ).length;
  return {
    bodyHtml,
    plainLength,
    h2Count,
    paragraphCount,
    faqCount,
    issues: [
      // 새 기준은 분량·소제목·FAQ 개수를 세지 않습니다. 순서를 다 채우면 끝입니다.
      ...(writing ? [] : [
        ...(plainLength < 2500 ? [`본문이 ${plainLength}자로 짧음`] : []),
        ...(plainLength > 3500 ? [`본문이 ${plainLength}자로 김`] : []),
        ...(h2Count < 5 ? [`H2가 ${h2Count}개뿐임`] : []),
        ...(paragraphCount < 12 ? [`설명 문단이 ${paragraphCount}개뿐임`] : []),
        ...(faqCount < 4 ? [`FAQ가 ${faqCount}개뿐임`] : []),
      ]),
      ...(writing && faqCount > 3 ? [`FAQ가 ${faqCount}개로 많음(3개 이하)`] : []),
      ...editorialPublicationIssues("portfolio", { ...draft, bodyHtml, ...(writing ? { writingVersion: 2 as const } : {}) }),
      ...(internalReferenceCount ? [`내부 슬라이드·페이지 번호가 ${internalReferenceCount}곳 노출됨`] : []),
      ...(!draft.title?.trim() ? ["제목 누락"] : []),
      ...(!draft.summary?.trim() ? ["요약 누락"] : []),
    ],
  };
}

export async function createPortfolioDraft(input: {
  review: PortfolioVisualReview;
  assets: GeneratedPortfolioAsset[];
  /** 장표에서 읽어낸 공개용 제목. 없으면 예전처럼 일반적인 글이 나옵니다. */
  publicTitles?: string[];
  progress?: PortfolioDraftProgress;
  onProgress?: (progress: PortfolioDraftProgress) => Promise<void> | void;
  shouldYield?: () => boolean;
  /** 이 글의 작업 항목. 직원이 적은 사례 메모를 찾을 때 씁니다. */
  workItemId?: string | null;
  /** 비워 두면 글쓰기 기준 스위치를 보고 정합니다. null 이면 예전 방식. */
  writing?: PortfolioWriting | null;
}) {
  yieldPortfolioCheckpointIfNeeded(input.shouldYield);
  // 스위치를 못 읽어도 글은 씁니다. 그때는 예전 방식입니다.
  const writing = input.writing !== undefined
    ? input.writing
    : await portfolioWritingFor(input.review.documentType, input.publicTitles, input.workItemId).catch(() => null);
  const admin = contentAdmin();
  const { data: existing } = await admin.from("content_work_items")
    .select("title")
    .eq("channel", "naver_design")
    .neq("status", "on_hold")
    .order("created_at", { ascending: false })
    .limit(50);
  const blogTitles = await fetchExistingDesignBlogTitles();
  const existingTitles = [...new Set([
    ...(existing || []).map((item) => item.title),
    ...blogTitles,
  ])];

  const bodyAssets = input.assets.filter((asset) => asset.kind === "body_image");
  // 완성 목업을 AI에게 보여 줍니다. 못 읽으면 예전처럼 글로만 씁니다.
  const visionParts = await mockupImageParts(input.assets);
  console.info(`[portfolio-draft] attached ${visionParts.length} mockup image(s) for the writer`);
  let generated: PortfolioDraft | null = input.progress?.generated || null;
  let validation: ReturnType<typeof draftIssues> | null = generated
    ? draftIssues(generated, writing)
    : null;
  const completedAttempts = Math.max(0, Math.min(3, Number(input.progress?.attempt || 0)));
  for (let attempt = completedAttempts; attempt < 3; attempt += 1) {
    yieldPortfolioCheckpointIfNeeded(input.shouldYield);
    generated = await generateGeminiJson<PortfolioDraft>([
      ...visionParts,
      {
        text: writingPrompt({
          review: input.review,
          existingTitles,
          bodyImageCount: bodyAssets.length,
          previousIssues: validation?.issues,
          previousLength: validation?.plainLength,
          publicTitles: input.publicTitles,
          writing,
        }),
      },
    ], {
      maxOutputTokens: attempt ? 20000 : 18000,
      // 이미지를 함께 보내면 답이 느려집니다.
      // 55초로는 다 쓰기 전에 끊겨 "Gemini request timed out" 으로 보류가 났습니다.
      timeoutMs: visionParts.length
        ? PORTFOLIO_DRAFT_VISION_TIMEOUT_MS
        : PORTFOLIO_DRAFT_TEXT_TIMEOUT_MS,
      attempts: 1,
      jsonAttempts: 1,
    });
    validation = draftIssues(generated, writing);
    if (input.onProgress) {
      await input.onProgress({ attempt: attempt + 1, generated, validation });
    }
    if (!validation.issues.length) break;
  }
  if (!generated || !validation) throw new Error("포트폴리오 본문 생성 결과가 비어 있습니다.");

  const bodyHtml = `${interleaveFigures(
    validation.bodyHtml,
    bodyAssets,
    generated.imageCaptions || [],
  )}${writing ? portfolioContactSection(writing, input.workItemId) : ""}`;
  const portfolioIssues = validatePortfolioBodyHtml(bodyHtml, {
    minimumFigures: Math.max(1, bodyAssets.length),
  });
  const issues = [...validation.issues, ...portfolioIssues];
  return {
    draft: {
      ...generated,
      title: generated.title.trim(),
      summary: generated.summary.trim(),
      bodyHtml,
      faq: (generated.faq || []).slice(0, 6).map((faq) => ({
        question: sanitizeInlineHtml(faq.question || ""),
        answer: sanitizeInlineHtml(faq.answer || ""),
      })),
      tags: (generated.tags || []).map(String).slice(0, 12),
      imageCaptions: (generated.imageCaptions || []).map(String).slice(0, bodyAssets.length),
      ...(writing ? { writingVersion: 2 as const, keyword: writing.keyword } : {}),
    },
    validation: {
      plainLength: validation.plainLength,
      h2Count: validation.h2Count,
      faqCount: validation.faqCount,
      figureCount: bodyAssets.length,
      issues,
    },
  };
}
