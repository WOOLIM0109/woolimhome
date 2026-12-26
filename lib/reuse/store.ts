import { generateColumn } from "@/lib/columns/generate";
import { contentAdmin } from "@/lib/content-ops/data";
import { AI_OUTPUT_LIMITS } from "@/lib/ai-budget";
import { runBudgetedGeminiAutomation } from "@/lib/gemini/automation";
import { generateGeminiText } from "@/lib/gemini/client";
import { parseGeminiJson } from "@/lib/gemini/json";
import type { PlanTopic, ReuseChannel } from "@/lib/planner/types";
import {
  columnTopicHint, parseSocialBody, SOCIAL_SCHEMAS, socialProblem, socialPrompt, socialWarnings,
  type ReuseSource, type SocialBody, type SocialChannel,
} from "./rules";

export class ReuseError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

/** 사람이 확인을 마친 글만 다시 씁니다. 검토 중인 글은 아직 바뀔 수 있습니다. */
const READY = ["approved", "naver_ready", "scheduled", "published"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type ReuseDraft = {
  channel: ReuseChannel;
  body: SocialBody | null;
  warnings: string[];
  columnId: string | null;
  columnTitle: string | null;
  updatedAt: string;
};
export type ReuseItem = {
  id: string;
  title: string;
  blog: "naver_consulting" | "naver_design";
  portfolio: boolean;
  date: string;
  planned: ReuseChannel[];
  drafts: ReuseDraft[];
};

function draftFrom(row: Record<string, unknown>, titles: Map<string, string>): ReuseDraft {
  const channel = row.channel as ReuseChannel;
  const columnId = (row.column_id as string | null) || null;
  return {
    channel,
    body: channel === "homepage" ? null : parseSocialBody(channel, row.body),
    warnings: Array.isArray(row.warnings) ? row.warnings as string[] : [],
    columnId,
    columnTitle: columnId ? titles.get(columnId) || null : null,
    updatedAt: row.updated_at as string,
  };
}

export async function loadReuseItems(): Promise<ReuseItem[]> {
  const db = contentAdmin();
  const { data, error } = await db.from("content_work_items")
    .select("id,title,channel,format,published_at,scheduled_at,created_at,trial:metadata->trial,topicId:metadata->writingPlan->>topicId,draftTitle:metadata->generated->>title")
    .in("channel", ["naver_consulting", "naver_design"]).in("status", READY)
    .not("metadata->generated->>bodyHtml", "is", null)
    .order("created_at", { ascending: false }).limit(60);
  if (error) throw new Error(error.message);
  const rows = ((data || []) as unknown as Record<string, unknown>[]).filter((row) => !row.trial);
  if (!rows.length) return [];

  const months = [...new Set(rows.flatMap((row) => (typeof row.topicId === "string" ? [row.topicId.slice(0, 7)] : [])))];
  const [plans, drafts] = await Promise.all([
    months.length ? db.from("content_plans").select("draft,approved").in("month", months) : { data: [], error: null },
    db.from("content_reuse_drafts").select("*").in("work_item_id", rows.map((row) => row.id as string)),
  ]);
  if (plans.error || drafts.error) throw new Error((plans.error || drafts.error)!.message);
  const planned = new Map((plans.data || []).flatMap((row) => (
    ((Array.isArray(row.approved) && row.approved.length ? row.approved : row.draft) || []) as PlanTopic[]
  )).map((topic) => [topic.id, topic.reuse || []]));

  const columnIds = (drafts.data || []).flatMap((row) => (row.column_id ? [row.column_id as string] : []));
  const columns = columnIds.length
    ? await db.from("column_posts").select("id,title").in("id", columnIds)
    : { data: [], error: null };
  if (columns.error) throw new Error(columns.error.message);
  const titles = new Map((columns.data || []).map((row) => [row.id as string, row.title as string]));

  return rows.map((row) => ({
    id: row.id as string,
    title: (row.draftTitle || row.title) as string,
    blog: row.channel as ReuseItem["blog"],
    portfolio: row.format === "portfolio",
    date: (row.published_at || row.scheduled_at || row.created_at) as string,
    planned: planned.get(row.topicId as string) || [],
    drafts: (drafts.data || []).filter((draft) => draft.work_item_id === row.id).map((draft) => draftFrom(draft, titles)),
  }));
}

async function loadSource(id: unknown): Promise<{ id: string; source: ReuseSource }> {
  if (typeof id !== "string" || !UUID.test(id)) throw new ReuseError("어느 글인지 알아볼 수 없습니다.");
  const { data, error } = await contentAdmin().from("content_work_items")
    .select("id,title,channel,format,status,metadata").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  const generated = data?.metadata?.generated;
  if (!data || !generated?.bodyHtml || data.channel === "homepage" || data.metadata.trial) {
    throw new ReuseError("다시 쓸 블로그 글을 찾지 못했습니다.", 404);
  }
  if (!READY.includes(data.status)) throw new ReuseError("아직 승인되지 않은 글입니다. 승인한 뒤에 만들어 주세요.", 409);
  return {
    id,
    source: {
      title: generated.title || data.title,
      summary: generated.summary || "",
      bodyHtml: generated.bodyHtml,
      faq: Array.isArray(generated.faq) ? generated.faq : [],
      keyword: data.metadata.writingPlan?.keyword || null,
      portfolio: data.format === "portfolio",
    },
  };
}

async function store(id: string, channel: ReuseChannel, actor: string, value: { body?: SocialBody; warnings?: string[]; column?: { id: string; title: string } }) {
  const { data, error } = await contentAdmin().from("content_reuse_drafts").upsert({
    work_item_id: id, channel, body: value.body || {}, warnings: value.warnings || [],
    column_id: value.column?.id || null, updated_by: actor, updated_at: new Date().toISOString(),
  }, { onConflict: "work_item_id,channel" }).select().single();
  if (error) throw new Error(error.message);
  return draftFrom(data, new Map(value.column ? [[value.column.id, value.column.title]] : []));
}

async function writeSocial(channel: SocialChannel, source: ReuseSource) {
  const request = async (prompt: string) => {
    const { text } = await generateGeminiText({
      parts: [{ text: prompt }],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: SOCIAL_SCHEMAS[channel],
        maxOutputTokens: AI_OUTPUT_LIMITS.styleRevisionSection,
      },
      timeoutMs: 90_000,
    });
    const body = parseSocialBody(channel, parseGeminiJson<unknown>(text));
    if (!body) throw new ReuseError("AI가 글을 다 쓰지 못했습니다. 다시 눌러 주세요.", 502);
    return { body, warnings: socialWarnings(body, source) };
  };
  const first = await request(socialPrompt(channel, source));
  if (!first.warnings.length) return first;
  // 한 번만 고쳐 씁니다. 고친 글이 더 나을 때만 쓰고, 실패하면 처음 글을 둡니다.
  const second = await request(socialPrompt(channel, source, first)).catch(() => null);
  return second && second.warnings.length < first.warnings.length ? second : first;
}

export async function createReuse(id: unknown, channel: unknown, actor: string): Promise<ReuseDraft> {
  if (channel !== "homepage" && channel !== "instagram" && channel !== "threads") throw new ReuseError("어디에 쓸 글인지 알아볼 수 없습니다.");
  const item = await loadSource(id);
  if (channel === "homepage") {
    if (item.source.portfolio) throw new ReuseError("포트폴리오 글은 칼럼으로 다시 쓰지 않습니다.");
    const { post } = await runBudgetedGeminiAutomation(
      { operation: "column-generate", actor, plannedCalls: 9 },
      () => generateColumn({ topicHint: columnTopicHint(item.source), createdBy: actor }),
    );
    return store(item.id, channel, actor, { column: { id: post.id, title: post.title } });
  }
  const written = await runBudgetedGeminiAutomation(
    { operation: "content-reuse", actor, plannedCalls: 2 },
    () => writeSocial(channel, item.source),
  );
  const problem = socialProblem(written.body);
  if (problem) throw new ReuseError(`AI가 쓴 글이 한도를 넘었습니다. 다시 눌러 주세요. (${problem})`, 502);
  return store(item.id, channel, actor, written);
}

/** 사람이 고친 글을 저장합니다. 고친 글도 블로그 글과 다시 견줍니다. */
export async function saveReuse(id: unknown, channel: unknown, value: unknown, actor: string): Promise<ReuseDraft> {
  if (channel !== "instagram" && channel !== "threads") throw new ReuseError("고칠 수 있는 글이 아닙니다.");
  const item = await loadSource(id);
  const body = parseSocialBody(channel, value);
  if (!body) throw new ReuseError("글이 비어 있습니다.");
  const problem = socialProblem(body);
  if (problem) throw new ReuseError(problem);
  return store(item.id, channel, actor, { body, warnings: socialWarnings(body, item.source) });
}
