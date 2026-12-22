import { contentAdmin } from "@/lib/content-ops/data";
import { sanitizeGeneratedHtml } from "@/lib/security/html";
import type { GeneratedContent } from "@/lib/content-ops/generated-content";

/**
 * 새 글쓰기 기준 시험 글.
 *
 * 전환하기 전에 같은 블로그의 지금 글과 나란히 놓고 봅니다. 시험 글은 발행하지
 * 않습니다. 보류로 두고 제목 앞에 [시험]을 붙여 검토 목록에서 헷갈리지 않게 합니다.
 */

export const TRIAL_PREFIX = "planner-trial-";
export const TRIAL_NOTE = "새 글쓰기 기준 시험 글입니다. 비교용이라 발행하지 않습니다.";

export type TrialPost = {
  id: string;
  title: string;
  html: string;
  faq: { question: string; answer: string }[];
  createdAt: string;
  plainLength: number;
};

export type TrialPair = {
  topicId: string;
  channel: string;
  category: string;
  /** 시험 글이 답하려 한 질문. 의도 없이 쓴 옛 시험 글은 null. */
  question: string | null;
  status: string;
  error: string | null;
  trial: TrialPost | null;
  current: TrialPost | null;
};

type Row = {
  id: string;
  title: string;
  channel: string;
  status: string;
  schedule_key: string | null;
  review_note: string | null;
  created_at: string;
  metadata: { generated?: GeneratedContent; portfolioSourceId?: string; writingPlan?: { category?: string; topicId?: string; intent?: { question?: string } | null } } | null;
};

function postFrom(row: Row): TrialPost | null {
  const generated = row.metadata?.generated;
  if (!generated?.bodyHtml) return null;
  const html = sanitizeGeneratedHtml(generated.bodyHtml);
  return {
    id: row.id,
    title: generated.title || row.title,
    html,
    faq: Array.isArray(generated.faq) ? generated.faq : [],
    createdAt: row.created_at,
    plainLength: html.replace(/<[^>]+>/g, "").replace(/\s/g, "").length,
  };
}

export async function loadTrialPairs(): Promise<TrialPair[]> {
  const db = contentAdmin();
  const [trials, recent] = await Promise.all([
    db.from("content_work_items")
      .select("id,title,channel,status,schedule_key,review_note,created_at,metadata")
      .like("schedule_key", `${TRIAL_PREFIX}%`)
      .order("created_at", { ascending: false }).limit(12),
    // 비교할 지금 글: 사람이 승인했거나 발행한 예전 기준 글 중 가장 최근 것.
    db.from("content_work_items")
      .select("id,title,channel,status,schedule_key,review_note,created_at,metadata")
      .in("channel", ["naver_consulting", "naver_design"])
      .in("status", ["approved", "naver_ready", "scheduled", "published"])
      .neq("format", "portfolio")
      .order("created_at", { ascending: false }).limit(40),
  ]);
  const error = trials.error || recent.error;
  if (error) throw new Error(error.message);
  // 포트폴리오 시험 글은 같은 작업물로 예전 기준으로 쓴 원래 글과 견줍니다.
  const sourceIds = ((trials.data || []) as Row[])
    .map((row) => row.metadata?.portfolioSourceId).filter((id): id is string => Boolean(id));
  const sources = new Map<string, TrialPost>();
  if (sourceIds.length) {
    const { data, error: sourceError } = await db.from("content_work_items")
      .select("id,title,channel,status,schedule_key,review_note,created_at,metadata").in("id", sourceIds);
    if (sourceError) throw new Error(sourceError.message);
    for (const row of (data || []) as Row[]) {
      const post = postFrom(row);
      if (post) sources.set(row.id, post);
    }
  }
  const current = new Map<string, TrialPost>();
  for (const row of (recent.data || []) as Row[]) {
    if (current.has(row.channel) || row.metadata?.generated?.writingVersion === 2) continue;
    const post = postFrom(row);
    if (post) current.set(row.channel, post);
  }
  return ((trials.data || []) as Row[]).map((row) => ({
    topicId: row.schedule_key!.slice(TRIAL_PREFIX.length),
    channel: row.channel,
    category: row.metadata?.writingPlan?.category || "",
    question: row.metadata?.writingPlan?.intent?.question || null,
    status: row.status,
    error: row.status === "creating" ? null
      : (row.metadata?.generated ? null : row.review_note),
    trial: postFrom(row),
    current: (row.metadata?.portfolioSourceId ? sources.get(row.metadata.portfolioSourceId) : current.get(row.channel)) || null,
  }));
}
