import { createAdminClient } from "@/lib/supabase/admin";
import { runAttachmentTask } from "@/lib/program-review/attachment-runner";
import { analyzeProgramDeterministically, analyzePrograms, generateAfternoonContent } from "./ai";
import { collectSource, hydratePrograms } from "./collectors";
import { MORNING_REPAIR_LIMIT, morningProgramLimit } from "./config";
import { pickDistinctPrograms } from "./daily-pick";
import { pickQueueCandidates } from "./morning-queue";
import { condenseProgramSummaries } from "./condense-run";
import { generatePostDetail } from "./post-detail-run";
import { storedPostDetail, type PostDetailSource } from "./post-detail";
import { GeminiAutomationBlocked, runBudgetedGeminiAutomation } from "@/lib/gemini/automation";
import { sendOpenchatNotification } from "./push";
import type { CollectedProgram, OpenchatCronTask, OpenchatSource } from "./types";
import { kstDate, kstWeekday, normalizeText, programDetailIssue, programFingerprint, programTitleKey } from "./utils";

async function createRun(task: string) {
  const admin = createAdminClient();
  const { data, error } = await admin.from("openchat_run_logs")
    .insert({ task, status: "running" })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

async function finishRun(id: string, status: "completed" | "failed" | "skipped", summary: Record<string, unknown>, error?: string) {
  const admin = createAdminClient();
  await admin.from("openchat_run_logs").update({
    status,
    summary,
    error: error || null,
    finished_at: new Date().toISOString(),
  }).eq("id", id);
}

export async function isMorningBusinessDay(date = kstDate()) {
  const weekday = kstWeekday(new Date(`${date}T12:00:00+09:00`));
  if (weekday === 0 || weekday === 6) return false;
  const { data } = await createAdminClient().from("openchat_holidays")
    .select("holiday_date")
    .eq("holiday_date", date)
    .maybeSingle();
  return !data;
}

export async function nextBusinessDay(date: string) {
  const cursor = new Date(`${date}T12:00:00+09:00`);
  for (let attempt = 0; attempt < 14; attempt += 1) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    const candidate = kstDate(cursor);
    if (await isMorningBusinessDay(candidate)) return candidate;
  }
  throw new Error("다음 영업일을 계산하지 못했습니다.");
}

function uniqueCandidates(programs: Array<CollectedProgram & { sourcePriority: number }>) {
  const seenTitles = new Set<string>();
  return programs
    .sort((left, right) => left.sourcePriority - right.sourcePriority)
    .filter((program) => {
      const title = programTitleKey(program.title);
      if (!title || seenTitles.has(title)) return false;
      seenTitles.add(title);
      return true;
    });
}

function inferSourceKey(sourceUrl: string, relationKey?: string | null) {
  if (/k-startup\.go\.kr/i.test(sourceUrl)) return "kstartup";
  if (/bizinfo\.go\.kr/i.test(sourceUrl)) return "bizinfo";
  if (/busanstartup\.kr/i.test(sourceUrl)) return "busanstartup";
  if (/fanfandaero\.kr/i.test(sourceUrl)) return "fanfandaero";
  return relationKey || "unknown";
}

async function repairIncompleteMorningPrograms(date: string) {
  const admin = createAdminClient();
  const { data, error } = await admin.from("openchat_programs")
    .select("*, source:openchat_sources(source_key)")
    .eq("draft_for", date)
    .in("status", ["collected", "review_required", "approved", "deferred", "excluded", "ready"])
    .order("priority")
    .limit(100);
  if (error) throw new Error(error.message);

  const incomplete = (data || [])
    .filter((row) => programDetailIssue({
      applicantSummary: row.applicant_summary,
      supportSummary: row.support_summary,
      applicationMethod: row.application_method,
      applicationPeriodText: row.application_period_text,
      startsAt: row.starts_at,
      deadlineAt: row.deadline_at,
    }))
    .sort((left, right) => Number(!/k-startup\.go\.kr/i.test(left.source_url)) - Number(!/k-startup\.go\.kr/i.test(right.source_url)))
    .slice(0, MORNING_REPAIR_LIMIT);
  if (!incomplete.length) return { attempted: 0, repaired: 0, stillIncomplete: 0, excluded: 0 };

  const candidates: CollectedProgram[] = incomplete.map((row) => {
    const relation = Array.isArray(row.source) ? row.source[0] : row.source;
    return {
      sourceKey: inferSourceKey(row.source_url, relation?.source_key),
      externalId: row.external_id,
      title: normalizeText(row.title).replace(/\s*새로운\s*게시글\s*$/i, "").trim(),
      url: row.source_url,
      sourcePayload: row.raw_payload || {},
    };
  });
  const hydrated = await hydratePrograms(candidates, MORNING_REPAIR_LIMIT);
  const detailFetchFailures = hydrated.flatMap((program) => {
    const directError = program.sourcePayload?.detailFetchError;
    const readerError = program.sourcePayload?.detailReaderError;
    const message = typeof directError === "string" ? directError : typeof readerError === "string" ? readerError : null;
    return message ? [{ title: program.title, error: message }] : [];
  });
  const sourceKeys = [...new Set(hydrated.map((program) => program.sourceKey))];
  const structured = hydrated.filter((program) => (
    program.applicantSummary && program.supportSummary && program.applicationMethod
    && (program.applicationPeriodText || program.deadlineAt)
  )).length;
  const analyzed = new Array<ReturnType<typeof analyzeProgramDeterministically> | undefined>(hydrated.length);
  const aiCandidates: CollectedProgram[] = [];
  const aiIndexes: number[] = [];
  hydrated.forEach((program, index) => {
    if (program.sourceKey === "kstartup" && program.applicantSummary && program.supportSummary
      && program.applicationMethod && (program.applicationPeriodText || program.deadlineAt)) {
      analyzed[index] = analyzeProgramDeterministically(program);
    } else {
      aiCandidates.push(program);
      aiIndexes.push(index);
    }
  });
  if (aiCandidates.length) {
    const aiResults = await analyzePrograms(aiCandidates, { useGoogleSearch: true });
    aiResults.forEach((program, index) => {
      analyzed[aiIndexes[index]] = program;
    });
  }
  let repaired = 0;
  let stillIncomplete = 0;
  let excluded = 0;
  const diagnostics: Array<Record<string, unknown>> = [];

  for (let index = 0; index < incomplete.length; index += 1) {
    const existing = incomplete[index];
    const program = analyzed[index];
    if (!program) {
      stillIncomplete += 1;
      continue;
    }
    const detailIssue = programDetailIssue({
      applicantSummary: program.applicantSummary,
      supportSummary: program.supportSummary,
      applicationMethod: program.applicationMethod,
      applicationPeriodText: program.applicationPeriodText,
      startsAt: program.startsAt,
      deadlineAt: program.deadlineAt,
    });
    const deadlineValue = program.deadlineAt ? new Date(program.deadlineAt).valueOf() : null;
    const expired = deadlineValue !== null && !Number.isNaN(deadlineValue) && deadlineValue < Date.now();
    const keep = program.keep && !detailIssue && !expired;
    const restoredStatus = existing.status === "excluded" ? "review_required" : existing.status;
    const nextStatus = keep ? restoredStatus : "excluded";
    const exclusionReason = keep
      ? null
      : expired
        ? "접수 마감"
        : detailIssue
          ? `상세정보 수집 미완료: ${detailIssue}`
          : program.exclusionReason || "게시 기준 제외";
    const { error: updateError } = await admin.from("openchat_programs").update({
      title: program.title,
      applicant_summary: program.applicantSummary,
      support_summary: program.supportSummary,
      application_method: program.applicationMethod,
      application_period_text: program.applicationPeriodText,
      starts_at: program.startsAt || null,
      deadline_at: program.deadlineAt || null,
      regions: program.regions,
      categories: program.categories,
      priority: program.priority,
      status: nextStatus,
      exclusion_reason: exclusionReason,
      updated_at: new Date().toISOString(),
    }).eq("id", existing.id);
    if (updateError) throw new Error(updateError.message);
    diagnostics.push({
      title: program.title,
      sourceKey: hydrated[index]?.sourceKey,
      applicantLength: program.applicantSummary.length,
      supportLength: program.supportSummary.length,
      periodLength: program.applicationPeriodText.length,
      methodLength: program.applicationMethod.length,
      detailIssue,
      aiKeep: program.keep,
      expired,
      nextStatus,
      exclusionReason,
      readerError: hydrated[index]?.sourcePayload?.detailReaderError || null,
    });
    if (keep) repaired += 1;
    else if (detailIssue) stillIncomplete += 1;
    else excluded += 1;
  }
  return { attempted: incomplete.length, repaired, stillIncomplete, excluded, detailFetchFailures, sourceKeys, structured, diagnostics };
}

/**
 * 그날 오픈채팅에 내보낼 후보를 고릅니다. **수집은 하지 않습니다.**
 *
 * 전에는 홈페이지가 직접 게시판을 훑어서(morning-collect) 이 줄을 채웠습니다.
 * 그런데 홈페이지는 해외 서버에서 돌아서, 부산테크노파크·부산경제진흥원·
 * IP지역지식재산센터 같은 곳은 연결 자체가 되지 않습니다. 2026-11-07 에
 * 확인한 것: 뒤의 두 곳은 등록한 날부터 한 번도 성공한 적이 없고, 같은
 * 사이트를 대표님 PC 의 수집기는 1~2초 만에 읽습니다.
 *
 * 그래서 **수집은 PC 수집기 한 곳으로 모으고**, 홈페이지는 이미 들어와
 * 있는 공고 중에서 그날 치를 고르기만 합니다. 고르는 기준·하루 건수·
 * 요약 줄이기는 전과 똑같습니다 (limitDailyReviewQueue / condenseDailyPrograms).
 *
 * 수집기가 넣은 공고는 draft_for 가 비어 있습니다. 그 가운데
 *   - 마감이 남아 있고
 *   - 신청대상이 실제로 적혀 있고
 *   - 최근 CANDIDATE_DAYS 일 안에 들어온 것
 * 을 마감이 가까운 순으로 골라 그날 줄에 세웁니다. 행사·교육으로 보이는
 * 것은 뒤로 밀되 버리지는 않습니다.
 */
const CANDIDATE_DAYS = 14;

async function queueMorningPrograms(date: string) {
  const admin = createAdminClient();
  // 어제 승인받지 못해 넘어온 공고를 먼저 오늘 줄에 되돌립니다.
  const { error: carryError } = await admin.from("openchat_programs")
    .update({ status: "review_required", updated_at: new Date().toISOString() })
    .eq("draft_for", date)
    .eq("status", "deferred");
  if (carryError) throw new Error(carryError.message);
  const retired = await retireExpiredQueued();

  const limit = morningProgramLimit();
  const { count: carried, error: carriedError } = await admin.from("openchat_programs")
    .select("id", { count: "exact", head: true })
    .eq("draft_for", date)
    .eq("status", "review_required");
  if (carriedError) throw new Error(carriedError.message);

  const since = new Date(Date.now() - CANDIDATE_DAYS * 86400_000).toISOString();
  const { data: pool, error: poolError } = await admin.from("openchat_programs")
    .select("id,title,applicant_summary,deadline_at,created_at,raw_payload")
    .eq("status", "review_required")
    .is("draft_for", null)
    .gte("created_at", since)
    .order("deadline_at", { ascending: true, nullsFirst: false })
    .limit(300);
  if (poolError) throw new Error(poolError.message);

  const { picked, skippedNoApplicant, skippedNotSupport } = pickQueueCandidates(pool || [], {
    now: Date.now(), limit, carried: carried || 0,
  });
  if (picked.length) {
    const { error: queueError } = await admin.from("openchat_programs")
      .update({ draft_for: date, updated_at: new Date().toISOString() })
      .in("id", picked.map((row) => row.id));
    if (queueError) throw new Error(queueError.message);
  }

  const trimmed = await limitDailyReviewQueue(date);
  const condensed = await condenseDailyPrograms(date);
  const postDetails = await writeDailyPostDetails(date);
  return {
    pool: (pool || []).length,
    carried: carried || 0,
    queued: picked.length,
    retiredExpired: retired,
    skippedNoApplicant,
    skippedNotSupport,
    dailyLimit: trimmed,
    condensed,
    postDetails,
  };
}

async function collectMorningPrograms(date: string) {
  const admin = createAdminClient();
  const { error: carryError } = await admin.from("openchat_programs")
    .update({ status: "review_required", updated_at: new Date().toISOString() })
    .eq("draft_for", date)
    .eq("status", "deferred");
  if (carryError) throw new Error(carryError.message);
  const repair = await repairIncompleteMorningPrograms(date);
  const { data: sourceRows, error: sourceError } = await admin.from("openchat_sources")
    .select("*")
    .eq("enabled", true)
    .order("priority", { ascending: true });
  if (sourceError) throw new Error(sourceError.message);
  const sources = (sourceRows || []) as OpenchatSource[];
  const collected: Array<CollectedProgram & { sourcePriority: number }> = [];
  const failures: Array<{ source: string; error: string }> = [];

  for (let index = 0; index < sources.length; index += 4) {
    const batch = sources.slice(index, index + 4);
    const results = await Promise.allSettled(batch.map(async (source) => {
      const items = await collectSource(source);
      await admin.from("openchat_sources").update({
        last_checked_at: new Date().toISOString(),
        last_succeeded_at: new Date().toISOString(),
        last_status: "success",
        last_error: null,
        updated_at: new Date().toISOString(),
      }).eq("id", source.id);
      return { source, items };
    }));
    for (let offset = 0; offset < results.length; offset += 1) {
      const result = results[offset];
      const source = batch[offset];
      if (result.status === "fulfilled") {
        collected.push(...result.value.items.map((item) => ({ ...item, sourcePriority: source.priority })));
      } else {
        const message = result.reason instanceof Error ? result.reason.message : "수집 실패";
        failures.push({ source: source.name, error: message });
        await admin.from("openchat_sources").update({
          last_checked_at: new Date().toISOString(),
          last_status: "failed",
          last_error: message,
          updated_at: new Date().toISOString(),
        }).eq("id", source.id);
      }
    }
  }

  const candidates = uniqueCandidates(collected);
  const withFingerprints = candidates.map((program) => ({
    ...program,
    fingerprint: programFingerprint(
      program.title,
      program.url,
      program.externalId ? `${program.sourceKey}:${program.externalId}` : null,
    ),
  }));
  const fingerprints = withFingerprints.map((program) => program.fingerprint);
  const existing = new Set<string>();
  for (let index = 0; index < fingerprints.length; index += 100) {
    const { data, error } = await admin.from("openchat_programs")
      .select("fingerprint")
      .in("fingerprint", fingerprints.slice(index, index + 100));
    if (error) throw new Error(error.message);
    for (const row of data || []) existing.add(row.fingerprint);
  }
  const { data: recentTitles, error: titleError } = await admin.from("openchat_programs")
    .select("title")
    .order("created_at", { ascending: false })
    .limit(2000);
  if (titleError) throw new Error(titleError.message);
  const existingTitles = new Set((recentTitles || []).map((row) => programTitleKey(row.title)));
  const fresh = withFingerprints.filter((program) => (
    !existing.has(program.fingerprint) && !existingTitles.has(programTitleKey(program.title))
  )).slice(0, 30);
  if (!fresh.length) return { collected: collected.length, newPrograms: 0, repair, failures };

  const hydrated = await hydratePrograms(fresh, 30);
  const analysis = await analyzePrograms(hydrated);
  const sourceByKey = new Map(sources.map((source) => [source.source_key, source]));
  const now = Date.now();
  const rows = analysis.map((program) => {
    const original = fresh.find((item) => item.sourceKey === program.sourceKey
      && (item.externalId || item.url) === (program.externalId || program.url));
    const deadlineValue = program.deadlineAt ? new Date(program.deadlineAt).valueOf() : null;
    const expired = deadlineValue !== null && !Number.isNaN(deadlineValue) && deadlineValue < now;
    const detailIssue = programDetailIssue({
      applicantSummary: program.applicantSummary,
      supportSummary: program.supportSummary,
      applicationMethod: program.applicationMethod,
      applicationPeriodText: program.applicationPeriodText,
      startsAt: program.startsAt,
      deadlineAt: program.deadlineAt,
    });
    const keep = program.keep && !expired && !detailIssue;
    return {
      source_id: sourceByKey.get(program.sourceKey)?.id || null,
      external_id: program.externalId || null,
      fingerprint: original?.fingerprint || programFingerprint(program.title, program.url),
      title: program.title,
      applicant_summary: program.applicantSummary,
      support_summary: program.supportSummary,
      application_method: program.applicationMethod,
      application_period_text: program.applicationPeriodText,
      source_url: program.url,
      starts_at: program.startsAt || null,
      deadline_at: program.deadlineAt || null,
      regions: program.regions,
      categories: program.categories,
      status: keep ? "review_required" : "excluded",
      priority: program.priority,
      draft_for: keep || detailIssue ? date : null,
      exclusion_reason: keep ? null : (expired ? "접수 마감" : detailIssue ? `상세정보 수집 미완료: ${detailIssue}` : program.exclusionReason || "게시 기준 제외"),
      raw_payload: original?.sourcePayload || {},
      updated_at: new Date().toISOString(),
    };
  });
  const { error: insertError } = await admin.from("openchat_programs")
    .upsert(rows, { onConflict: "fingerprint", ignoreDuplicates: true });
  if (insertError) throw new Error(insertError.message);
  const trimmed = await limitDailyReviewQueue(date);
  const condensed = await condenseDailyPrograms(date);
  return {
    collected: collected.length,
    dailyLimit: trimmed,
    condensed,
    newPrograms: rows.filter((row) => row.status === "review_required").length,
    excluded: rows.filter((row) => row.status === "excluded").length,
    incomplete: rows.filter((row) => row.exclusion_reason?.startsWith("상세정보 수집 미완료")).length,
    repair,
    failures,
  };
}

/**
 * 그날 검토할 공고를 정한 수만큼만 남깁니다.
 *
 * 수집된 것을 모두 올리면 하루에 열 건이 넘게 쌓이고,
 * 같은 사업의 지역·회차만 다른 공고가 어제와 나란히 올라옵니다.
 * 그래서 최근에 내보낸 것과 겹치지 않는 쪽을 먼저 고르고,
 * 남는 것은 버리지 않고 다음 영업일 후보로 넘깁니다.
 */
async function limitDailyReviewQueue(date: string) {
  const admin = createAdminClient();
  const limit = morningProgramLimit();
  const { data: todays, error } = await admin.from("openchat_programs")
    .select("id,title,categories")
    .eq("draft_for", date)
    .eq("status", "review_required")
    .order("priority")
    .order("deadline_at");
  if (error) throw new Error(error.message);
  const candidates = todays || [];
  if (candidates.length <= limit) return { kept: candidates.length, deferred: 0 };

  // 최근에 내보낸 공고와 견줍니다. 어제 것과 판박이인 공고를 걸러 내는 자리입니다.
  const since = new Date(`${date}T12:00:00+09:00`);
  since.setUTCDate(since.getUTCDate() - 14);
  const { data: recent, error: recentError } = await admin.from("openchat_programs")
    .select("title,categories")
    .in("status", ["ready", "published", "approved"])
    .gte("draft_for", kstDate(since))
    .lt("draft_for", date)
    .limit(200);
  if (recentError) throw new Error(recentError.message);

  const decision = pickDistinctPrograms({
    candidates: candidates.map((row) => ({
      id: row.id,
      title: row.title,
      categories: row.categories,
    })),
    recent: recent || [],
    limit,
  });
  if (!decision.deferred.length) return { kept: decision.picked.length, deferred: 0 };

  const carryDate = await nextBusinessDay(date);
  const { error: deferError } = await admin.from("openchat_programs")
    .update({ status: "deferred", draft_for: carryDate, updated_at: new Date().toISOString() })
    .in("id", decision.deferred);
  if (deferError) throw new Error(deferError.message);
  return { kept: decision.picked.length, deferred: decision.deferred.length, carryDate };
}

/**
 * 그날 내보낼 공고의 요약을 한 줄로 줄입니다.
 *
 * 수집한 원문은 기호와 단서가 겹겹이 붙어 그대로는 읽기 어렵습니다.
 * 다섯 건을 한 번에 묶어 한 번만 부르므로 지출에 주는 부담이 작습니다.
 * 상한에 걸리거나 실패하면 원문 요약을 그대로 둡니다. 게시가 멈추면 안 됩니다.
 */
async function condenseDailyPrograms(date: string) {
  if (process.env.OPENCHAT_CONDENSE === "false") return { condensed: 0 };
  const admin = createAdminClient();
  const { data: todays, error } = await admin.from("openchat_programs")
    .select("id,title,applicant_summary,support_summary,raw_payload")
    .eq("draft_for", date)
    .in("status", ["review_required", "approved"])
    .order("priority")
    .limit(morningProgramLimit());
  if (error) throw new Error(error.message);
  // 이미 줄인 공고는 다시 부르지 않습니다. 표시는 기존 raw_payload 에 남깁니다.
  const targets = (todays || []).filter((row) => !(row.raw_payload || {}).condensedAt);
  if (!targets.length) return { condensed: 0 };

  try {
    const rows = await runBudgetedGeminiAutomation({
      operation: "openchat-morning-condense",
      actor: "cron",
      plannedCalls: 1,
    }, () => condenseProgramSummaries(targets.map((row) => ({
      id: row.id,
      title: row.title,
      applicantSummary: row.applicant_summary || "",
      supportSummary: row.support_summary || "",
    }))));
    const now = new Date().toISOString();
    for (const row of rows) {
      const original = targets.find((item) => item.id === row.id);
      if (!original) continue;
      const { error: updateError } = await admin.from("openchat_programs").update({
        applicant_summary: row.target || original.applicant_summary,
        support_summary: row.support || original.support_summary,
        raw_payload: { ...(original.raw_payload || {}), condensedAt: now },
        updated_at: now,
      }).eq("id", row.id);
      if (updateError) throw new Error(updateError.message);
    }
    return { condensed: rows.length };
  } catch (error) {
    // 줄이지 못했을 뿐입니다. 원문 요약으로 그대로 내보냅니다.
    const blocked = error instanceof GeminiAutomationBlocked;
    return {
      condensed: 0,
      skipped: blocked ? "지출 상한" : (error instanceof Error ? error.message : "요약 압축 실패"),
    };
  }
}

/**
 * 줄에 서 있거나 이월된 공고 중 마감이 지난 것을 내려놓습니다.
 *
 * 2026-12-28 이월 배포글 5건이 모두 12/1~12/18 마감이었습니다.
 * 이월할 때 마감을 다시 보지 않아, 지난 공고가 날마다 다음 날로 넘어갔습니다.
 * 마감이 지난 공고는 공고 매칭에서도 이미 빠지므로 '접수 마감' 으로 둡니다.
 */
async function retireExpiredQueued() {
  // 이월된 공고는 draft_for 가 다음 영업일이라, 날짜로 좁히지 않고 줄에 선 것 전부를 봅니다.
  const { data, error } = await createAdminClient().from("openchat_programs")
    .update({ status: "excluded", exclusion_reason: "접수 마감", updated_at: new Date().toISOString() })
    .not("draft_for", "is", null)
    .in("status", ["collected", "review_required", "deferred"])
    .lt("deadline_at", new Date().toISOString())
    .select("id");
  if (error) throw new Error(error.message);
  return data?.length || 0;
}

/** 한 번에 상세 안내를 만들 공고 수. 줄에 선 다섯 건과 이월분 몇 건이면 넉넉합니다. */
const POST_DETAIL_DAILY_LIMIT = 8;

/**
 * 그날 줄에 선 공고마다 담당자 글 모양의 상세 안내를 만들어 raw_payload.postDetail 에 둡니다.
 *
 * 공고 매칭이 모아 둔 공고 본문·첨부 글자를 읽힙니다. 이미 만든 공고는 다시 부르지 않습니다.
 * 상한에 걸리거나 실패해도 게시는 멈추지 않습니다 — 그 공고만 짧은 모양으로 나갑니다.
 */
async function writeDailyPostDetails(date: string) {
  if (process.env.OPENCHAT_POST_DETAIL === "false") return { written: 0, skipped: "꺼 둠" };
  const admin = createAdminClient();
  const { data: todays, error } = await admin.from("openchat_programs")
    .select("id,title,source_url,deadline_at,regions,raw_payload")
    .eq("draft_for", date)
    .in("status", ["review_required", "approved"])
    .order("priority")
    .order("deadline_at")
    .limit(POST_DETAIL_DAILY_LIMIT);
  if (error) throw new Error(error.message);
  const targets = (todays || []).filter((row) => !storedPostDetail(row.raw_payload));
  if (!targets.length) return { written: 0 };

  const sources: Array<{ row: (typeof targets)[number]; source: PostDetailSource }> = [];
  for (const row of targets) {
    const [{ data: discovery }, { data: attachments }, { data: requirement }] = await Promise.all([
      admin.from("openchat_program_attachment_discovery").select("detail_text").eq("program_id", row.id).maybeSingle(),
      admin.from("openchat_program_attachments").select("file_name,text_content,text_status")
        .eq("program_id", row.id).eq("text_status", "extracted").order("id"),
      admin.from("openchat_program_requirements").select("requirements").eq("program_id", row.id).maybeSingle(),
    ]);
    const texts = [
      { label: "공고 본문", text: String(discovery?.detail_text || "") },
      ...(attachments || []).map((item) => ({ label: `첨부 ${item.file_name || ""}`.trim(), text: String(item.text_content || "") })),
    ].filter((item) => item.text.trim());
    if (!texts.length) continue;
    sources.push({
      row,
      source: {
        title: row.title,
        sourceUrl: row.source_url,
        deadlineAt: row.deadline_at,
        regions: row.regions,
        requirements: (requirement?.requirements as Record<string, unknown> | null) || null,
        texts,
      },
    });
  }
  if (!sources.length) return { written: 0, noSource: targets.length };

  try {
    const results = await runBudgetedGeminiAutomation({
      operation: "openchat-morning-post-detail",
      actor: "cron",
      plannedCalls: sources.length,
      estimatedInputTokens: 30_000 * sources.length,
      estimatedOutputTokens: 3_000 * sources.length,
    }, () => Promise.allSettled(sources.map(({ source }) => generatePostDetail(source))));
    let written = 0;
    const failures: string[] = [];
    for (let index = 0; index < results.length; index += 1) {
      const result = results[index];
      const { row } = sources[index];
      if (result.status !== "fulfilled" || !result.value) {
        failures.push(row.title.slice(0, 40));
        continue;
      }
      const { error: updateError } = await admin.from("openchat_programs").update({
        raw_payload: { ...(row.raw_payload || {}), postDetail: result.value },
        updated_at: new Date().toISOString(),
      }).eq("id", row.id);
      if (updateError) throw new Error(updateError.message);
      written += 1;
    }
    return { written, failed: failures.length, noSource: targets.length - sources.length };
  } catch (error) {
    const blocked = error instanceof GeminiAutomationBlocked;
    return {
      written: 0,
      skipped: blocked ? "지출 상한" : (error instanceof Error ? error.message : "상세 안내 실패"),
    };
  }
}

async function finalizeMorningCutoff(date: string) {
  const admin = createAdminClient();
  await retireExpiredQueued();
  const carryDate = await nextBusinessDay(date);
  const { data, error } = await admin.from("openchat_programs")
    .update({ status: "deferred", draft_for: carryDate, updated_at: new Date().toISOString() })
    .eq("draft_for", date)
    .in("status", ["collected", "review_required"])
    .select("id");
  if (error) throw new Error(error.message);
  return { deferred: data?.length || 0, carryDate };
}

async function makeMorningReady(date: string) {
  const admin = createAdminClient();
  const { data: approved, error: approvedError } = await admin.from("openchat_programs")
    .select("id")
    .eq("draft_for", date)
    .eq("status", "approved")
    .order("priority")
    .order("deadline_at")
    .limit(morningProgramLimit());
  if (approvedError) throw new Error(approvedError.message);
  const ids = (approved || []).map((row) => row.id);
  if (ids.length) {
    const { error } = await admin.from("openchat_programs").update({
      status: "ready",
      ready_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }).in("id", ids);
    if (error) throw new Error(error.message);
  }
  return { ready: ids.length };
}

async function generateAfternoonDraft(date: string, options: { excludeTitles?: string[] } = {}) {
  const admin = createAdminClient();
  const excludeTitles = options.excludeTitles || [];
  const { data: existing } = await admin.from("openchat_content_drafts")
    .select("id,status")
    .eq("content_date", date)
    .maybeSingle();
  if (existing) return { created: false, existing };
  const lookback = new Date(`${date}T12:00:00+09:00`);
  lookback.setUTCDate(lookback.getUTCDate() - 365);
  const { data: history, error } = await admin.from("openchat_content_history")
    .select("id,published_on,title,summary,keywords")
    .gte("published_on", kstDate(lookback))
    .order("published_on", { ascending: false });
  if (error) throw new Error(error.message);
  // 게시까지 간 글만 기록에 남습니다. 승인 전에 멈춘 초안도 "이미 쓴 주제"로
  // 봐야 같은 글이 다시 올라오지 않습니다.
  const { data: recentDrafts } = await admin.from("openchat_content_drafts")
    .select("title,content_date")
    .gte("content_date", kstDate(lookback))
    .order("content_date", { ascending: false })
    .limit(400);
  const usage = [
    ...(history || []).map((item) => ({ title: item.title, usedOn: item.published_on })),
    ...(recentDrafts || []).map((item) => ({ title: item.title, usedOn: item.content_date })),
  ];
  const generated = await generateAfternoonContent({
    date,
    weekday: kstWeekday(new Date(`${date}T12:00:00+09:00`)),
    history: history || [],
    usage,
    excludeTitles,
  });
  const status = generated.similarity.duplicate ? "on_hold" : "review_required";
  const { data, error: insertError } = await admin.from("openchat_content_drafts").insert({
    content_date: date,
    weekday_theme: generated.theme,
    title: generated.title,
    body: generated.body,
    reference_urls: generated.referenceUrls,
    keywords: generated.keywords,
    similarity_score: generated.similarity.score,
    similar_history_ids: generated.similarity.matches.map((match) => match.id),
    status,
    review_note: status === "on_hold"
      ? `과거 콘텐츠와 중복 위험 ${generated.similarity.score}점: ${generated.similarity.matches[0]?.title || "유사 주제"}`
      : null,
    metadata: {
      generationReason: generated.reason,
      similarityMatches: generated.similarity.matches,
      generatedAt: new Date().toISOString(),
      topicId: generated.topicId,
      topicScope: generated.topicScope,
      rejectedTitles: excludeTitles,
    },
  }).select().single();
  if (insertError) throw new Error(insertError.message);
  return { created: true, draft: data };
}

/** 「다른 주제」 — 오늘 초안을 버리고, 버린 제목을 빼고 다시 만듭니다. */
const REPLACEABLE_CONTENT_STATUSES = ["topic_candidate", "review_required", "deferred", "on_hold"];

export async function replaceAfternoonDraft(date: string) {
  const admin = createAdminClient();
  const { data: current, error: readError } = await admin.from("openchat_content_drafts")
    .select("id,title,status,metadata")
    .eq("content_date", date)
    .maybeSingle();
  if (readError) throw new Error(readError.message);
  if (!current) throw new Error("오늘 초안이 없습니다. 먼저 초안을 만들어 주세요.");
  if (!REPLACEABLE_CONTENT_STATUSES.includes(current.status)) {
    throw new Error("승인했거나 게시한 초안은 다른 주제로 바꿀 수 없습니다.");
  }
  const previous = Array.isArray((current.metadata as { rejectedTitles?: unknown })?.rejectedTitles)
    ? ((current.metadata as { rejectedTitles: unknown[] }).rejectedTitles).map(String)
    : [];
  const excludeTitles = [...new Set([...previous, current.title].filter(Boolean))];
  const { data: removed, error: deleteError } = await admin.from("openchat_content_drafts")
    .delete()
    .eq("id", current.id)
    .in("status", REPLACEABLE_CONTENT_STATUSES)
    .select("id");
  if (deleteError) throw new Error(deleteError.message);
  // 읽은 뒤 승인·게시로 바뀌었다면 지워지지 않습니다. 그대로 두고 알립니다.
  if (!removed?.length) throw new Error("초안 상태가 바뀌어 다른 주제로 바꾸지 못했습니다. 화면을 새로 고쳐 주세요.");
  const result = await generateAfternoonDraft(date, { excludeTitles });
  return { ...result, replacedTitle: current.title, excludedCount: excludeTitles.length };
}

async function finalizeAfternoonCutoff(date: string) {
  const { data, error } = await createAdminClient().from("openchat_content_drafts")
    .update({ status: "deferred", updated_at: new Date().toISOString() })
    .eq("content_date", date)
    .in("status", ["topic_candidate", "review_required", "on_hold"])
    .select("id");
  if (error) throw new Error(error.message);
  return { deferred: data?.length || 0 };
}

async function makeAfternoonReady(date: string) {
  const { data, error } = await createAdminClient().from("openchat_content_drafts")
    .update({ status: "ready", ready_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("content_date", date)
    .eq("status", "approved")
    .select("id");
  if (error) throw new Error(error.message);
  return { ready: data?.length || 0 };
}

export async function executeOpenchatTask(task: OpenchatCronTask, requestedDate?: string) {
  if (task === "attachments") return runAttachmentTask();
  const date = requestedDate || kstDate();
  const runId = await createRun(task);
  try {
    const morningTask = task.startsWith("morning-");
    if (morningTask && !(await isMorningBusinessDay(date))) {
      const summary = { date, reason: "주말 또는 공휴일" };
      await finishRun(runId, "skipped", summary);
      return { task, status: "skipped", ...summary };
    }
    let summary: Record<string, unknown>;
    switch (task) {
      case "morning-repair":
        summary = await repairIncompleteMorningPrograms(date);
        break;
      case "morning-collect":
        summary = await collectMorningPrograms(date);
        break;
      case "morning-queue":
        summary = await queueMorningPrograms(date);
        break;
      case "morning-draft-notify": {
        const { count, error } = await createAdminClient().from("openchat_programs")
          .select("id", { count: "exact", head: true })
          .eq("draft_for", date)
          .eq("status", "review_required");
        if (error) throw new Error(error.message);
        summary = { reviewRequired: count || 0 };
        break;
      }
      case "morning-approval-reminder": {
        const { count, error } = await createAdminClient().from("openchat_programs")
          .select("id", { count: "exact", head: true })
          .eq("draft_for", date)
          .eq("status", "review_required");
        if (error) throw new Error(error.message);
        summary = { reviewRequired: count || 0, cutoffAt: "10:15" };
        break;
      }
      case "morning-cutoff":
        summary = await finalizeMorningCutoff(date);
        break;
      case "morning-ready":
        summary = await makeMorningReady(date);
        break;
      case "afternoon-draft":
        summary = await generateAfternoonDraft(date);
        break;
      case "afternoon-cutoff":
        summary = await finalizeAfternoonCutoff(date);
        break;
      case "afternoon-ready":
        summary = await makeAfternoonReady(date);
        break;
      default:
        throw new Error(`지원하지 않는 작업: ${String(task)}`);
    }
    const push = await sendOpenchatNotification(task, summary);
    summary = { ...summary, push };
    await finishRun(runId, "completed", { date, ...summary });
    return { task, status: "completed", date, ...summary };
  } catch (error) {
    const message = error instanceof Error ? error.message : "작업 실패";
    await finishRun(runId, "failed", { date }, message);
    throw error;
  }
}
