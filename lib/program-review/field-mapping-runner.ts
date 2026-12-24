import { createAdminClient } from "../supabase/admin";
import { generateGeminiText } from "../gemini/client";
import { parseGeminiJson } from "../gemini/json";
import {
  automationBudgetStatus, GEMINI_AUTOMATION_MODEL, GeminiAutomationBlocked, runBudgetedGeminiAutomation,
} from "../gemini/automation";
import { loadMatchProfilesSnapshot } from "./profiles-run";
import {
  FIELD_MAPPING_PROMPT_VERSION, FIELD_MAPPING_RESPONSE_MAX_TOKENS, FIELD_MAPPING_RESPONSE_SCHEMA, FIELD_TREE_VERSION,
  FieldMappingInvalid, fieldMappingBatches, fieldMappingInputHash, fieldMappingPrompt, normalizeFieldMappings,
  type FieldMapping, type FieldPhrase, type FieldSubject,
} from "./field-mapping";

/**
 * 분야 트리로 옮기기 — 따로 도는 단계 (2026-12-25, 1단계: 저장만).
 *
 * 공고 요건 뽑기가 끝난 뒤(평일 10시대) 10분마다 한 번 돈다. 하는 일:
 *   1. 옮길 대상을 모은다 — 자사·고객사 사업자 전부, 그리고 살아 있는 공고(60일 안, 마감 전)의 분야·업종 문구.
 *   2. 옮겨 둔 값(input_hash)이 같으면 건너뛴다. 문구가 없으면 부르지 않고 '빈 결과' 로 적는다.
 *   3. 회사부터, 공고는 마감이 가까운 것부터 20건씩 묶어 부른다.
 *
 * 판정(matching.ts)은 아직 이 결과를 읽지 않는다.
 *
 * AI 자동 호출 상한(하루·월)은 요건 뽑기·원고 생성과 **같이 쓴다**. 그래서
 *   - 한 번에 FIELD_MAPPING_CALLS_PER_RUN 번까지만 부르고,
 *   - 그날 남은 횟수가 FIELD_MAPPING_DAILY_RESERVE 이하이면 부르지 않는다 (다른 일 몫을 남긴다).
 * 처음 한 번 전체를 옮기는 데 며칠이 걸리는 것은 그래서다.
 *
 * 겹쳐 돌지 않는다: 10분 간격에 한 번이 최대 300초라 다음 실행과 겹치지 않는다. 겹치더라도
 * 같은 대상을 두 번 부를 뿐이고, 저장은 대상마다 한 줄이라 결과가 섞이지 않는다.
 */

export const FIELD_MAPPING_CALLS_PER_RUN = 2;
export const FIELD_MAPPING_DAILY_RESERVE = 20;
export const FIELD_MAPPING_OPERATION = "program-review-field-mapping";
const WORK_WINDOW_MS = 200_000;
const CALL_TIMEOUT_MS = 90_000;
const LIVE_DAYS = 60;
const PAGE = 1000;
/** 실패한 대상은 하루 뒤에 다시, 세 번까지만 부른다. 같은 문구로 계속 실패하면 사람이 본다. */
const RETRY_AFTER_MS = 20 * 3600_000;
const MAX_ATTEMPTS = 3;
const TABLE = "openchat_field_mappings";

type Admin = ReturnType<typeof createAdminClient>;
type SubjectKind = "program" | "self" | "customer";
type Target = { kind: SubjectKind; id: string; subject: FieldSubject; hash: string; deadline: number | null };
type Stored = { subject_kind: string; subject_id: string; input_hash: string; status: string; attempts: number; updated_at: string };
type CompanyProfile = {
  targetKind: "self" | "customer"; targetId: string;
  industries?: string[] | null; itemFields?: string[] | null; itemNotFields?: string[] | null;
};
type Answer = { text: string; finishReason: string | null };

export type FieldMappingDeps = {
  admin?: Admin;
  now?: () => number;
  budget?: () => Promise<{ enabled: boolean; remainingDailyCalls: number }>;
  profiles?: (admin: Admin, now: Date) => Promise<CompanyProfile[]>;
  /** 한 번 부르기. 예산 관문 안에서 불린다. */
  ask?: (prompt: string) => Promise<Answer>;
  /** 예산 관문. 시험에서 바꿔 끼운다. */
  gate?: <T>(estimatedInputTokens: number, work: () => Promise<T>) => Promise<T>;
};

export class FieldMappingCallFailed extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.code = code; }
}

function texts(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim() !== "") : [];
}

async function defaultAsk(prompt: string): Promise<Answer> {
  try {
    const result = await generateGeminiText({
      model: GEMINI_AUTOMATION_MODEL,
      parts: [{ text: prompt }],
      attempts: 1,
      timeoutMs: CALL_TIMEOUT_MS,
      generationConfig: {
        // 시험(2026-12-25): low 는 시험 문구 49개 중 45~49개로 흔들렸고, medium 은 49개를 꾸준히 맞혔다.
        thinkingConfig: { thinkingLevel: "medium" },
        responseMimeType: "application/json",
        responseJsonSchema: structuredClone(FIELD_MAPPING_RESPONSE_SCHEMA),
        maxOutputTokens: FIELD_MAPPING_RESPONSE_MAX_TOKENS,
      },
    });
    return { text: result.text, finishReason: typeof result.finishReason === "string" ? result.finishReason : null };
  } catch (error) {
    if (error instanceof GeminiAutomationBlocked) throw error;
    const code = error && typeof error === "object" && typeof (error as { code?: unknown }).code === "string"
      ? (error as { code: string }).code : "GEMINI_REQUEST_FAILED";
    throw new FieldMappingCallFailed(code);
  }
}

function defaultGate<T>(estimatedInputTokens: number, work: () => Promise<T>) {
  return runBudgetedGeminiAutomation({
    operation: FIELD_MAPPING_OPERATION, actor: "cron", plannedCalls: 1,
    estimatedInputTokens, estimatedOutputTokens: FIELD_MAPPING_RESPONSE_MAX_TOKENS,
  }, work);
}

async function defaultProfiles(admin: Admin, now: Date): Promise<CompanyProfile[]> {
  return (await loadMatchProfilesSnapshot(admin, { now })).profiles;
}

async function storedMappings(admin: Admin) {
  const out = new Map<string, Stored>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin.from(TABLE)
      .select("subject_kind,subject_id,input_hash,status,attempts,updated_at")
      .order("subject_kind").order("subject_id").range(from, from + PAGE - 1);
    if (error) throw new Error("옮긴 분야 조회 실패");
    for (const row of (data ?? []) as Stored[]) out.set(`${row.subject_kind}:${row.subject_id}`, row);
    if (!data || data.length < PAGE) return out;
  }
}

async function livePrograms(admin: Admin, nowMs: number) {
  const since = new Date(nowMs - LIVE_DAYS * 86400_000).toISOString();
  const out: Target[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin.from("openchat_program_requirements")
      .select("program_id,support_fields:requirements->support_fields,industries_included:requirements->industries_included,"
        + "openchat_programs!inner(title,deadline_at,created_at)")
      .eq("status", "extracted").gte("openchat_programs.created_at", since)
      .order("program_id").range(from, from + PAGE - 1);
    if (error) throw new Error("옮길 공고 조회 실패");
    for (const row of (data ?? []) as unknown as Array<Record<string, unknown>>) {
      const program = (Array.isArray(row.openchat_programs) ? row.openchat_programs[0] : row.openchat_programs) as
        { title?: unknown; deadline_at?: unknown } | undefined;
      const deadline = typeof program?.deadline_at === "string" ? Date.parse(program.deadline_at) : null;
      if (deadline !== null && Number.isFinite(deadline) && deadline < nowMs) continue;
      const id = String(row.program_id);
      const phrases: FieldPhrase[] = [
        ...texts(row.support_fields).map((text) => ({ text, source: "support_fields" as const })),
        ...texts(row.industries_included).map((text) => ({ text, source: "industries_included" as const })),
      ];
      const subject: FieldSubject = { key: id, kind: "program", title: typeof program?.title === "string" ? program.title : null, phrases };
      out.push({ kind: "program", id, subject, hash: fieldMappingInputHash(subject),
        deadline: deadline !== null && Number.isFinite(deadline) ? deadline : null });
    }
    if (!data || data.length < PAGE) return out;
  }
}

function companyTargets(profiles: readonly CompanyProfile[]) {
  const seen = new Set<string>();
  const out: Target[] = [];
  for (const profile of profiles) {
    const kind: SubjectKind = profile.targetKind === "self" ? "self" : "customer";
    const id = String(profile.targetId ?? "");
    if (!id || seen.has(`${kind}:${id}`)) continue;
    seen.add(`${kind}:${id}`);
    const subject: FieldSubject = { key: id, kind: "company", title: null, phrases: [
      ...texts(profile.industries).map((text) => ({ text, source: "industries" as const })),
      ...texts(profile.itemFields).map((text) => ({ text, source: "item_fields" as const })),
      ...texts(profile.itemNotFields).map((text) => ({ text, source: "item_not_fields" as const })),
    ] };
    out.push({ kind, id, subject, hash: fieldMappingInputHash(subject), deadline: null });
  }
  return out;
}

/** 옮겨야 하는가. 같은 값으로 옮겨 두었으면 아니다. 같은 값으로 실패했으면 하루 뒤에, 세 번까지만. */
export function needsMapping(target: Pick<Target, "hash">, stored: Stored | undefined, nowMs: number) {
  if (!stored || stored.input_hash !== target.hash) return true;
  if (stored.status === "mapped") return false;
  return stored.attempts < MAX_ATTEMPTS && nowMs - Date.parse(stored.updated_at) >= RETRY_AFTER_MS;
}

export async function runFieldMappingTask(deps: FieldMappingDeps = {}) {
  const clock = deps.now ?? Date.now;
  const started = clock();
  const admin = deps.admin ?? createAdminClient();
  const ask = deps.ask ?? defaultAsk;
  const gate = deps.gate ?? defaultGate;
  const summary = { subjects: 0, pending: 0, mapped: 0, empty: 0, failed: 0, calls: 0, remaining: 0,
    dropped: 0, budgetSkipped: false, stoppedForTime: false, profilesSkipped: false };

  let profiles: CompanyProfile[] = [];
  try { profiles = await (deps.profiles ?? defaultProfiles)(admin, new Date(started)); }
  // 고객 프로필을 못 읽은 날에도 공고는 옮긴다. 회사는 다음 실행에서.
  catch { summary.profilesSkipped = true; }
  const stored = await storedMappings(admin);
  const programs = (await livePrograms(admin, started))
    .sort((a, b) => (a.deadline ?? Infinity) - (b.deadline ?? Infinity) || a.id.localeCompare(b.id));
  const targets = [...companyTargets(profiles), ...programs];
  summary.subjects = targets.length;
  const pending = targets.filter((target) => needsMapping(target, stored.get(`${target.kind}:${target.id}`), started));
  summary.pending = pending.length;

  const nowIso = () => new Date(clock()).toISOString();
  async function save(target: Target, mapping: FieldMapping | null, error: string | null) {
    const previous = stored.get(`${target.kind}:${target.id}`);
    const attempts = mapping ? 1
      : previous && previous.input_hash === target.hash && previous.status === "failed" ? previous.attempts + 1 : 1;
    const { error: saveError } = await admin.from(TABLE).upsert({
      subject_kind: target.kind, subject_id: target.id, input_hash: target.hash,
      status: mapping ? "mapped" : "failed", mapping, error,
      tree_version: FIELD_TREE_VERSION, prompt_version: FIELD_MAPPING_PROMPT_VERSION,
      model: mapping && mapping.phrases.length ? GEMINI_AUTOMATION_MODEL : null,
      attempts, mapped_at: mapping ? nowIso() : null, updated_at: nowIso(),
    }, { onConflict: "subject_kind,subject_id" });
    if (saveError) throw new Error("옮긴 분야 저장 실패");
  }

  // 문구가 없는 대상은 부르지 않는다. '옮겼는데 비었다' 로 적어 둔다 (판정에서 분야로 거르지 않는 대상).
  const toCall: Target[] = [];
  for (const target of pending) {
    if (target.subject.phrases.length) { toCall.push(target); continue; }
    await save(target, { tree_version: FIELD_TREE_VERSION, prompt_version: FIELD_MAPPING_PROMPT_VERSION, phrases: [], dropped: 0 }, null);
    summary.empty++;
  }

  const byKey = new Map<string, Target>();
  const subjects = toCall.map((target, index) => {
    const key = `s${index}`;
    byKey.set(key, target);
    return { ...target.subject, key };
  });
  const batches = fieldMappingBatches(subjects);
  let allowed = 0;
  if (batches.length) {
    const budget = await (deps.budget ?? automationBudgetStatus)();
    allowed = budget.enabled ? Math.min(FIELD_MAPPING_CALLS_PER_RUN, budget.remainingDailyCalls - FIELD_MAPPING_DAILY_RESERVE) : 0;
    if (allowed <= 0) summary.budgetSkipped = true;
  }

  let done = 0;
  for (const batch of batches) {
    if (summary.calls >= allowed) break;
    if (clock() - started > WORK_WINDOW_MS) { summary.stoppedForTime = true; break; }
    const prompt = fieldMappingPrompt(batch);
    let results: Map<string, FieldMapping> | null = null;
    let failure: string | null = null;
    try {
      summary.calls++;
      const answer = await gate(Math.ceil(prompt.length), () => ask(prompt));
      if (answer.finishReason !== "STOP") failure = answer.finishReason === "MAX_TOKENS" ? "FIELD_MAPPING_MAX_TOKENS" : "FIELD_MAPPING_INCOMPLETE";
      else {
        let parsed: unknown;
        try { parsed = parseGeminiJson<unknown>(answer.text); }
        catch { failure = "FIELD_MAPPING_JSON_INVALID"; }
        if (!failure) results = normalizeFieldMappings(parsed, batch);
      }
    } catch (error) {
      if (error instanceof GeminiAutomationBlocked) { summary.calls--; summary.budgetSkipped = true; break; }
      failure = error instanceof FieldMappingInvalid || error instanceof FieldMappingCallFailed ? error.code : "FIELD_MAPPING_FAILED";
    }
    for (const subject of batch) {
      const target = byKey.get(subject.key)!;
      const mapping = results?.get(subject.key) ?? null;
      await save(target, mapping, mapping ? null : failure ?? "FIELD_MAPPING_FAILED");
      if (mapping) { summary.mapped++; summary.dropped += mapping.dropped; } else summary.failed++;
    }
    done += batch.length;
  }
  summary.remaining = toCall.length - done;
  return summary;
}
