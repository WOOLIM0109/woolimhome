import { withoutAnsweredKeyword } from "@/lib/planner/interview";
import { createAdminClient } from "@/lib/supabase/admin";
import { generateGeminiText, geminiRetryDecision } from "@/lib/gemini/client";
import { parseGeminiJson } from "@/lib/gemini/json";
import { COLUMN_BODY_PATCH_SCHEMA, COLUMN_DRAFT_SCHEMA } from "./draft-schema";
import { researchOfficialFacts } from "@/lib/research/official";
import { sameHost, sameSourceUrl, trustedSourceUrl } from "@/lib/research/trusted-sources";
import { AI_INPUT_LIMITS, AI_OUTPUT_LIMITS, COLUMN_MIN_BODY_CHARS } from "@/lib/ai-budget";
import { sanitizeGeneratedHtml, sanitizeInlineHtml } from "@/lib/security/html";
import {
  FRIENDLY_EDITORIAL_STYLE_RULES,
  friendlyStyleIssues,
  NEW_EDITORIAL_STYLE_RULES,
  safeInlineStrongHtml,
  splitPublicationIssues,
} from "@/lib/content-ops/editorial-style";
import {
  KNOWLEDGE_PER_COLUMN,
  KNOWLEDGE_POOL_LIMIT,
  selectRotatingKnowledge,
} from "./knowledge-rotation";
import { knowledgeTextForWriting } from "./verification";
import { unsupportedPremisePrompt, withoutUnverifiedMark } from "@/lib/content-ops/screening-claims";
import { diagramIssues, diagramsEnabled, stripDiagrams } from "@/lib/content-ops/diagram";
import { columnFamilies, DESIGN_COLUMN_RULES, type ColumnBrand } from "./brands";
import { CONSULTING_COLUMN_CATEGORIES, DESIGN_COLUMN_CATEGORY, columnCategory } from "./categories";
import { normalizeDraft } from "./normalize";
import { assessNovelty, fingerprintFromGenerated } from "@/lib/content-ops/novelty";
import { insertSentenceBreaks } from "@/lib/content-ops/sentence-breaks-html";
import { knowledgeAreasForChannel, relevantKnowledgeIds } from "@/lib/content-ops/knowledge-routing";
import { loadWritingMode } from "@/lib/content-ops/writing-mode";
import { policyKnowledgePrompt } from "@/lib/content-ops/policy-knowledge";
import { runConsistencyCheck } from "@/lib/content-ops/consistency-run";
import type { ConsistencyRecord } from "@/lib/content-ops/consistency-check";
import { loadColumnKeywords } from "./column-keywords";
import {
  COLUMN_THIN_BODY_CHARS, columnDeepeningGuide, columnExcerpt, columnIntentPlanningRules, columnWritingFrom, columnWritingIssues, columnWritingPrompt, keepsQuotes,
  plansWithKnownKeyword, withoutQuotes, type ColumnKeyword,
} from "./column-writing";
import type { ColumnFaq, ColumnKind, ColumnSource, ColumnStatus } from "./types";
import {
  COLUMN_INTENT_PLAN_SCHEMA,
  COLUMN_TOPIC_PLAN_SCHEMA,
  columnTopicPlanningRules,
  parseColumnTopicPlans,
  pickFreshPlan,
  comparableColumns,
  recentColumnSummary,
  underusedFamilies,
  type ColumnTopicPlan,
} from "./topic-plan";

const MODEL = "gemini-3.5-flash";
/** 문체만 걸렸을 때 다시 써 보는 횟수. 한 번 고치면 다른 곳이 걸리는 일이 잦습니다. */
const STYLE_REPAIR_ATTEMPTS = 2;
/**
 * 주제 기획에 주는 시간.
 *
 * 본문 쓰기(120초)보다 짧게 잡습니다. 이 단계가 오래 끌면 정작 글 쓸 시간이
 * 모자라 통째로 끊깁니다. 못 정하면 예전 방식으로 넘어가므로 짧아도 안전합니다.
 */
const TOPIC_PLAN_TIMEOUT_MS = 60_000;
/** 마감을 받지 않았을 때 한 편에 쓰는 시간. 함수 상한(300초)보다 짧게 잡아 저장할 시간을 남깁니다. */
const COLUMN_RUN_MS = 270_000;
/** 얕은 글을 다시 쓰는 데 드는 시간(120초)과 앞뒤 확인·저장에 쓸 시간. */
const DEEPEN_MIN_MS = 165_000;
/** 사실 재확인에 쓸 시간. 앞뒤 확인(60초)과 저장에 쓸 시간은 남겨 둡니다. */
const REVIEW_MAX_MS = 90_000;
const REVIEW_MIN_MS = 35_000;
const REVIEW_RESERVE_MS = 70_000;
const OFFICIAL_FEEDS = [
  { url: "https://mss.go.kr/rss/smba/board/310.do", publisher: "중소벤처기업부", label: "사업공고" },
  { url: "https://mss.go.kr/rss/smba/board/86.do", publisher: "중소벤처기업부", label: "보도자료" },
  { url: "https://mss.go.kr/rss/smba/board/126.do", publisher: "중소벤처기업부", label: "법령공고" },
];

type Candidate = ColumnSource & { summary: string };
type Generated = {
  title: string;
  slug: string;
  excerpt: string;
  category: string;
  contentKind: ColumnKind;
  audience: string;
  coreMessage: string;
  tags: string[];
  bodyHtml: string;
  faqs: ColumnFaq[];
  usedSourceUrls: string[];
  usedKnowledgeIds?: string[];
  expertQuestions?: string[];
};

function decodeXml(value: string) {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&").replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ").trim();
}

/**
 * 피드 한 번 실패했다고 포기하지 않습니다.
 *
 * 중기부 서버는 연결을 무작위로 끊습니다. 같은 주소를 세 번 눌러 보면 두 번은
 * 되고 한 번은 끊깁니다. 그런데 예전에는 재시도가 없어서, 실패한 피드는 그냥
 * 0건이 되었습니다. 어떤 날은 주제 후보가 피드 3개가 아니라 1개에서만 나왔고,
 * 그만큼 주제가 좁아졌습니다. 직접 눌러 보고 알았습니다.
 */
const FEED_ATTEMPTS = 3;

async function fetchFeedXml(url: string) {
  let lastError: unknown;
  for (let attempt = 0; attempt < FEED_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(12_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.text();
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("피드를 읽지 못했습니다.");
}

/** 어느 피드가 몇 건을 물어왔는지. 죽은 주소가 조용히 넘어가지 않게 남깁니다. */
export type FeedTally = { publisher: string; label: string; count: number; error?: string };

async function rssCandidates(tally?: FeedTally[]): Promise<Candidate[]> {
  const results = await Promise.allSettled(OFFICIAL_FEEDS.map(async (feed) => {
    let xml: string;
    try {
      xml = await fetchFeedXml(feed.url);
    } catch (error) {
      tally?.push({
        publisher: feed.publisher,
        label: feed.label,
        count: 0,
        error: error instanceof Error ? error.message : "읽지 못했습니다.",
      });
      return [];
    }
    {
    const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].slice(0, 8).map((match) => {
      const item = match[1];
      const field = (name: string) => decodeXml(item.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)<\\/${name}>`, "i"))?.[1] || "");
      return {
        title: field("title"),
        url: field("link"),
        publisher: feed.publisher,
        publishedAt: field("pubDate") || null,
        summary: `${feed.label}: ${field("description")}`.slice(0, 1200),
      };
    }).filter((item) => item.title && item.url);
    tally?.push({ publisher: feed.publisher, label: feed.label, count: items.length });
    return items;
    }
  }));
  return results.flatMap((result) => result.status === "fulfilled" ? result.value : []);
}

async function suppliedCandidate(url: string): Promise<Candidate | null> {
  if (!trustedSourceUrl(url)) return null;
  try {
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(12_000) });
    if (!response.ok) return null;
    const raw = await response.text();
    const title = decodeXml(raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || url);
    const text = decodeXml(raw).slice(0, 5000);
    return { title, url, publisher: new URL(url).hostname, summary: text, publishedAt: null };
  } catch {
    return null;
  }
}

function visibleText(html: string) {
  return decodeXml(html);
}

/**
 * 본문 분량과 문체를 볼 때 쓰는 글.
 *
 * 도식 안의 라벨은 본문이 아닙니다. 함께 세면 글을 제대로 쓰지 않고 도식으로
 * 3,500자를 채울 수 있고, 짧은 라벨이 문장으로 잡혀 문체 판정도 흐려집니다.
 */
function proseOf(html: string) {
  return stripDiagrams(html);
}

function proseCharCount(html: string) {
  return visibleText(proseOf(html)).replace(/\s/g, "").length;
}

function safeSlug(value: string) {
  return value.toLowerCase().trim()
    .replace(/[^a-z0-9가-힣]+/g, "-")
    .replace(/^-+|-+$/g, "").slice(0, 90);
}

function faqHtml(faqs: ColumnFaq[]) {
  // 새 기준에서는 FAQ 가 없을 수 있습니다. 제목만 남은 빈 칸을 내보내지 않습니다.
  if (!faqs.length) return "";
  return `<section class="column-faq"><h2>자주 묻는 질문</h2>${faqs
    .map((faq) => `<h3><strong>${escapeHtml(faq.question.replace(/<[^>]+>/g, ""))}</strong></h3><p>${safeInlineStrongHtml(faq.answer)}</p>`)
    .join("")}</section>`;
}

function sourceHtml(sources: ColumnSource[]) {
  return `<section class="column-sources"><h2>참고자료</h2><ul>${sources
    .map((source) => `<li><a href="${escapeHtml(source.url)}">${escapeHtml(source.title)}</a> · ${escapeHtml(source.publisher)}</li>`)
    .join("")}</ul></section>`;
}

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * 무엇을 쓸지 먼저 정합니다.
 *
 * 예전에는 이 단계가 없었습니다. 중기부 RSS 오늘치를 그대로 조사에 넘겼고,
 * 그래서 나오는 글이 늘 "정부가 무엇을 발표했다"였습니다. 마케팅이나 재무는
 * 주제군 목록에 이름만 있고 실제로 글이 나올 통로가 없었습니다.
 *
 * 조사 단계는 이미 Google 검색을 씁니다(lib/research/official.ts). 주제만
 * 제대로 정해 주면 그 주제의 공식 원문을 알아서 찾아옵니다. 그래서 피드를
 * 늘리는 것보다 이 단계를 넣는 것이 먼저였습니다.
 */
async function planColumnTopic({
  recentPosts,
  feedTitles,
  topicHint,
  keywords,
  brand,
}: {
  recentPosts: Parameters<typeof recentColumnSummary>[0];
  feedTitles: string[];
  topicHint?: string | null;
  /** 새 글쓰기 기준이면 옵니다. 이 표에서 검색어를 먼저 고르고 질문과 주제를 정합니다. */
  keywords?: ColumnKeyword[];
  brand: ColumnBrand;
}): Promise<ColumnTopicPlan | null> {
  const intentRules = keywords ? columnIntentPlanningRules(keywords) : undefined;
  // 표에 맞는 말이 없는 주제군은 건너뛰므로, 고를 주제군을 넉넉히 줍니다.
  const families = underusedFamilies(recentPosts, keywords ? 10 : 6, columnFamilies(brand));
  const recent = recentColumnSummary(recentPosts, 30);
  const prompt = columnTopicPlanningRules({
    families, recent, feedTitles, topicHint, intentRules,
    brandRules: brand === "design" ? DESIGN_COLUMN_RULES : "",
  });
  try {
    const { text } = await generateGeminiText({
      parts: [{ text: prompt }],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: intentRules ? COLUMN_INTENT_PLAN_SCHEMA : COLUMN_TOPIC_PLAN_SCHEMA,
        // 정할 것이 늘어난 만큼 자리를 더 줍니다. 모자라면 JSON 이 잘려 주제를 통째로 잃습니다.
        maxOutputTokens: AI_OUTPUT_LIMITS.topicPlan * (intentRules ? 2 : 1),
      },
      timeoutMs: TOPIC_PLAN_TIMEOUT_MS,
    });
    const plans = parseColumnTopicPlans(text || "");
    // 주제를 지정받았으면 겹침을 이유로 후보를 건너뛰지 않습니다.
    // 대표가 알고 정한 주제를 기계가 밀어내면 안 됩니다.
    if (topicHint) return plans[0] || null;
    return pickFreshPlan(keywords ? plansWithKnownKeyword(plans, keywords) : plans, recent.map((item) => item.title));
  } catch (error) {
    console.error("[칼럼 주제] 정하지 못함", error instanceof Error ? error.message : error);
    /*
     * 주제를 못 정했다고 글을 통째로 포기하지 않습니다.
     * 예전과 똑같이 피드에서 고르게 두면, 나빠지지는 않습니다.
     */
    return null;
  }
}

export async function generateColumn(input: {
  /** 어느 사업부 칼럼인지. 없으면 컨설팅입니다. */
  brand?: ColumnBrand;
  topicHint?: string;
  /**
   * 어떤 형식으로 쓸지. 무엇을 쓸지가 아닙니다.
   *
   * 자동 회차는 "정보형", "노하우형" 같은 형식을 정해 놓고 돌립니다. 예전에는
   * 그 말을 topicHint 자리에 넣었는데, 그러면 사람이 주제를 정한 것으로 보여
   * 주제 기획을 건너뜁니다. 정작 기획이 가장 필요한 회차가 빠졌습니다.
   */
  formatHint?: string;
  sourceUrls?: string[];
  createdBy: string;
  /** 어느 회차로 만든 글인지 기록에 남깁니다. 밀린 회차를 세는 데 씁니다. */
  scheduleKey?: string;
  /** 이 시각까지만 씁니다(Date.now() 기준). 모자라면 앞뒤 확인을 건너뛰고 그렇게 적어 둡니다. */
  deadlineAt?: number;
}) {
  const brand = input.brand ?? "consulting";
  const deadlineAt = input.deadlineAt || Date.now() + COLUMN_RUN_MS;
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY가 설정되지 않았습니다.");

  const admin = createAdminClient();
  const feedTally: FeedTally[] = [];
  const [{ data: approvedKnowledge }, feedSources, supplied, { data: recentPosts }, { mode }] = await Promise.all([
    // 승인 자료를 넉넉히 읽고, 어떤 열두 개를 쓸지는 아래에서 돌아가며 고릅니다.
    admin.from("column_expert_knowledge").select("*").eq("approved", true)
      .order("created_at", { ascending: false }).limit(KNOWLEDGE_POOL_LIMIT),
    // 중기부 공고는 디자인 칼럼의 근거가 되지 않습니다. 디자인은 주제에 맞춰 검색한 자료만 씁니다.
    brand === "design" ? [] : rssCandidates(feedTally),
    Promise.all((input.sourceUrls || []).slice(0, 8).map(suppliedCandidate)),
    // 최근에 무엇을 썼는지 알아야 같은 주제를 또 쓰지 않습니다.
    admin.from("column_posts")
      .select("title, category, tags, created_at, generation_metadata")
      .order("created_at", { ascending: false }).limit(40),
    // 블로그와 같은 스위치를 봅니다. 「예전 기준으로 되돌리기」를 누르면 칼럼도 함께 돌아갑니다.
    loadWritingMode(),
  ]);
  const designAreas: string[] = knowledgeAreasForChannel("naver_design");
  const knowledge = brand === "design"
    ? (approvedKnowledge || []).filter((item) => designAreas.includes(item.expertise_area))
    : approvedKnowledge || [];
  const readableKnowledge = (items: typeof knowledge) => items.map((item) => ({
    ...item,
    topic: withoutAnsweredKeyword(item.topic),
    raw_text: knowledgeTextForWriting(item.raw_text).slice(0, AI_INPUT_LIMITS.knowledgeRawText),
    perspective: knowledgeTextForWriting(item.perspective),
    case_evidence: knowledgeTextForWriting(item.case_evidence),
    differentiator: knowledgeTextForWriting(item.differentiator),
  }));
  const baseCandidates = [...supplied.filter((item): item is Candidate => Boolean(item)), ...feedSources].slice(0, 24);
  if (brand === "consulting" && baseCandidates.length < 2) throw new Error("검증 가능한 공식 출처를 충분히 수집하지 못했습니다.");

  /*
   * 주제를 적어 주셨어도 기획 단계는 돌립니다.
   *
   * 예전에는 적으면 통째로 건너뛰었습니다. 그래서 적어 주신 말이 그대로
   * 글쓰기로 넘어갔고, 누가 읽는 글인지·어떤 관점인지가 정리되지 않았습니다.
   * 이제는 주제군 로테이션과 중복 회피만 끄고, 적어 주신 주제를 기획서 모양으로
   * 다듬습니다. 주제 자체는 바뀌지 않습니다.
   */
  const topicPlan = await planColumnTopic({
    recentPosts: recentPosts || [],
    feedTitles: baseCandidates.map((source) => source.title),
    topicHint: input.topicHint || null,
    brand,
    // 검색어 표를 못 읽어도 글은 씁니다. 그때는 AI 가 검색어를 직접 고릅니다.
    keywords: mode === "new"
      ? await loadColumnKeywords(recentPosts || [], brand).catch(() => [])
      : undefined,
  });
  const writing = mode === "new" ? columnWritingFrom(topicPlan, brand) : null;
  /*
   * 새 기준은 이 글의 질문에 맞는 원천자료만 넘깁니다.
   * 돌려쓰기로 고른 열두 개를 다 넘겼더니, 상관없는 대표 말씀을 인용하고 반대로 풀이했습니다.
   */
  const relevantIds = writing && topicPlan ? relevantKnowledgeIds({
    ...topicPlan,
    keyEntities: [writing.keyword || "", ...(writing.intent?.mustAnswer || [])].filter(Boolean),
  }, knowledge, 5) : null;
  const writingKnowledge = readableKnowledge(relevantIds
    ? knowledge.filter((item) => relevantIds.includes(item.id))
    : selectRotatingKnowledge(knowledge, KNOWLEDGE_PER_COLUMN));
  const plannedTopic = topicPlan
    ? `${topicPlan.primaryTopic} — ${topicPlan.angle} (독자: ${topicPlan.audience})`
      + (writing?.intent ? ` / 답할 질문: ${writing.intent.question} / 꼭 답할 것: ${writing.intent.mustAnswer.join(", ")}` : "")
    : null;

  // 소식지 자료. 이 검색어를 직접 다룬 것만 옵니다. 못 읽어도 글은 씁니다.
  // 조사보다 먼저 읽어, 인터넷에 남은 지난해 조건이 올해 조건을 밀어내지 못하게 합니다.
  const policy = writing ? await policyKnowledgePrompt(writing).catch(() => "") : "";

  const research = await researchOfficialFacts({
    trustedFacts: policy,
    topic: input.topicHint || plannedTopic || (brand === "design" ? "회사소개서·제안서 기획과 디자인" : "울림컴퍼니 기업 컨설팅 칼럼"),
    sourceContext: JSON.stringify({
      topicHint: input.topicHint || null,
      woolimKnowledge: writingKnowledge,
      officialSources: baseCandidates.map((source) => ({
        title: source.title,
        url: source.url,
        publisher: source.publisher,
        summary: source.summary.slice(0, 2500),
      })),
    }),
  });
  // 새 기준은 문서 공유 사이트나 개인 글을 참고자료로 달지 않습니다. 첫 시험 때 scribd 가 달렸습니다.
  const researchSources = writing ? research.sources.filter((source) => trustedSourceUrl(source.url)) : research.sources;
  const researchCandidates: Candidate[] = researchSources.map((source) => ({
    title: source.title,
    url: source.url,
    publisher: (() => {
      try { return new URL(source.url).hostname; } catch { return "공식 원문"; }
    })(),
    publishedAt: null,
    summary: `Google Search 개별 조사에서 확인된 공식 원문: ${source.title}`,
  }));
  const candidates = [...new Map([...baseCandidates, ...researchCandidates]
    .map((source) => [source.url, source])).values()].slice(0, 30);

  const run = await admin.from("column_generation_runs").insert({
    status: "started",
    model: MODEL,
    request_payload: {
      topicHint: input.topicHint,
      sourceUrls: input.sourceUrls,
      ...(input.scheduleKey ? { scheduleKey: input.scheduleKey } : {}),
    },
    created_by: input.createdBy,
  }).select("id").single();
  if (run.error) throw new Error(run.error.message);

  /**
   * 도식을 그리게 할지.
   *
   * 기본은 꺼짐입니다. 켜기 전까지 칼럼은 지금과 똑같이 나옵니다. 화·목에
   * 자동으로 나가는 회차가 걸려 있어, 확인이 끝난 뒤에 환경변수 하나로
   * 켜고 문제가 있으면 배포를 기다리지 않고 바로 되돌릴 수 있어야 합니다.
   */
  // 지난 칼럼을 중복 판정에 쓸 모양으로 미리 바꿔 둡니다.
  const recentFingerprints = comparableColumns(recentPosts || [], 30);

  const drawDiagrams = diagramsEnabled();
  /*
   * 도식을 그리게 하는 말.
   *
   * 예전에는 "~한 곳에만", "바꾸지 않는다", "넣을 곳이 없으면 넣지 않는다"로
   * 두 줄 안에 말리는 말을 세 번 넣었습니다. "최대 1개"도 목표가 아니라 상한으로
   * 읽힙니다. 그러니 안 그리는 쪽이 늘 안전한 선택이 되어, 켜 두어도 도식이
   * 한 번도 나오지 않았습니다.
   *
   * 그래서 기본을 뒤집습니다. 그리는 것이 기본이고, 정말 그릴 것이 없을 때만
   * 건너뜁니다. 아무 데나 그리지 않게 "어디에 그리는지"는 그대로 좁혀 둡니다.
   */
  const diagramRules = drawDiagrams ? `
- 도식(SVG)을 한 편에 1개 넣는다. 아래 중 하나라도 글에 있으면 그 자리에 반드시 넣는다.
  · 순서가 있는 단계(신청 → 심사 → 통보)
  · 갈림길이나 조건(이 경우엔 A, 저 경우엔 B)
  · 크기·비중의 비교(8,000명 대 2,000명)
  · 시간의 흐름이나 기한
  대부분의 칼럼에는 이 중 하나가 있다. 넘어가기 전에 먼저 찾아본다.
  줄글이나 표로 충분히 드러나는 내용을 굳이 도식으로 바꾸지는 않는다.
- 도식에 쓸 수 있는 태그는 이것뿐이다:
  svg g defs marker path rect circle ellipse line polyline polygon text tspan title desc linearGradient stop
  이 목록 밖의 태그(foreignObject, use, image, script, style, animate 등)를 쓰면 저장할 때 도식이 통째로 사라진다.
- svg 에는 viewBox 를 반드시 넣고 width 와 height 는 넣지 않는다. 좁은 화면에서 잘리지 않게 하기 위해서다.
- svg 안에 <title>과 <desc>를 반드시 넣는다. 사진의 대체 글에 해당하며 검색 노출과 화면 낭독에 쓰인다.
  svg 태그에 role="img" 와 aria-label 도 함께 넣는다.
- 글자는 <text> 로 넣는다. 그림 파일이 아니라 글자이므로 한글이 깨지지 않는다.
- 색은 style 속성이 아니라 fill 과 stroke 로 지정한다. style 은 저장할 때 사라진다.
  색은 #ef762f(강조), #241a15(진한 글자), #7a716b(보조 글자), #fff3ea(연한 배경), #e6ded8(선)만 쓴다.
- id 는 글 안에서 겹치지 않게 짓는다. 화살촉 정의를 여러 도식이 함께 쓰면 엉킨다.
- 도식 하나는 3,000자를 넘기지 않는다. 도형은 열 개 안쪽으로 하고, 설명은 도식이 아니라 본문에 쓴다.
  도식이 크면 글을 다 쓰기 전에 응답이 끊겨 글 전체가 사라진다.` : "";

  const prompt = `
당신은 울림컴퍼니의 수석 콘텐츠 기획자다. 한국 기업 고객이 문제를 해결하고 성장하도록 돕는 전문적이면서 친근한 칼럼을 작성한다.

[브랜드 업역]
종합 경영컨설팅, 정부지원사업, 정책자금, 사업계획서, IR, 법인설립, 입찰·PPT 기획 및 디자인.
대표는 기획 전문가다. 기획은 전략·서비스·콘텐츠·문서·시각화 기획을 아우르는 독립 핵심 분야다.

[콘텐츠 매뉴얼]
${writing ? NEW_EDITORIAL_STYLE_RULES : FRIENDLY_EDITORIAL_STYLE_RULES}
- 유형은 informational(공식 정보 중심), hybrid(공식 정보+울림 관점), authority(인터뷰·사례 중심) 중 하나다.
- 한 명의 독자, 실제 검색어, 핵심 메시지 한 문장을 먼저 정한다.
${writing ? "" : `- 내부 흐름은 공감 도입 → 흔한 실수 → 울림의 관점 → 사례·증거 → 실행 방법 → 부담 없는 CTA다.
- 위 내부 칸 이름과 번호를 소제목으로 노출하지 말고 자연스러운 H2/H3로 바꾼다.
`}- 쉬운 말로 쓰되 전문적 알맹이는 유지한다.
- 사실·금액·기한은 아래 출처에서만 사용한다. 선정, 대출, 지원 결과를 보장하지 않는다.
- 출처에는 정부·공공기관 자료와 언론 기사가 함께 들어 있다. 둘 다 근거로 쓸 수 있다.
  다만 금액·마감일·자격 요건은 같은 내용을 담은 공고 원문이 있으면 원문 쪽을 먼저 쓴다.
  기사가 원문의 숫자를 잘못 옮기는 일이 있기 때문이다.
- 제도명, 금액, 기간, 대상, 자격, 지원 조건, 통계, 법령, 기술 기준은 각각 별도의 주장으로 보고 아래 개별 조사 결과와 대조한다.
- [공식 확인 완료] 사실만 사용하고, [공식자료 미확인 · 본문 제외] 항목은 '확인 필요'라고 독자나 대표에게 넘기지 말고 본문에서 제외한다.
- [외부 조사 불가 · 대표 확인 필요] 항목은 공개 동의가 확인된 승인 원천자료가 아니면 본문에 쓰지 않는다.
${writing ? "" : "- FAQ는 정확히 3~4개, 질문은 실제 기업 고객의 말로 쓴다.\n"}- 불필요한 비유와 수식어를 빼고 결론부터 쓴다. 한 문장에는 한 가지 판단이나 행동만 담고, 100자를 넘기기 전에 나눈다.
- FAQ 답변은 결론부터 1~2문장으로 쓰고 공백 제외 180자를 넘기지 않는다.
${writing ? "" : "- 목표는 한글 가시문자 3,500자 이상이다. 불필요한 반복으로 늘리지 않는다.\n"}- HTML은 h2,h3,p,ul,ol,li,strong,blockquote,a 와 표(table,thead,tbody,tr,th,td) 태그만 사용한다.${drawDiagrams ? " 도식 태그는 아래 도식 규칙에 적힌 것만 예외로 허용한다." : ""}
- 표는 글로 풀면 오히려 읽기 힘든 곳에만 쓴다. 두 제도를 항목별로 견주거나,
  연도·금액·대상 같은 값이 여럿 나란히 놓일 때가 그런 자리다.
  줄글로 충분한 내용을 표로 바꾸지 않는다. 한 편에 많아야 두 개까지 쓴다.
- 표를 쓸 때는 첫 줄을 th 로 된 머리글 행으로 만들고, 칸 안은 짧게 끊어 쓴다.
  긴 설명이 필요하면 표 대신 문단으로 쓴다.${diagramRules}
- FAQ와 참고자료 섹션은 bodyHtml에 넣지 않는다(시스템이 붙인다).
- 노하우 자료에 없는 경험·성과·사례는 절대 창작하지 않는다.
- hybrid와 authority도 노하우 원문을 요약하는 글이 아니다. ${writing ? "질문에 맞는 공식 출처로 사실을 보강하고," : "최소 2개의 공식 외부 출처로 사실과 검색 수요를 보강하고,"}
  원천자료는 울림만의 판단 기준·해석·실무 사례를 만드는 차별화 근거로 사용한다.
- hybrid와 authority는 '대표 목소리 보존 + 전문성 증폭' 방식으로 작성한다.
  대표가 실제로 말한 주장·판단 순서·사례·특징적인 어휘가 글의 중심이어야 하며, 이를 흔한 컨설팅 문구나 과장된 전문가 문체로 치환하지 않는다.
${writing ? "" : `- 글의 핵심 주장 중 60% 이상은 usedKnowledgeIds의 원천자료에서 의미를 직접 추적할 수 있어야 한다.
`}  공식 자료와 연구는 대표의 말을 대신하지 않고 사실 확인·배경 설명·검색 수요를 보강하는 중립적인 근거로만 사용한다.
- ${writing ? "질문에 꼭 맞는 대표의 말이 있을 때만 1~2개를" : "원천자료에 있는 대표의 특징적인 문장이나 표현을 1~3개 골라"} blockquote로 인용한다. 문법상 필요한 최소한의 정리만 하고 의미와 어휘를 바꾸지 않는다.
- 대표가 말하지 않은 경험·성과·의견을 대표의 말처럼 쓰지 않는다. 공식 출처의 내용과 대표의 관점을 한 문장 안에서 섞어 새로운 주장을 만들지 않는다.
- 전문성은 어려운 용어가 아니라 '무엇을 먼저 보는지 → 무엇을 버리는지 → 왜 그렇게 판단하는지 → 실제로 어떻게 적용하는지'가 드러나게 한다.
- 가능하면 각 핵심 구간에 대표의 판단 → 그 이유 → 실제 사례 → 공식 근거 → 독자가 적용할 기준이 이어지게 한다.
- 제목과 H2/H3는 실제 고객이 검색할 쉬운 말로 쓰고, 객관적 근거 → 울림의 해석 → 실행 방법이 이어지게 한다.
${writing ? columnWritingPrompt(writing) : ""}
${writing?.intent ? unsupportedPremisePrompt(
    [writing.intent.question, ...writing.intent.mustAnswer, writing.intent.gap, topicPlan?.workingTitle || ""],
    `${policy}\n${research.dossier}`,
  ) : ""}
${policy}
${brand === "design" ? DESIGN_COLUMN_RULES : ""}

[주제]
${(topicPlan ? `주제군: ${topicPlan.topicFamily}
다룰 것: ${topicPlan.primaryTopic}
관점: ${topicPlan.angle}
읽는 사람: ${topicPlan.audience}
가제: ${topicPlan.workingTitle}
위 주제로 쓴다. 공식 자료에 다른 소식이 있어도 주제를 바꾸지 않는다.${input.topicHint ? `\n\n대표가 직접 정한 주제다: ${input.topicHint}` : ""}` : input.topicHint || (brand === "design" ? "회사소개서나 제안서를 준비하는 사람이 가장 많이 묻는 것" : "공식 자료 중 기업 고객에게 시의성 있고 울림의 서비스와 자연스럽게 연결되는 주제를 선택"))}
${input.formatHint ? `\n[이번 회차 형식]\n${input.formatHint}` : ""}

[승인된 울림 원천자료]
${writingKnowledge.length ? JSON.stringify(writingKnowledge) : "없음. 이 경우 informational 유형만 선택한다."}

[개별 공식 조사 결과]
${research.dossier}

[사용 가능한 공식 출처]
${JSON.stringify(candidates)}

JSON만 반환:
{
 "title":"","slug":"","excerpt":"","category":"${CONSULTING_COLUMN_CATEGORIES.join("|")} 중 하나",
 "contentKind":"informational|hybrid|authority",
 "audience":"","coreMessage":"","tags":[""],
 "bodyHtml":"<h2>...</h2>...",
 "faqs":[{"question":"","answer":""}],
 "usedSourceUrls":["위 출처 URL만"],
 "usedKnowledgeIds":["실제로 활용한 승인 원천자료 id만"],
 "expertQuestions":["hybrid/authority인데 원천자료가 부족할 때 대표에게 물을 질문 2~3개"]
}`;

  /**
   * 이번 글에 줄 출력 한도.
   *
   * 도식이 켜져 있으면 본문에 도식 코드가 얹혀 그만큼 길어집니다. 늘어난 만큼
   * 자리를 주지 않으면 다 쓰기 전에 끊깁니다. 출력 한도는 쓴 만큼만 요금이
   * 붙으므로, 넉넉히 잡는다고 요금이 오르지 않습니다. 오히려 넘쳐서 통째로
   * 버리는 쪽이 낭비입니다.
   *
   * 다시 부를 때는 배수로 올립니다. 같은 한도로 다시 부르면 같은 자리에서
   * 또 끊기고, 요금만 두 번 나갑니다.
   */
  const outputLimit = (attempt = 0) => {
    const base = drawDiagrams
      ? Math.round(AI_OUTPUT_LIMITS.columnBody * 1.5)
      : AI_OUTPUT_LIMITS.columnBody;
    return base * (attempt + 1);
  };

  /**
   * 다 쓰기 전에 끊긴 것을 사람이 읽을 수 있는 말로 바꿉니다.
   *
   * 예전에는 이 확인이 없어서, 반쪽짜리 응답을 그대로 읽으려다 난
   * `Unterminated string in JSON at position 5013` 같은 말이 화면에 그대로
   * 떴습니다. 무엇이 문제인지도, 무엇을 해야 하는지도 알 수 없었습니다.
   */
  const TRUNCATED = "COLUMN_OUTPUT_TRUNCATED";

  /**
   * 마지막으로 받은 원문. 읽기에 실패했을 때 앞부분을 기록에 남깁니다.
   *
   * 08-25 회차가 "position 3640" 이라는 말만 남기고 사라졌습니다. 그 숫자로는
   * 무엇이 깨졌는지 알 수 없어 코드를 처음부터 읽어야 했습니다. 다음에 또
   * 나면 기록만 보고 알 수 있어야 합니다.
   */
  let lastRawResponse = "";
  const assertComplete = (finishReason: string | null | undefined) => {
    if (finishReason === "MAX_TOKENS") throw new Error(TRUNCATED);
  };

  const requestGemini = async (promptText: string, attempt = 0) => {
    const { text, finishReason } = await generateGeminiText({
      model: MODEL,
      parts: [{ text: promptText }],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: COLUMN_DRAFT_SCHEMA,
        maxOutputTokens: outputLimit(attempt),
      },
      timeoutMs: 120_000,
    });
    assertComplete(finishReason);
    lastRawResponse = text || "";
    return parseGeminiJson<Generated>(text);
  };

  /** 글 전체가 아니라 바뀔 조각만 돌려받습니다. 응답이 잘릴 위험을 줄입니다. */
  const requestGeminiPart = async (promptText: string) => {
    const { text, finishReason } = await generateGeminiText({
      model: MODEL,
      parts: [{ text: promptText }],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: COLUMN_BODY_PATCH_SCHEMA,
        maxOutputTokens: outputLimit(),
      },
      timeoutMs: 120_000,
    });
    assertComplete(finishReason);
    lastRawResponse = text || "";
    return parseGeminiJson<Pick<Generated, "bodyHtml" | "faqs">>(text);
  };

  /**
   * 완성된 글은 try 바깥에 둡니다.
   *
   * 저장하다 실패하면 다 써 놓은 글이 통째로 사라지고 오류 문구만 남았습니다.
   * 요금은 이미 나간 뒤입니다. 아래 실패 기록에 이 글을 같이 넣어 두면
   * 무슨 일이 나도 원고는 꺼내 쓸 수 있습니다.
   */
  let generated: Generated | null = null;

  try {
    /**
     * 응답을 읽지 못하면 한 번만 다시 부릅니다.
     *
     * 모델이 JSON 뒤에 설명을 덧붙이거나 응답이 잘리는 일이 있습니다.
     * 그럴 때 그대로 실패시키면 조사에 쓴 호출까지 함께 버려집니다.
     * 실제로 칼럼 한 편이 이 자리에서 사라졌습니다.
     */
    try {
      generated = await requestGemini(prompt);
    } catch (error) {
      /**
       * 두 가지 실패를 다르게 다룹니다.
       *
       * 다 쓰기 전에 끊긴 것이면 한도를 올려 다시 부릅니다. 같은 한도로 다시
       * 부르면 같은 자리에서 또 끊기고 요금만 두 번 나갑니다.
       *
       * 그 밖의 읽기 실패(설명을 덧붙였다거나 하는)는 예전처럼 형식을 다시
       * 일러 주고 부릅니다.
       */
      const truncated = error instanceof Error && error.message === TRUNCATED;
      /*
       * 두 번째도 실패하면 사람이 읽을 수 있는 말로 바꿔 던집니다.
       *
       * 예전에는 여기에 catch 가 없어서, 모델이 돌려준 오류 문구가 그대로
       * 화면까지 올라왔습니다. "Expected ',' or '}' after property value in
       * JSON at position 3640" 을 보고 대표님이 하실 수 있는 일은 없습니다.
       */
      try {
        generated = truncated
          ? await requestGemini(prompt, 1)
          : await requestGemini(`${prompt}

반드시 JSON 객체 하나만 반환하세요. 앞뒤에 설명 문장이나 코드 울타리를 붙이지 마세요.`);
      } catch (retryError) {
        const detail = retryError instanceof Error ? retryError.message : String(retryError);
        throw new Error(truncated
          ? "AI 응답이 두 번 다 끝까지 오지 않았습니다. 잠시 뒤 다시 시도해 주세요."
            + ` (원문: ${detail})`
          : "AI 응답을 두 번 읽지 못했습니다. 잠시 뒤 다시 시도해 주세요."
            + ` (원문: ${detail})`);
      }
    }
    /**
     * 정리기를 거치기 전과 뒤를 견주어 도식이 잘렸는지 봅니다.
     *
     * 정리한 결과만 보면 애초에 도식이 없었던 것인지, 있었는데 잘린 것인지
     * 구분할 수 없습니다. 잘린 채 저장하면 홈페이지에 반쪽짜리 그림이 나가고
     * 아무도 알아채지 못합니다.
     */
    let deepened = false;
    let diagramFindings: string[] = [];
    const cleanBody = (draft: Generated) => {
      /*
       * 모든 초안이 이 자리를 지나갑니다.
       *
       * 스키마를 주어도 항목 하나가 빠져 오는 일이 있습니다. 예전에는 그때
       * draft.usedSourceUrls.map 이 바로 터져서, 다 써 둔 3,500자와 거기까지 쓴
       * 요금이 함께 사라지고 화면에는 프로그래머 오류만 남았습니다.
       * 빠진 것은 빈 값으로 두고, 판정은 아래 검사에 맡깁니다.
       */
      Object.assign(draft, normalizeDraft(draft));
      draft.title = withoutUnverifiedMark(draft.title);
      draft.excerpt = withoutUnverifiedMark(draft.excerpt || "");
      draft.faqs = draft.faqs.map((item) => ({ question: withoutUnverifiedMark(item.question), answer: withoutUnverifiedMark(item.answer) }));
      const raw = withoutUnverifiedMark(draft.bodyHtml);
      draft.bodyHtml = sanitizeGeneratedHtml(raw);
      if (writing) {
        if (draft.contentKind === "informational") draft.bodyHtml = withoutQuotes(draft.bodyHtml);
        draft.excerpt = columnExcerpt(draft.excerpt, draft.bodyHtml);
      }
      diagramFindings = drawDiagrams ? diagramIssues(raw, draft.bodyHtml) : [];
      draft.faqs = draft.faqs.map((faq) => ({
        question: sanitizeInlineHtml(faq.question || ""),
        answer: sanitizeInlineHtml(faq.answer || ""),
      }));
    };

    cleanBody(generated);
    let initialCharCount = proseCharCount(generated.bodyHtml);
    // 여기서 걸리면 글 전체를 한 번 더 생성하므로 비용이 두 배가 됩니다.
    // 새 기준은 분량 목표가 없어 늘려 쓰지 않습니다.
    if (!writing && initialCharCount < COLUMN_MIN_BODY_CHARS) {
      generated = await requestGemini(`
다음 JSON은 최소 분량에 미달한 한국어 비즈니스 칼럼 초안입니다.
군더더기, 반복, 출처에 없는 사실을 추가하지 말고 한국어 가시 문자 3,500~4,000자로 다시 작성하세요.
JSON 구조, contentKind, usedSourceUrls, FAQ 3~4개는 유지하세요.
실무 설명, 판단 기준, 예시, 실행 단계를 자연스러운 H2/H3 구조로 보강하세요.
hybrid 또는 authority라면 원천자료의 대표 표현과 판단 맥락을 유지하고, 일반적인 전문가 문체로 다시 쓰지 마세요.
대표가 실제로 말한 특징적인 표현을 blockquote로 1~3개 보존하고, 공식 자료는 별도의 근거로만 보강하세요.
JSON만 반환하세요.

${JSON.stringify(generated)}
`);
      cleanBody(generated);
      initialCharCount = proseCharCount(generated.bodyHtml);
    }

    /*
     * 새 기준은 얕은 글만 한 번 더 채웁니다.
     * 실패하거나 시간이 모자라면 처음 글을 그대로 씁니다. 다 쓴 글을 잃지 않는 것이 먼저입니다.
     */
    if (writing && initialCharCount < COLUMN_THIN_BODY_CHARS && deadlineAt - Date.now() > DEEPEN_MIN_MS) {
      const first: Generated = generated;
      try {
        const deeper = await requestGemini(`${prompt}

[다시 쓰기]
아래 초안은 꼭 답할 것을 한두 문장으로 지나가 얕습니다.
같은 질문과 순서로 처음부터 다시 쓰되, 아래 것을 하나씩 따로 풀어 쓰세요.
${columnDeepeningGuide(writing)}
같은 말을 되풀이하거나 자료에 없는 숫자·사실을 만들어 늘리지 마세요. 완성된 JSON 하나만 반환하세요.

[초안]
${JSON.stringify(first)}`);
        cleanBody(deeper);
        if (proseCharCount(deeper.bodyHtml) > initialCharCount) {
          generated = deeper;
          deepened = true;
        }
        else cleanBody(first);
      } catch {
        generated = first;
        cleanBody(first);
      }
    }

    const inspect = (draft: Generated) => {
      /*
       * 주소가 글자 하나까지 같아야만 인정하던 것을 고쳤습니다.
       * 끝의 슬래시나 추적용 꼬리표 때문에 멀쩡한 출처가 없는 것으로 세어졌고,
       * 그래서 "출처 2개 미만" 으로 보류되는 일이 있었습니다.
       *
       * 그다음이 더 큰 구멍이었습니다. 조사가 찾아온 깊은 페이지
       * (law.go.kr/LSW/admRulLsInfoP.do?...)는 후보 목록의 대문 주소와
       * 짝이 안 맞아 통째로 없는 것이 됐습니다. 남는 건 대문 주소뿐이라
       * 독자가 근거를 확인할 수 없었습니다.
       *
       * 이제 세 단계로 봅니다. 같은 문서면 후보 그대로, 같은 기관의 다른
       * 페이지면 기관 이름을 빌려 그 주소로, 목록에 없어도 믿을 수 있는
       * 곳이면 주소에서 만들어 씁니다. 개인 블로그는 마지막에서 걸립니다.
       */
      const sourceFromUrl = (value: string): Candidate | null => {
        // AI 가 주소 뒤에 줄바꿈 수천 개와 엉뚱한 글자를 붙여 보낸 일이 있습니다(2026-12-27).
        const url = value.trim().split(/\s/)[0];
        const exact = candidates.find((source) => sameSourceUrl(source.url, url));
        if (exact) return exact;
        const sameOrganisation = candidates.find((source) => sameHost(source.url, url));
        if (sameOrganisation) return { ...sameOrganisation, url };
        if (!trustedSourceUrl(url)) return null;
        let host = "";
        try {
          host = new URL(url).hostname.replace(/^www\./, "");
        } catch {
          return null;
        }
        return { title: host, url, publisher: host, summary: "", publishedAt: null };
      };
      const sources = draft.usedSourceUrls
        .map(sourceFromUrl)
        .filter((source): source is Candidate => Boolean(source));
      const approvedKnowledgeIds = new Set(writingKnowledge.map((item) => item.id));
      const knowledgeIds = [...new Set(draft.usedKnowledgeIds || [])]
        .filter((id) => approvedKnowledgeIds.has(id));
      const found: string[] = [];
      /*
       * 알려는 주되 발행은 막지 않는 것.
       *
       * 아래에서 styleIssues 에 함께 넣습니다. blocked 판정이 "문체가 아닌
       * 지적이 하나라도 있으면 막는다" 이므로, 여기 들어가면 경고로만 남습니다.
       */
      const styleOnlyFindings: string[] = [];
      const chars = proseCharCount(draft.bodyHtml);
      const headings = (draft.bodyHtml.match(/<h2[\s>]/gi) || []).length;
      const quotes = (draft.bodyHtml.match(/<blockquote[\s>]/gi) || []).length;
      const relaxed = writing
        ? columnWritingIssues({ chars, proseHtml: proseOf(draft.bodyHtml), bodyHtml: draft.bodyHtml, faqs: draft.faqs, keyword: writing.keyword })
        : null;
      if (relaxed) {
        found.push(...relaxed.structureIssues);
      } else {
        if (chars < COLUMN_MIN_BODY_CHARS) found.push(`본문이 짧습니다(${chars}자).`);
        if (headings < 3) found.push("H2가 3개 미만입니다.");
        if (draft.faqs.length < 3 || draft.faqs.length > 4) found.push("FAQ는 3~4개여야 합니다.");
      }
      const styleIssues = relaxed ? relaxed.styleIssues : friendlyStyleIssues(proseOf(draft.bodyHtml), draft.faqs);
      found.push(...styleIssues);
      if (sources.length < 2) {
        /*
         * 어떤 주소가 인정되지 않았는지 함께 알려 줍니다.
         *
         * "출처가 2개 미만입니다"만 보면 대표님이 할 수 있는 일이 없습니다.
         * AI 가 아예 주소를 안 달았는지, 달았는데 승인 목록 밖이라 빠졌는지에
         * 따라 해야 할 일이 다릅니다. 앞은 다시 돌리는 것이고, 뒤는 그 도메인을
         * 목록에 넣거나 직접 링크를 붙이는 것입니다.
         */
        const rejected = draft.usedSourceUrls
          .filter((url) => !sourceFromUrl(url))
          .slice(0, 4);
        /*
         * 출처가 적다고 발행을 막지는 않습니다. 다만 몇 개인지, 어떤 주소가
         * 인정되지 않았는지는 알려 줍니다. 대표님이 보고 판단하실 일입니다.
         */
        styleOnlyFindings.push(rejected.length
          ? `공식 출처가 ${sources.length}개입니다. 인정되지 않은 주소: ${rejected.join(", ")}`
          : "공식 출처가 없습니다. AI 가 참고 주소를 달지 않았습니다.");
      }
      found.push(...diagramFindings);
      /*
       * 지난 글과 얼마나 닮았는지 점수로 봅니다.
       *
       * 예전에는 제목 단어가 60% 겹치는지만 봤습니다. 그래서 주제군이 다르면
       * 내용이 거의 같아도 통과했습니다. 블로그가 쓰던 판정을 그대로 씁니다.
       *
       * 다만 출처 구성은 세지 않습니다(ignoreSources). 칼럼은 같은 공고를
       * 근거로 다른 관점의 글을 여러 편 씁니다. 그건 중복이 아닙니다.
       *
       * 주제를 직접 적어 주셨을 때는 아예 보지 않습니다. 알고 정하신 것입니다.
       */
      if (!input.topicHint && recentFingerprints.length) {
        const novelty = assessNovelty({
          candidate: fingerprintFromGenerated({
            generated: {
              title: draft.title,
              summary: draft.excerpt,
              bodyHtml: draft.bodyHtml,
              tags: draft.tags,
              sourceUrls: draft.usedSourceUrls,
              // 중복 판정에는 쓰이지 않지만 형식을 맞춰 줍니다.
              faq: [],
              usedKnowledgeIds: [],
            },
            plan: topicPlan
              ? {
                topicFamily: topicPlan.topicFamily,
                primaryTopic: topicPlan.primaryTopic,
                angle: topicPlan.angle,
                audience: topicPlan.audience,
                keyEntities: [],
                workingTitle: topicPlan.workingTitle,
                rationale: topicPlan.rationale,
                knowledgeIds: [],
              }
              : null,
          }),
          existing: recentFingerprints,
          stage: "article",
          ignoreSources: true,
        });
        if (novelty.duplicate) {
          found.push(
            `지난 칼럼과 너무 닮았습니다(위험 ${novelty.riskScore}점`
            + `${novelty.matches[0] ? `, 가장 가까운 글: ${novelty.matches[0].title}` : ""}).`,
          );
        }
      }
      if (draft.contentKind !== "informational" && !writingKnowledge.length) {
        found.push("하이브리드·권위형에 필요한 승인된 원천자료가 없습니다.");
      }
      if (draft.contentKind !== "informational" && knowledgeIds.length === 0) {
        found.push("대표님의 승인 원천자료를 실제로 사용하지 않았습니다.");
      }
      if (draft.contentKind !== "informational" && quotes < 1) {
        found.push("대표님의 실제 표현을 보존한 인용문이 없습니다.");
      }
      if (/<script|<iframe|on\w+=|javascript:/i.test(draft.bodyHtml)) {
        found.push("허용되지 않은 HTML이 있습니다.");
      }
      found.push(...styleOnlyFindings);
      return {
        issues: found,
        // 경고 항목을 여기에 함께 넣어야 blocked 판정에서 빠집니다.
        styleIssues: [...styleIssues, ...styleOnlyFindings],
        usedSources: sources,
        usedKnowledgeIds: knowledgeIds,
        charCount: chars,
        h2Count: headings,
        blockquoteCount: quotes,
      };
    };

    let checked = inspect(generated);

    /**
     * 문체만 걸렸을 때 글을 버리지 않고 그 부분만 고쳐 씁니다.
     *
     * 예전에는 상투 문구 하나 때문에 3,500자 칼럼이 통째로 사라졌습니다.
     * 조사와 작성에 쓴 호출은 그대로 버려지고 남는 것이 없었습니다.
     * 자료·분량 문제가 아니라 표현만 걸렸다면 그 부분만 다시 씁니다.
     * 한 곳을 고치면 다른 곳이 걸리는 일이 잦아 두 번까지 시도합니다.
     * 그래도 남으면 버리지 않고 아래에서 비공개 초안으로 저장합니다.
     */
    for (let attempt = 0; attempt < STYLE_REPAIR_ATTEMPTS; attempt += 1) {
      const styleOnly = checked.issues.length > 0
        && checked.issues.every((issue) => checked.styleIssues.includes(issue));
      if (!styleOnly) break;
      /**
       * 고쳐 쓰기가 실패해도 원래 글은 지킵니다.
       *
       * 예전에는 글 전체를 다시 받아 오게 했더니 응답이 잘려 JSON 이 깨졌고,
       * 그 오류가 위로 튀어 멀쩡히 써 둔 3,500자까지 함께 사라졌습니다.
       * 그래서 바뀔 부분만 돌려받고, 실패하면 조용히 원래 글을 씁니다.
       */
      let repaired: Generated | null = null;
      try {
        const patch = await requestGeminiPart(`
다음은 표현 규칙에 걸린 한국어 비즈니스 칼럼입니다.
아래 지적된 곳만 자연스러운 다른 말로 바꾸세요.
내용·구조·출처·분량은 그대로 두고, 사실을 새로 만들지 마세요.

{"bodyHtml": "고친 본문 HTML", "faqs": [{"question": "...", "answer": "..."}]}
위 두 항목만 담은 JSON 하나만 반환하세요. 다른 항목은 넣지 마세요.

[고칠 점]
${checked.issues.map((issue) => `- ${issue}`).join("\n")}

[본문]
${generated.bodyHtml}

[FAQ]
${JSON.stringify(generated.faqs)}
`);
        const bodyHtml = sanitizeGeneratedHtml(patch.bodyHtml || "");
        if (!bodyHtml.trim()) break;
        repaired = {
          ...generated,
          bodyHtml,
          faqs: (Array.isArray(patch.faqs) && patch.faqs.length
            ? patch.faqs
            : generated.faqs).map((faq) => ({
            question: sanitizeInlineHtml(faq.question || ""),
            answer: sanitizeInlineHtml(faq.answer || ""),
          })),
        };
      } catch {
        // 고쳐 쓰지 못했을 뿐입니다. 원래 글을 그대로 두고 넘어갑니다.
        break;
      }
      if (!repaired) break;
      const repairedCheck = inspect(repaired);
      // 고친 글이 더 나을 때만 씁니다. 더 나빠지면 처음 글을 그대로 둡니다.
      if (repairedCheck.issues.length >= checked.issues.length) break;
      generated = repaired;
      checked = repairedCheck;
    }

    /*
     * 다 쓴 글의 앞뒤를 한 번 더 봅니다. 블로그와 같은 확인입니다.
     *
     * 고친 문장 때문에 새 문제가 생기거나 대표의 인용문이 바뀌면 그 문장은 두고,
     * 검토 화면에 「직접 고쳐 주세요」로 남깁니다. 이 단계 때문에 보류하지는 않습니다.
     */
    let consistencyCheck: ConsistencyRecord | null = null;
    let factReview: string | null = null;
    if (writing) {
      const base: Generated = generated;
      /*
       * 다 쓴 글의 사실을 검색으로 다시 봅니다.
       *
       * 2026-12-27 시험 칼럼은 새 법이 시행됐는데 작년 업무편람을 근거로 썼고, 신고 기한을
       * 취소 기준처럼 적었습니다. 글을 쓴 자료로만 확인하면 이런 것은 맞다고 나옵니다.
       * 시간이 모자라거나 실패하면 건너뛰고 아래 확인으로 넘어갑니다.
       */
      const reviewMs = Math.min(REVIEW_MAX_MS, deadlineAt - Date.now() - REVIEW_RESERVE_MS);
      if (reviewMs >= REVIEW_MIN_MS) {
        factReview = await researchOfficialFacts({
          topic: base.title,
          sourceContext: [base.title, base.excerpt, visibleText(base.bodyHtml), ...base.faqs.map((faq) => `Q. ${faq.question} A. ${faq.answer}`)].join("\n"),
          reviewDraft: true,
          trustedFacts: policy,
          timeoutMs: reviewMs,
        }).then((result) => result.dossier || null).catch((error) => {
          console.error("[칼럼 사실 재확인] 건너뜀", error instanceof Error ? error.message : error);
          return null;
        });
      }
      const applied = (draft: { title: string; summary: string; bodyHtml: string; faq: ColumnFaq[] }): Generated => ({
        ...base,
        excerpt: draft.summary,
        bodyHtml: sanitizeGeneratedHtml(draft.bodyHtml),
        faqs: draft.faq.map((item) => ({ ...item, answer: sanitizeInlineHtml(item.answer) })),
      });
      const known = new Set(checked.issues);
      const usedIds = new Set(checked.usedKnowledgeIds);
      const reviewed = await runConsistencyCheck({
        draft: { title: base.title, summary: base.excerpt, bodyHtml: base.bodyHtml, faq: base.faqs },
        keyword: writing.keyword,
        intent: writing.intent,
        facts: [
          policy,
          JSON.stringify(checked.usedSources.map((source) => ({ title: source.title, summary: source.summary }))),
          JSON.stringify(writingKnowledge.filter((item) => usedIds.has(item.id))),
          factReview ? `[다 쓴 글을 다시 조사한 결과 — 아래 처음 조사와 다르면 이것을 따른다. 「글과 다른 내용」에 있는 것은 모두 고친다]\n${factReview}` : "",
          `[처음 조사]\n${research.dossier}`,
        ].filter(Boolean).join("\n\n"),
        // 노하우 카드는 뺍니다. 확인 전인 내용이 들어 있을 수 있습니다.
        official: [policy, factReview, research.dossier].filter(Boolean).join("\n\n"),
        deadlineAt,
        flagNumbers: true,
        policy,
        accept: (draft) => keepsQuotes(base.bodyHtml, draft.bodyHtml)
          && inspect(applied(draft)).issues.every((issue) => known.has(issue)),
      });
      consistencyCheck = reviewed.record;
      if (reviewed.record.fixed.length) {
        generated = applied(reviewed.draft);
        checked = inspect(generated);
      }
    }

    const usedSources = checked.usedSources;
    const usedKnowledgeIds = checked.usedKnowledgeIds;
    const issues = checked.issues;
    const charCount = checked.charCount;
    const h2Count = checked.h2Count;
    const blockquoteCount = checked.blockquoteCount;

    /**
     * 다듬을 곳과 못 쓸 글을 갈라 봅니다.
     *
     * 출처가 모자라거나 분량이 짧은 글은 고쳐 쓸 수 없으니 버립니다.
     * 그러나 FAQ 한 줄이 길다는 이유로 3,500자를 버리는 것은 낭비였습니다.
     * 문체만 남았으면 비공개 초안으로 저장하고, 어디를 다듬을지 함께 적어 둡니다.
     * 발행은 어차피 사람이 확인한 뒤에 합니다.
     */
    /*
     * 지적을 두 갈래로 가릅니다. 화면의 두 상자가 이 결과를 그대로 그립니다.
     * 예전에는 위 상자에 전부를 넣어, 아래 상자와 같은 문장이 두 번 나왔습니다.
     */
    const { styleWarnings, blockingIssues, blocked } = splitPublicationIssues(
      issues,
      checked.styleIssues,
    );

    const slugBase = safeSlug(generated.slug || generated.title);
    const { data: duplicate } = await admin.from("column_posts").select("id").eq("slug", slugBase).maybeSingle();
    const slug = duplicate ? `${slugBase}-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}` : slugBase;
    const sourceRecords: ColumnSource[] = usedSources.map((source) => ({
      title: source.title,
      url: source.url,
      publisher: source.publisher,
      publishedAt: source.publishedAt,
    }));
    /*
     * 문장마다 빈 줄을 넣습니다.
     *
     * 블로그가 하던 것을 칼럼에도 붙였습니다. 표와 도식 안에는 들어가지
     * 않습니다(SKIP_TAGS). 그게 없으면 표 칸이 세로로 늘어나 망가집니다.
     * FAQ 와 참고자료는 시스템이 만드는 짧은 덩어리라 그대로 둡니다.
     */
    const content = `${insertSentenceBreaks(generated.bodyHtml)}${faqHtml(generated.faqs)}${sourceHtml(sourceRecords)}`;
    const { data: post, error: postError } = await admin.from("column_posts").insert({
      title: generated.title,
      slug,
      excerpt: generated.excerpt,
      content,
      tags: generated.tags,
      category: brand === "design" ? DESIGN_COLUMN_CATEGORY : columnCategory(generated.category, topicPlan?.topicFamily),
      content_kind: generated.contentKind,
      audience: generated.audience,
      core_message: generated.coreMessage,
      published: false,
      /**
       * 저장소가 받는 딱지만 씁니다.
       *
       * 예전에는 문체가 걸리면 needs_style_fix 를 붙였습니다. 그런 딱지는
       * 저장소에 등록된 적이 없어서, 글을 다 써 놓고 저장하는 마지막 순간에
       * 통째로 거절당했습니다. 다듬을 곳은 바로 아래 styleWarnings 에 그대로
       * 남고 화면에도 뜨므로, 딱지까지 따로 만들 이유가 없습니다.
       */
      /*
       * 기준을 못 넘긴 글도 버리지 않고 비공개로 저장합니다.
       *
       * 예전에는 여기서 통째로 버렸습니다. 조사와 작성에 이미 요금을 다 쓰고
       * 3,500자를 써 놓은 뒤에, 화면에는 "저장하지 않았습니다"와 고칠 방법 없는
       * 지적만 남았습니다. 출처가 하나 모자란 것이 글 전체를 버릴 이유는 아닙니다.
       *
       * needs_expert_input 은 저장소가 원래 받아 주는 딱지인데 쓰이지 않고
       * 있었습니다. 발행은 어차피 사람이 확인한 뒤에 합니다.
       */
      generation_status: (blocked ? "needs_expert_input" : "generated") satisfies ColumnStatus,
      generation_metadata: {
        run_id: run.data.id,
        sources: sourceRecords,
        faqs: generated.faqs,
        knowledge_ids: usedKnowledgeIds,
        validation: { charCount, h2Count, blockquoteCount, sourceCount: sourceRecords.length },
        styleWarnings,
        // 무엇 때문에 보류됐는지 글에 붙여 둡니다. 나중에 열어 봐도 알 수 있게.
        ...(blocked ? { blockingIssues, expertQuestions: generated.expertQuestions } : {}),
        /*
         * 어느 주제군으로 썼는지 남깁니다. 다음 글이 이걸 읽고 다른 주제군을
         * 고릅니다. 안 남기면 매번 처음부터 짐작해야 하고, 짐작은 틀립니다.
         */
        ...(topicPlan ? { topicPlan } : {}),
        ...(writing ? { writing } : {}),
        ...(consistencyCheck ? { consistencyCheck } : {}),
        // 재확인을 했는지, 무엇이 달랐는지 나중에 볼 수 있게 남깁니다.
        ...(writing ? { firstCharCount: initialCharCount, deepened, factReview: factReview?.slice(0, 6000) ?? null } : {}),
        feedTally,
        /*
         * 도식을 그리라고 시켰는지 남깁니다.
         * 이게 없으면 "도식이 없는" 글을 보고도 기능이 꺼진 것인지 AI 가 안 그린
         * 것인지 알 수 없습니다. 실제로 그것 때문에 한참 헤맸습니다.
         */
        diagramsRequested: drawDiagrams,
      },
      author_email: input.createdBy,
    }).select().single();
    if (postError) throw new Error(postError.message);

    if (usedKnowledgeIds.length > 0) {
      await Promise.all(usedKnowledgeIds.map(async (id) => {
        const source = writingKnowledge.find((item) => item.id === id);
        if (!source) return;
        await admin.from("column_expert_knowledge").update({
          use_count: Number(source.use_count || 0) + 1,
          last_used_at: new Date().toISOString(),
        }).eq("id", id);
      }));
    }

    await admin.from("column_generation_runs").update({
      post_id: post.id,
      status: blocked ? "blocked" : "generated",
      response_payload: generated,
      validation_result: {
        issues,
        styleWarnings,
        charCount,
        h2Count,
        blockquoteCount,
        sourceCount: sourceRecords.length,
      },
      completed_at: new Date().toISOString(),
    }).eq("id", run.data.id);
    return {
      blocked,
      issues,
      blockingIssues,
      post,
      styleWarnings,
      expertQuestions: generated.expertQuestions || [],
      validation: {
        charCount,
        h2Count,
        blockquoteCount,
        faqCount: generated.faqs.length,
        sourceCount: sourceRecords.length,
        /*
         * 도식을 시켰는지, 실제로 몇 개 들어갔는지 화면에 보냅니다.
         * 이게 없으면 도식 없는 글을 보고도 기능이 꺼진 것인지 AI 가 안 그린
         * 것인지 알 수 없어, 고칠 자리를 못 찾습니다.
         */
        diagramsRequested: drawDiagrams,
        diagramCount: (generated.bodyHtml.match(/<svg\b/gi) || []).length,
      },
      topicFamily: topicPlan?.topicFamily || null,
    };
  } catch (error) {
    const retry = geminiRetryDecision(error, 0);
    await admin.from("column_generation_runs").update({
      status: "failed",
      /*
       * 원고를 못 만들었으면 받은 원문 앞부분이라도 남깁니다.
       *
       * 08-25 회차는 "position 3640" 이라는 숫자만 남기고 사라졌습니다.
       * 그 자리에 무슨 글자가 있었는지 알 방법이 없어 코드를 처음부터
       * 읽어야 했습니다. 앞 500자면 무엇이 깨졌는지 보입니다.
       */
      response_payload: generated
        || (lastRawResponse ? { rawResponseHead: lastRawResponse.slice(0, 500) } : {}),
      error_message: error instanceof Error ? error.message : "Unknown error",
      retry_count: retry.retryCount,
      next_retry_at: retry.nextRetryAt,
      last_error_code: retry.code,
      completed_at: new Date().toISOString(),
    }).eq("id", run.data.id);
    throw error;
  }
}
