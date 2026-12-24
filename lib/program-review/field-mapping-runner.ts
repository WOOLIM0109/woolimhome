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
 *   1. 옮길 대상을 모은다 — 자사·고객사 사업자 전부, 그리고 살아 있는 공고(요건 검토와 같은 60일 창, 마감 전)의
 *      분야·업종 문구.
 *   2. 옮겨 둔 값(input_hash)이 같으면 건너뛴다. 문구가 없으면 부르지 않고 '빈 결과' 로 적는다.
 *   3. 회사 → 공고(마감 가까운 것부터, 제외된 공고는 맨 뒤) → 한 번 실패했던 대상(작게 묶어) 순서로 부른다.
 *
 * 판정(matching.ts)은 아직 이 결과를 읽지 않는다.
 *
 * AI 자동 호출 상한(하루·월 횟수, 월 비용)은 요건 뽑기·원고 생성과 **같이 쓴다**. 그래서
 *   - 한 번에 FIELD_MAPPING_CALLS_PER_RUN 번까지만 부르고,
 *   - 그날 남은 횟수 · 그달 남은 횟수 · 그달 남은 비용이 여유분 이하이면 부르지 않는다 (다른 일 몫을 남긴다).
 * 처음 한 번 전체를 옮기는 데 며칠이 걸리는 것은 그래서다.
 *
 * 실패를 두 가지로 가른다 (검수 2026-12-25)
 *   - 답은 왔는데 쓸 수 없다(끊김·모양 틀림·문구 빠짐): 그 대상을 실패로 적고 하루 뒤 세 번까지만 다시.
 *     문구가 빠진 것은 **그 대상만** 실패다. 같은 묶음의 다른 대상은 그대로 저장한다.
 *   - 부르다 났지만 **같은 묶음이면 또 날 수 있는** 실패(시간 초과 · 빈 답 · 요청 거부): 위와 같이 횟수를 쓴다.
 *     안 쓰면 그 묶음이 날마다 맨 앞에서 몫을 버리고 뒤 대상을 막는다 (2차 검수). 다시 부를 때는 작게 묶여 풀린다.
 *   - 정말 잠깐인 실패(분당 제한 · Google 서버 오류 · 원장 오류)와 계정 전체가 막힌 경우(잔액·잠금):
 *     아무것도 적지 않고 이번 실행을 그친다. 횟수를 쓰지 않는다 — 며칠 불안정했다고 멀쩡한 대상이 굳지 않게.
 *
 * 겹쳐 돌지 않게 10분 간격에 한 번이 최대 300초다. 겹치더라도 **같은 값으로 옮겨 둔 결과는 실패로 덮지 않는다.**
 */

export const FIELD_MAPPING_CALLS_PER_RUN = 2;
export const FIELD_MAPPING_DAILY_RESERVE = 20;
/** 기본 상한(월 500번 · $20)의 약 3분의 1과 4분의 1. 월말에 요건 뽑기·원고가 멈추지 않게 남긴다. */
export const FIELD_MAPPING_MONTHLY_RESERVE = 150;
export const FIELD_MAPPING_MONTHLY_COST_RESERVE_USD = 5;
export const FIELD_MAPPING_OPERATION = "program-review-field-mapping";
/** 크론 한 번은 300초. 저장·마무리 몫 30초를 남기고, 부르기 하나에는 남은 시간만큼만 준다. */
const RUN_MS = 270_000;
const SAVE_MARGIN_MS = 30_000;
/** 부르기 하나에는 늘 90초를 다 준다. 그만큼 안 남았으면 새로 부르지 않는다 (줄여 주면 중간에 끊겨 몫만 버린다). */
const CALL_TIMEOUT_MS = 90_000;
/** 기다리면 풀리는 실패와 계정 전체 실패. 대상 탓이 아니라 횟수를 쓰지 않는다. */
const NOT_SUBJECT_FAULT = new Set(["GEMINI_RATE_LIMIT", "GEMINI_SERVER_ERROR", "GEMINI_QUOTA_EXHAUSTED",
  "GEMINI_DISABLED", "GEMINI_APPROVAL_REQUIRED"]);
const LIVE_DAYS = 60;
const PAGE = 1000;
/** 실패한 대상은 하루 뒤에 다시, 세 번까지만 부른다. 같은 문구로 계속 실패하면 사람이 본다. */
const RETRY_AFTER_MS = 20 * 3600_000;
const MAX_ATTEMPTS = 3;
const RETRY_LIMITS = { subjects: 5, phrases: 60 };
const TABLE = "openchat_field_mappings";

type Admin = ReturnType<typeof createAdminClient>;
type SubjectKind = "program" | "self" | "customer";
type Target = { kind: SubjectKind; id: string; subject: FieldSubject; hash: string; deadline: number | null; excluded: boolean };
type Stored = { subject_kind: string; subject_id: string; input_hash: string; status: string; attempts: number; updated_at: string };
type CompanyProfile = {
  targetKind: "self" | "customer"; targetId: string;
  industries?: string[] | null; itemFields?: string[] | null; itemNotFields?: string[] | null;
};
type Answer = { text: string; finishReason: string | null };

export type FieldMappingBudget = {
  enabled: boolean; remainingDailyCalls: number; remainingMonthlyCalls: number; remainingMonthlyCostUsd: number;
};
export type FieldMappingDeps = {
  admin?: Admin;
  now?: () => number;
  budget?: () => Promise<FieldMappingBudget>;
  profiles?: (admin: Admin, now: Date) => Promise<CompanyProfile[]>;
  /** 한 번 부르기. 예산 관문 안에서 불린다. */
  ask?: (prompt: string, timeoutMs: number) => Promise<Answer>;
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

async function defaultAsk(prompt: string, timeoutMs: number): Promise<Answer> {
  try {
    const result = await generateGeminiText({
      model: GEMINI_AUTOMATION_MODEL,
      parts: [{ text: prompt }],
      attempts: 1,
      timeoutMs,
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
        + "openchat_programs!inner(title,deadline_at,created_at,status)")
      .eq("status", "extracted").gte("openchat_programs.created_at", since)
      .order("program_id").range(from, from + PAGE - 1);
    if (error) throw new Error("옮길 공고 조회 실패");
    for (const row of (data ?? []) as unknown as Array<Record<string, unknown>>) {
      const program = (Array.isArray(row.openchat_programs) ? row.openchat_programs[0] : row.openchat_programs) as
        { title?: unknown; deadline_at?: unknown; status?: unknown } | undefined;
      const deadline = typeof program?.deadline_at === "string" ? Date.parse(program.deadline_at) : null;
      if (deadline !== null && Number.isFinite(deadline) && deadline < nowMs) continue;
      const id = String(row.program_id);
      const phrases: FieldPhrase[] = [
        ...texts(row.support_fields).map((text) => ({ text, source: "support_fields" as const })),
        ...texts(row.industries_included).map((text) => ({ text, source: "industries_included" as const })),
      ];
      const subject: FieldSubject = { key: id, kind: "program", title: typeof program?.title === "string" ? program.title : null, phrases };
      out.push({ kind: "program", id, subject, hash: fieldMappingInputHash(subject),
        deadline: deadline !== null && Number.isFinite(deadline) ? deadline : null, excluded: program?.status === "excluded" });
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
    out.push({ kind, id, subject, hash: fieldMappingInputHash(subject), deadline: null, excluded: false });
  }
  return out;
}

/** 옮겨야 하는가. 같은 값으로 옮겨 두었으면 아니다. 같은 값으로 실패했으면 하루 뒤에, 세 번까지만. */
export function needsMapping(target: Pick<Target, "hash">, stored: Stored | undefined, nowMs: number) {
  if (!stored || stored.input_hash !== target.hash) return true;
  if (stored.status === "mapped") return false;
  return stored.attempts < MAX_ATTEMPTS && nowMs - Date.parse(stored.updated_at) >= RETRY_AFTER_MS;
}

/** 대상 탓으로 볼 실패의 이름. null 이면 적지 않고 그친다. */
function subjectFault(error: unknown) {
  return error instanceof FieldMappingCallFailed && !NOT_SUBJECT_FAULT.has(error.code) ? error.code : null;
}

export async function runFieldMappingTask(deps: FieldMappingDeps = {}) {
  const clock = deps.now ?? Date.now;
  const started = clock();
  const deadline = started + RUN_MS;
  const admin = deps.admin ?? createAdminClient();
  const ask = deps.ask ?? defaultAsk;
  const gate = deps.gate ?? defaultGate;
  const summary = { subjects: 0, pending: 0, mapped: 0, empty: 0, failed: 0, calls: 0, remaining: 0, dropped: 0,
    budgetSkipped: false, stoppedForTime: false, profilesSkipped: false, deferred: false };

  let profiles: CompanyProfile[] = [];
  try { profiles = await (deps.profiles ?? defaultProfiles)(admin, new Date(started)); }
  // 고객 프로필을 못 읽은 날에도 공고는 옮긴다. 회사는 다음 실행에서.
  catch { summary.profilesSkipped = true; }
  const stored = await storedMappings(admin);
  const programs = (await livePrograms(admin, started)).sort((a, b) => Number(a.excluded) - Number(b.excluded)
    || (a.deadline ?? Infinity) - (b.deadline ?? Infinity) || a.id.localeCompare(b.id));
  const targets = [...companyTargets(profiles), ...programs];
  summary.subjects = targets.length;
  const previousOf = (target: Target) => stored.get(`${target.kind}:${target.id}`);
  const pending = targets.filter((target) => needsMapping(target, previousOf(target), started));
  summary.pending = pending.length;

  const nowIso = () => new Date(clock()).toISOString();
  const base = (target: Target) => ({ subject_kind: target.kind, subject_id: target.id, input_hash: target.hash,
    tree_version: FIELD_TREE_VERSION, prompt_version: FIELD_MAPPING_PROMPT_VERSION });

  /** 옮긴 결과는 한 번에 저장한다. 같은 대상의 실패 줄은 덮는다. */
  async function saveMapped(items: Array<{ target: Target; mapping: FieldMapping }>) {
    if (!items.length) return;
    const at = nowIso();
    const { error } = await admin.from(TABLE).upsert(items.map(({ target, mapping }) => ({
      ...base(target), status: "mapped", mapping, error: null, attempts: 1, mapped_at: at, updated_at: at,
      model: mapping.phrases.length ? GEMINI_AUTOMATION_MODEL : null,
    })), { onConflict: "subject_kind,subject_id" });
    if (error) throw new Error("옮긴 분야 저장 실패");
  }

  /**
   * 실패를 적는다. **같은 값으로 이미 옮겨 둔 줄은 덮지 않는다** — 겹쳐 돈 다른 실행이 먼저 성공했을 수 있다.
   * 없는 줄은 새로 넣고, 있는 줄은 '실패였거나 값이 달라진' 경우에만 바꾼다.
   */
  async function saveFailed(items: Target[], code: string) {
    if (!items.length) return;
    const at = nowIso();
    const row = (target: Target) => {
      const previous = previousOf(target);
      const attempts = previous && previous.input_hash === target.hash && previous.status === "failed" ? previous.attempts + 1 : 1;
      return { ...base(target), status: "failed", mapping: null, error: code, attempts, mapped_at: null, model: null, updated_at: at };
    };
    const { error: insertError } = await admin.from(TABLE).upsert(items.map(row),
      { onConflict: "subject_kind,subject_id", ignoreDuplicates: true });
    if (insertError) throw new Error("옮긴 분야 실패 저장 실패");
    for (const target of items) {
      const { error } = await admin.from(TABLE).update(row(target))
        .eq("subject_kind", target.kind).eq("subject_id", target.id)
        .or(`status.eq.failed,input_hash.neq.${target.hash}`);
      if (error) throw new Error("옮긴 분야 실패 저장 실패");
    }
  }

  // 문구가 없는 대상은 부르지 않는다. '옮겼는데 비었다' 로 적어 둔다 (판정에서 분야로 거르지 않는 대상).
  const empty = pending.filter((target) => !target.subject.phrases.length);
  await saveMapped(empty.map((target) => ({ target, mapping: {
    tree_version: FIELD_TREE_VERSION, prompt_version: FIELD_MAPPING_PROMPT_VERSION, phrases: [], dropped: 0 } })));
  summary.empty = empty.length;

  // 처음 부르는 대상을 앞에, 한 번 실패했던 대상은 뒤에 작게 묶는다.
  const toCall = pending.filter((target) => target.subject.phrases.length);
  const isRetry = (target: Target) => previousOf(target)?.input_hash === target.hash && previousOf(target)?.status === "failed";
  const byKey = new Map<string, Target>();
  const keyed = (list: Target[], offset: number) => list.map((target, index) => {
    const key = `s${offset + index}`;
    byKey.set(key, target);
    return { ...target.subject, key };
  });
  const fresh = toCall.filter((target) => !isRetry(target));
  const retry = toCall.filter(isRetry);
  const batches = [...fieldMappingBatches(keyed(fresh, 0)), ...fieldMappingBatches(keyed(retry, fresh.length), RETRY_LIMITS)];

  let allowed = 0;
  if (batches.length) {
    const budget = await (deps.budget ?? automationBudgetStatus)();
    allowed = budget.enabled && budget.remainingMonthlyCostUsd > FIELD_MAPPING_MONTHLY_COST_RESERVE_USD
      ? Math.min(FIELD_MAPPING_CALLS_PER_RUN, budget.remainingDailyCalls - FIELD_MAPPING_DAILY_RESERVE,
        budget.remainingMonthlyCalls - FIELD_MAPPING_MONTHLY_RESERVE) : 0;
    if (allowed <= 0) summary.budgetSkipped = true;
  }

  let done = 0;
  for (const batch of batches) {
    if (summary.calls >= allowed) break;
    if (deadline - clock() - SAVE_MARGIN_MS < CALL_TIMEOUT_MS) { summary.stoppedForTime = true; break; }
    const prompt = fieldMappingPrompt(batch);
    const targetsOf = (keys: readonly string[]) => keys.map((key) => byKey.get(key)!);
    const keys = batch.map((subject) => subject.key);
    let answer: Answer | null = null;
    let failure: string | null = null;
    try {
      summary.calls++;
      answer = await gate(Math.ceil(prompt.length), () => ask(prompt, CALL_TIMEOUT_MS));
    } catch (error) {
      if (error instanceof GeminiAutomationBlocked) { summary.calls--; summary.budgetSkipped = true; break; }
      failure = subjectFault(error);
      // 대상 탓이 아니다. 적지 않고 그친다 (다음 실행이 같은 대상을 다시 본다).
      if (!failure) { summary.deferred = true; break; }
    }
    if (answer) failure = answer.finishReason === "MAX_TOKENS" ? "FIELD_MAPPING_MAX_TOKENS"
      : answer.finishReason !== "STOP" ? "FIELD_MAPPING_INCOMPLETE" : null;
    let parsed: unknown;
    if (!failure && answer) {
      try { parsed = parseGeminiJson<unknown>(answer.text); }
      catch { failure = "FIELD_MAPPING_JSON_INVALID"; }
    }
    if (!failure && answer) {
      try {
        const { mapped, missing } = normalizeFieldMappings(parsed, batch);
        await saveMapped([...mapped].map(([key, mapping]) => ({ target: byKey.get(key)!, mapping })));
        await saveFailed(targetsOf(missing), "FIELD_MAPPING_MISSING_REF");
        summary.mapped += mapped.size;
        summary.failed += missing.length;
        for (const mapping of mapped.values()) summary.dropped += mapping.dropped;
      } catch (error) {
        if (!(error instanceof FieldMappingInvalid)) throw error;
        failure = error.code;
      }
    }
    if (failure) {
      await saveFailed(targetsOf(keys), failure);
      summary.failed += keys.length;
    }
    done += batch.length;
  }
  summary.remaining = toCall.length - done;
  return summary;
}
