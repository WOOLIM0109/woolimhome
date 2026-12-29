"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Clipboard, ExternalLink, LoaderCircle, Play, RefreshCw, Save } from "lucide-react";
import { CONTENT_STATUS_LABELS, MORNING_PROGRAM_LIMIT, PROGRAM_STATUS_LABELS } from "@/lib/openchat/config";
import { formatAfternoonPost, formatMorningPost } from "@/lib/openchat/post-format";
import type { OpenchatContentDraft, OpenchatProgram, OpenchatSource } from "@/lib/openchat/types";
import OpenchatPushControl from "./OpenchatPushControl";

type Tab = "morning" | "afternoon" | "sources";
type SourcePayload = {
  sources: OpenchatSource[];
  runs: Array<{
    id: string;
    task: string;
    status: string;
    started_at: string;
    error?: string | null;
    summary?: Record<string, unknown> | null;
  }>;
};

function todayKst() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
}

function initialWorkDate() {
  if (typeof window !== "undefined") {
    const requested = new URLSearchParams(window.location.search).get("date");
    if (requested && /^20\d{2}-\d{2}-\d{2}$/.test(requested)) return requested;
  }
  return todayKst();
}

function statusClass(status: string) {
  if (["approved", "ready", "published"].includes(status)) return "bg-emerald-50 text-emerald-800";
  if (["excluded", "on_hold"].includes(status)) return "bg-red-50 text-red-800";
  if (status === "deferred") return "bg-stone-100 text-stone-700";
  return "bg-amber-50 text-amber-900";
}

export default function OpenchatOperations() {
  const [tab, setTab] = useState<Tab>("morning");
  const [date, setDate] = useState(initialWorkDate);
  const [programs, setPrograms] = useState<OpenchatProgram[]>([]);
  const [deferredPrograms, setDeferredPrograms] = useState<OpenchatProgram[]>([]);
  const [draft, setDraft] = useState<OpenchatContentDraft | null>(null);
  const [sources, setSources] = useState<SourcePayload>({ sources: [], runs: [] });
  const [loading, setLoading] = useState(true);
  const [editingAfternoon, setEditingAfternoon] = useState(false);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [programResponse, deferredResponse, contentResponse, sourceResponse] = await Promise.all([
        fetch(`/api/admin/openchat/programs?date=${date}`, { cache: "no-store" }),
        fetch("/api/admin/openchat/programs?deferredOnly=true", { cache: "no-store" }),
        fetch(`/api/admin/openchat/content?date=${date}`, { cache: "no-store" }),
        fetch("/api/admin/openchat/sources", { cache: "no-store" }),
      ]);
      const [programData, deferredData, contentData, sourceData] = await Promise.all([
        programResponse.json(), deferredResponse.json(), contentResponse.json(), sourceResponse.json(),
      ]);
      if (!programResponse.ok) throw new Error(programData.error || "공고를 불러오지 못했습니다.");
      if (!deferredResponse.ok) throw new Error(deferredData.error || "이월 공고를 불러오지 못했습니다.");
      if (!contentResponse.ok) throw new Error(contentData.error || "콘텐츠를 불러오지 못했습니다.");
      if (!sourceResponse.ok) throw new Error(sourceData.error || "출처 현황을 불러오지 못했습니다.");
      setPrograms(programData);
      setDeferredPrograms(deferredData);
      setDraft(contentData);
      setEditingAfternoon(false);
      setSources(sourceData);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "데이터를 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, [date]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const selectedPrograms = useMemo(() => programs
    .filter((program) => program.status === "approved" || program.status === "ready")
    .sort((left, right) => left.priority - right.priority)
    .slice(0, MORNING_PROGRAM_LIMIT), [programs]);

  const reviewPrograms = useMemo(() => programs
    .filter((program) => !["deferred", "excluded"].includes(program.status))
    .sort((left, right) => left.priority - right.priority)
    .slice(0, MORNING_PROGRAM_LIMIT), [programs]);

  const deferredPostPrograms = useMemo(() => [...deferredPrograms]
    .sort((left, right) => left.priority - right.priority)
    .slice(0, MORNING_PROGRAM_LIMIT), [deferredPrograms]);
  const deferredPostDate = deferredPostPrograms[0]?.draft_for || date;

  const cutoffRun = useMemo(() => sources.runs.find((run) => (
    run.task === "morning-cutoff" && run.summary?.date === date
  )), [date, sources.runs]);
  const cutoffDeferred = Number(cutoffRun?.summary?.deferred || 0);
  const cutoffCarryDate = typeof cutoffRun?.summary?.carryDate === "string"
    ? cutoffRun.summary.carryDate
    : null;

  /**
   * 오후 초안은 하루 한 건만 만듭니다. 이미 있으면 서버가 created:false 를
   * 돌려주는데, 예전에는 화면이 그래도 "완료"라고 적어 버튼이 안 먹는 것처럼
   * 보였습니다.
   */
  function afternoonDraftMessage(task: string, data: Record<string, unknown>) {
    if (task !== "afternoon-draft") return "작업이 완료되었습니다.";
    if (data.created === false) {
      return "오늘 초안이 이미 있습니다. 주제를 바꾸려면 「다른 주제」를 누르세요.";
    }
    const draftTitle = (data.draft as { title?: string } | undefined)?.title;
    return draftTitle ? `오늘 초안을 만들었습니다: ${draftTitle}` : "작업이 완료되었습니다.";
  }

  async function run(task: string) {
    setBusy(task);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/openchat/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ task, date }),
      });
      const responseText = await response.text();
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(responseText) as Record<string, unknown>;
      } catch {
        throw new Error(response.ok
          ? "작업 응답을 읽지 못했습니다. 잠시 후 다시 시도해 주세요."
          : "작업 시간이 초과되었습니다. 한 번 더 실행하면 다음 공고부터 이어서 복구합니다.");
      }
      if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "작업을 실행하지 못했습니다.");
      const repair = (task === "morning-repair" ? data : data.repair) as { attempted?: number; repaired?: number; stillIncomplete?: number; excluded?: number; detailFetchFailures?: unknown[]; sourceKeys?: string[]; structured?: number } | undefined;
      setMessage(["morning-collect", "morning-repair"].includes(task) && repair?.attempted
        ? `누락 공고 ${repair.attempted}건을 다시 확인해 ${repair.repaired || 0}건을 복구했습니다. 구조화 추출 ${repair.structured || 0}건 · 수집처 ${repair.sourceKeys?.join(", ") || "미확인"}. 핵심정보 부족 ${repair.stillIncomplete || 0}건, 지역·기준 제외 ${repair.excluded || 0}건은 게시 후보에서 제외했습니다.${repair.detailFetchFailures?.length ? ` 원문 접속 실패 ${repair.detailFetchFailures.length}건.` : ""}`
        : afternoonDraftMessage(task, data));
      await load();
    } catch (runError) {
      setError(runError instanceof Error ? runError.message : "작업 실행 실패");
    } finally {
      setBusy("");
    }
  }

  async function saveProgram(program: OpenchatProgram, status?: OpenchatProgram["status"]) {
    if (status === "approved" && program.draft_for === date && selectedPrograms.length >= MORNING_PROGRAM_LIMIT && program.status !== "approved") {
      setError(`하루 승인 상한은 ${MORNING_PROGRAM_LIMIT}건입니다.`);
      return;
    }
    setBusy(program.id);
    const response = await fetch("/api/admin/openchat/programs", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...program, status: status || program.status }),
    });
    const data = await response.json();
    if (!response.ok) setError(data.error || "공고를 저장하지 못했습니다.");
    else {
      setPrograms((current) => {
        const remaining = current.filter((item) => item.id !== program.id);
        return data.draft_for === date && data.status !== "excluded" ? [...remaining, data] : remaining;
      });
      setDeferredPrograms((current) => {
        const remaining = current.filter((item) => item.id !== program.id);
        return data.status === "deferred" ? [...remaining, data] : remaining;
      });
    }
    setBusy("");
  }

  async function approveAllPrograms() {
    const pendingPrograms = reviewPrograms.filter((program) => !["approved", "ready", "published"].includes(program.status));
    if (!pendingPrograms.length) {
      setMessage("모든 검토 후보가 이미 승인되었습니다.");
      return;
    }
    if (selectedPrograms.length + pendingPrograms.length > MORNING_PROGRAM_LIMIT) {
      setError(`하루 승인 상한은 ${MORNING_PROGRAM_LIMIT}건입니다.`);
      return;
    }

    setBusy("approve-all-programs");
    setError("");
    setMessage("");
    try {
      const approvedPrograms = await Promise.all(pendingPrograms.map(async (program) => {
        const response = await fetch("/api/admin/openchat/programs", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...program, status: "approved" }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(`${program.title}: ${data.error || "승인하지 못했습니다."}`);
        return data as OpenchatProgram;
      }));
      const approvedById = new Map(approvedPrograms.map((program) => [program.id, program]));
      setPrograms((current) => current.map((program) => approvedById.get(program.id) || program));
      setMessage(`지원사업 ${approvedPrograms.length}건을 전체 승인했습니다.`);
    } catch (approveError) {
      setError(approveError instanceof Error ? approveError.message : "전체 승인에 실패했습니다.");
      await load();
    } finally {
      setBusy("");
    }
  }

  async function publishDeferredPost() {
    if (!deferredPostPrograms.length) return;
    if (!window.confirm(`현재 이월 배포글 ${deferredPostPrograms.length}건을 게시 완료로 처리할까요?`)) return;
    setBusy("publish-deferred-post");
    setError("");
    setMessage("");
    try {
      const publishedPrograms = await Promise.all(deferredPostPrograms.map(async (program) => {
        const response = await fetch("/api/admin/openchat/programs", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...program, status: "published" }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(`${program.title}: ${data.error || "게시 완료로 처리하지 못했습니다."}`);
        return data as OpenchatProgram;
      }));
      const publishedIds = new Set(publishedPrograms.map((program) => program.id));
      setDeferredPrograms((current) => current.filter((program) => !publishedIds.has(program.id)));
      setPrograms((current) => current.map((program) => (
        publishedIds.has(program.id)
          ? publishedPrograms.find((published) => published.id === program.id) || program
          : program
      )));
      setMessage(`이월 배포글 ${publishedPrograms.length}건을 게시 완료로 처리했습니다.`);
    } catch (publishError) {
      setError(publishError instanceof Error ? publishError.message : "이월 배포글을 게시 완료로 처리하지 못했습니다.");
      await load();
    } finally {
      setBusy("");
    }
  }

  async function saveDraft(status?: OpenchatContentDraft["status"]) {
    if (!draft) return;
    setBusy(draft.id);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/openchat/content", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...draft, status: status || draft.status }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "콘텐츠를 저장하지 못했습니다.");
      setDraft(data);
      if (!status) setEditingAfternoon(false);
      setMessage(status === "approved"
        ? "오후 콘텐츠를 승인했습니다. 오후 6시에 게시 준비 상태로 전환됩니다."
        : status === "deferred"
          ? "오늘 게시 대상에서 제외했습니다."
          : status === "published"
            ? "게시 완료 상태로 변경했습니다."
            : "오후 콘텐츠 수정사항을 저장했습니다.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "콘텐츠를 저장하지 못했습니다.");
    } finally {
      setBusy("");
    }
  }

  async function replaceDraft() {
    if (!draft || !window.confirm("현재 초안을 삭제하고 과거 글과 겹치지 않는 다른 주제로 다시 만들까요?")) return;
    setBusy("replace-afternoon");
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/openchat/content/replace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "다른 주제를 만들지 못했습니다.");
      setEditingAfternoon(false);
      setDraft(null);
      const nextTitle = (result?.draft as { title?: string } | undefined)?.title;
      setMessage(nextTitle ? `다른 주제로 바꿨습니다: ${nextTitle}` : "다른 주제로 바꿨습니다.");
      await load();
    } catch (replaceError) {
      setError(replaceError instanceof Error ? replaceError.message : "다른 주제를 만들지 못했습니다.");
    } finally {
      setBusy("");
    }
  }

  async function copy(text: string) {
    await navigator.clipboard.writeText(text);
    setMessage("카카오톡 게시문을 클립보드에 복사했습니다.");
  }

  async function toggleSource(source: OpenchatSource) {
    const response = await fetch("/api/admin/openchat/sources", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: source.id, enabled: !source.enabled }),
    });
    if (!response.ok) {
      const data = await response.json();
      setError(data.error || "출처 설정을 저장하지 못했습니다.");
      return;
    }
    await load();
  }

  return (
    <div className="mt-8">
      <section className="grid gap-4 lg:grid-cols-[1fr_auto] lg:items-end">
        <div className="flex flex-wrap gap-2">
          {(["morning", "afternoon", "sources"] as Tab[]).map((value) => (
            <button key={value} onClick={() => setTab(value)} className={`rounded-xl px-4 py-3 text-sm font-bold ${tab === value ? "bg-[#262626] text-white" : "border border-[var(--line)] bg-white"}`}>
              {value === "morning" ? "오전 지원사업" : value === "afternoon" ? "오후 콘텐츠" : "수집 현황"}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs font-bold text-[var(--muted)]">작업일<input type="date" value={date} onChange={(event) => setDate(event.target.value)} className="input mt-1 block" /></label>
          <button onClick={() => void load()} className="inline-flex items-center gap-2 rounded-xl border border-[var(--line)] bg-white px-4 py-3 text-sm font-bold"><RefreshCw size={16} /> 새로고침</button>
        </div>
      </section>

      <section className="mt-5 rounded-2xl border border-[var(--line)] bg-white p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div><p className="font-bold">정시 브라우저 알림</p><p className="mt-1 text-sm text-[var(--muted)]">초안 등록, 승인 마감, 게시 준비 시각에 알림을 받습니다.</p></div>
          <OpenchatPushControl />
        </div>
      </section>

      {message && <p className="mt-5 rounded-xl bg-emerald-50 p-4 text-sm font-bold text-emerald-800">{message}</p>}
      {error && <p className="mt-5 rounded-xl bg-red-50 p-4 text-sm font-bold text-red-700">{error}</p>}
      {loading ? <p className="mt-8 text-sm text-[var(--muted)]">자료를 불러오고 있습니다.</p> : null}

      {!loading && tab === "morning" && (
        <section className="mt-6">
          <div className="flex flex-col gap-4 rounded-2xl border border-orange-200 bg-orange-50 p-5 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="text-xl font-bold">오전 공고 검토</h2>
              <p className="mt-1 text-sm text-orange-900/80">승인 {selectedPrograms.length}/{MORNING_PROGRAM_LIMIT}건 · 검토 후보 {reviewPrograms.length}건 · 오전 10:15 미승인 공고는 다음 영업일로 이월</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {/* ★ '누락만 복구' 버튼도 치웠습니다 (2026-11-08). 위와 같은 까닭입니다 —
                  이 버튼도 홈페이지가 직접 게시판을 훑어 상세를 다시 가져왔습니다.
                  상세·첨부·요건은 PC 수집기가 밤마다 보냅니다. */}
              <button onClick={() => void run("morning-queue")} disabled={Boolean(busy)} className="inline-flex items-center gap-2 rounded-xl bg-orange-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-60"><Play size={16} /> 오늘 공고 줄 세우기</button>
              <button onClick={() => void copy(formatMorningPost(selectedPrograms, date))} disabled={!selectedPrograms.length} className="inline-flex items-center gap-2 rounded-xl border border-orange-300 bg-white px-4 py-3 text-sm font-bold disabled:opacity-50"><Clipboard size={16} /> 게시문 복사</button>
            </div>
          </div>
          {cutoffDeferred > 0 && (
            <div className="mt-5 rounded-2xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-950">
              <p className="font-bold">수집 오류가 아닙니다 · 승인 마감으로 {cutoffDeferred}건 이월</p>
              <p className="mt-2 leading-6">
                {date}에 수집된 검토 후보 {cutoffDeferred}건이 오전 10:15까지 승인되지 않아
                {cutoffCarryDate ? ` ${cutoffCarryDate}로` : " 다음 영업일로"} 이월되었습니다.
                다음 영업일 오전 8시 수집 때 다시 검토 후보로 전환됩니다.
              </p>
            </div>
          )}
          {deferredPrograms.length > 0 && cutoffDeferred === 0 && (
            <div className="mt-5 rounded-2xl border border-stone-300 bg-stone-50 p-5 text-sm text-stone-800">
              <p className="font-bold">전체 이월 대기 공고 {deferredPrograms.length}건</p>
              <p className="mt-2">아래 이월 공고 목록에서 내용과 검토 예정일을 확인할 수 있습니다.</p>
            </div>
          )}
          <details className="mt-5 rounded-2xl border border-stone-300 bg-white p-5">
            <summary className="cursor-pointer font-bold text-stone-900">
              이월된 오전 배포글 보기 · {deferredPostPrograms.length}건 (이월 후보 {deferredPrograms.length}건 중) · 상담 문구 포함
            </summary>
            {deferredPostPrograms.length === 0 ? (
              <p className="mt-4 rounded-xl bg-stone-50 p-5 text-sm text-stone-600">현재 이월된 오전 배포글이 없습니다.</p>
            ) : (
              <>
                <pre className="mt-5 max-h-[720px] overflow-auto whitespace-pre-wrap rounded-xl bg-[#f7f7f7] p-5 text-sm leading-7">{formatMorningPost(deferredPostPrograms, deferredPostDate)}</pre>
                <div className="mt-4 flex flex-wrap justify-end gap-2">
                  <button onClick={() => void copy(formatMorningPost(deferredPostPrograms, deferredPostDate))} disabled={Boolean(busy)} className="inline-flex items-center gap-2 rounded-xl bg-stone-800 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"><Clipboard size={16} /> 이월 배포글 복사</button>
                  <button onClick={() => void publishDeferredPost()} disabled={Boolean(busy)} className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
                    {busy === "publish-deferred-post" ? <LoaderCircle size={16} className="animate-spin" /> : <Check size={16} />}
                    {busy === "publish-deferred-post" ? "게시 완료 처리 중" : "게시 완료"}
                  </button>
                </div>
              </>
            )}
          </details>
          {reviewPrograms.length > 0 && (
            <details className="mt-5 rounded-2xl border border-[var(--line)] bg-white p-5">
              <summary className="cursor-pointer font-bold">검토용 게시문 통합 미리보기 · {reviewPrograms.length}건 · 상담 문구 포함</summary>
              <pre className="mt-5 max-h-[720px] overflow-auto whitespace-pre-wrap rounded-xl bg-[#f7f7f7] p-5 text-sm leading-7">{formatMorningPost(reviewPrograms, date)}</pre>
              <div className="mt-5 border-t border-[var(--line)] pt-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="font-bold">원문 링크</h3>
                  <button onClick={() => void approveAllPrograms()} disabled={Boolean(busy) || reviewPrograms.every((program) => ["approved", "ready", "published"].includes(program.status))} className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-bold text-white disabled:cursor-not-allowed disabled:bg-emerald-100 disabled:text-emerald-800">
                    {busy === "approve-all-programs" ? <LoaderCircle size={16} className="animate-spin" /> : <Check size={16} />}
                    {reviewPrograms.every((program) => ["approved", "ready", "published"].includes(program.status)) ? "전체 승인 완료" : busy === "approve-all-programs" ? "전체 승인 중" : "전체 승인"}
                  </button>
                </div>
                <div className="mt-3 space-y-3">
                  {reviewPrograms.map((program, index) => (
                    <div key={program.id} className="rounded-xl bg-[#f7f7f7] px-4 py-3">
                      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                        <a href={program.source_url} target="_blank" rel="noreferrer" className="flex min-w-0 items-start gap-2 text-sm font-bold text-[var(--primary)]">
                          <span className="shrink-0">{index + 1}.</span>
                          <span className="min-w-0 break-all">{program.title}<br /><span className="font-normal text-[var(--muted)]">{program.source_url}</span></span>
                          <ExternalLink size={15} className="mt-0.5 shrink-0" />
                        </a>
                        <div className="flex shrink-0 flex-wrap gap-2">
                          <span className={`rounded-full px-3 py-2 text-xs font-bold ${statusClass(program.status)}`}>{PROGRAM_STATUS_LABELS[program.status]}</span>
                          {!['approved', 'ready', 'published'].includes(program.status) && <button onClick={() => void saveProgram(program, "approved")} className="rounded-xl bg-emerald-700 px-3 py-2 text-xs font-bold text-white">승인</button>}
                          <button onClick={() => void saveProgram(program, "deferred")} className="rounded-xl bg-stone-100 px-3 py-2 text-xs font-bold">이월</button>
                          <button onClick={() => void saveProgram(program, "excluded")} className="rounded-xl bg-red-50 px-3 py-2 text-xs font-bold text-red-700">제외</button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </details>
          )}
          {!programs.length && cutoffDeferred === 0 && <p className="mt-5 rounded-xl border border-dashed border-[var(--line)] bg-white p-8 text-center text-sm text-[var(--muted)]">이 날짜의 수집 공고가 없습니다.</p>}
        </section>
      )}

      {!loading && tab === "afternoon" && (
        <section className="mt-6">
          <div className="flex flex-col gap-4 rounded-2xl border border-violet-200 bg-violet-50 p-5 lg:flex-row lg:items-center lg:justify-between">
            <div><h2 className="text-xl font-bold">오후 콘텐츠 검토</h2><p className="mt-1 text-sm text-violet-900/80">오후 3시 초안 · 오후 5:30 승인 마감 · 오후 6시 게시 준비</p></div>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => void run("afternoon-draft")} disabled={Boolean(busy)} className="inline-flex items-center gap-2 rounded-xl bg-violet-800 px-4 py-3 text-sm font-bold text-white disabled:opacity-60"><Play size={16} /> 초안 생성</button>
              {draft && <button onClick={() => void replaceDraft()} disabled={Boolean(busy)} className="inline-flex items-center gap-2 rounded-xl border border-violet-300 bg-white px-4 py-3 text-sm font-bold disabled:opacity-50"><RefreshCw size={16} /> 다른 주제</button>}
              <button onClick={() => draft && void copy(formatAfternoonPost(draft))} disabled={!draft} className="inline-flex items-center gap-2 rounded-xl border border-violet-300 bg-white px-4 py-3 text-sm font-bold disabled:opacity-50"><Clipboard size={16} /> 게시문 복사</button>
            </div>
          </div>
          {!draft ? <p className="mt-5 rounded-xl border border-dashed border-[var(--line)] bg-white p-8 text-center text-sm text-[var(--muted)]">이 날짜의 오후 콘텐츠 초안이 없습니다.</p> : (
            <article className="card mt-5 p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm font-bold text-[var(--primary)]">{draft.weekday_theme}</p>
                <span className={`rounded-full px-3 py-1 text-xs font-bold ${statusClass(draft.status)}`}>{CONTENT_STATUS_LABELS[draft.status]}</span>
              </div>
              <details open className="mt-5 rounded-2xl border border-[var(--line)] bg-white p-5">
                <summary className="cursor-pointer font-bold">카카오톡 최종 게시문 미리보기 · 상담 문구 포함</summary>
                <pre className="mt-5 max-h-[720px] overflow-auto whitespace-pre-wrap rounded-xl bg-[#f7f7f7] p-5 text-sm leading-7">{formatAfternoonPost(draft)}</pre>
              </details>
              <div className="mt-4 flex justify-end">
                {editingAfternoon ? (
                  <button onClick={() => { setEditingAfternoon(false); void load(); }} disabled={Boolean(busy)} className="rounded-xl border border-[var(--line)] bg-white px-4 py-2 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-50">수정 취소</button>
                ) : (
                  <button onClick={() => setEditingAfternoon(true)} disabled={Boolean(busy)} className="rounded-xl bg-violet-800 px-4 py-2 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50">수정하기</button>
                )}
              </div>
              {editingAfternoon && (
                <div className="mt-5 rounded-2xl border border-violet-200 bg-violet-50/50 p-5">
                  <h3 className="font-bold">콘텐츠 수정</h3>
                  <label className="mt-5 block text-xs font-bold text-[var(--muted)]">제목<input className="input mt-1 text-lg font-bold" value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></label>
                  <label className="mt-4 block text-xs font-bold text-[var(--muted)]">본문<textarea className="input mt-1 min-h-[460px] whitespace-pre-wrap leading-7" value={draft.body} onChange={(event) => setDraft({ ...draft, body: event.target.value })} /></label>
                  <label className="mt-4 block text-xs font-bold text-[var(--muted)]">참고 링크<textarea className="input mt-1 min-h-24" value={draft.reference_urls.join("\n")} onChange={(event) => setDraft({ ...draft, reference_urls: event.target.value.split("\n").map((value) => value.trim()).filter(Boolean) })} /></label>
                </div>
              )}
              <div className={`mt-4 rounded-xl p-4 text-sm ${draft.similarity_score >= 48 ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800"}`}>
                과거 콘텐츠 중복 위험 {draft.similarity_score}점 {draft.review_note ? `· ${draft.review_note}` : "· 자동 검사 통과"}
              </div>
              <div className="mt-5 flex flex-wrap gap-2 border-t border-[var(--line)] pt-4">
                {editingAfternoon && <button onClick={() => void saveDraft()} disabled={Boolean(busy)} className="inline-flex items-center gap-2 rounded-xl border border-[var(--line)] px-4 py-2 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-50"><Save size={15} /> 수정 저장</button>}
                <button onClick={() => void saveDraft("approved")} disabled={Boolean(busy) || ["approved", "ready", "published"].includes(draft.status)} className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-bold text-white disabled:cursor-not-allowed disabled:bg-emerald-100 disabled:text-emerald-800">
                  {busy === draft.id ? <LoaderCircle size={15} className="animate-spin" /> : <Check size={15} />}
                  {["approved", "ready", "published"].includes(draft.status) ? "승인 완료" : busy === draft.id ? "승인 처리 중" : "승인"}
                </button>
                <button onClick={() => void saveDraft("deferred")} disabled={Boolean(busy)} className="rounded-xl bg-stone-100 px-4 py-2 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-50">오늘 게시 제외</button>
                {draft.status === "ready" && <button onClick={() => void saveDraft("published")} disabled={Boolean(busy)} className="rounded-xl bg-[#262626] px-4 py-2 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50">게시 완료</button>}
              </div>
            </article>
          )}
        </section>
      )}

      {!loading && tab === "sources" && (
        <section className="mt-6 grid gap-5 xl:grid-cols-[1.2fr_0.8fr]">
          <div className="card p-6">
            {/* ★ '전체 수집·복구' 버튼을 치웠습니다 (2026-11-08).
                그 버튼은 홈페이지가 직접 21개 게시판을 훑어 공고를 넣었습니다.
                공고 수집은 PC 수집기 하나로 모았는데(해외 서버에서 부산테크노파크·
                부산경제진흥원에 연결조차 되지 않습니다), 버튼이 남아 있으면 한 번만
                눌러도 낡은 행이 다시 쌓입니다. 그 행들은 수집기가 보낸 정확한
                마감일을 막습니다 — 실측: 소담상회가 마감 09-11 로 남아 아직 20일
                남은 공고가 화면에서 제외로 보였습니다. */}
            <div><h2 className="text-xl font-bold">21개 수집처</h2><p className="mt-1 text-sm text-[var(--muted)]">PC 수집기가 매일 밤 읽어 본 결과입니다. 사이트별 실패가 다른 수집을 중단시키지 않습니다.</p></div>
            <div className="mt-5 divide-y divide-[var(--line)]">
              {sources.sources.map((source) => (
                <div key={source.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div><p className="font-bold">{source.name}</p><p className="mt-1 text-xs text-[var(--muted)]">{source.category} · {source.last_checked_at ? new Date(source.last_checked_at).toLocaleString("ko-KR") : "아직 확인 전"}{source.last_error ? ` · ${source.last_error}` : ""}</p></div>
                  <button onClick={() => void toggleSource(source)} className={`rounded-full px-3 py-2 text-xs font-bold ${source.enabled ? "bg-emerald-50 text-emerald-800" : "bg-stone-100 text-stone-600"}`}>{source.enabled ? "수집 사용" : "수집 중지"}</button>
                </div>
              ))}
            </div>
          </div>
          <div className="card p-6"><h2 className="text-xl font-bold">최근 자동화 기록</h2><div className="mt-5 space-y-3">{sources.runs.map((run) => <div key={run.id} className="rounded-xl bg-[#f7f7f7] p-4"><p className="font-bold">{run.task}</p><p className="mt-1 text-xs text-[var(--muted)]">{new Date(run.started_at).toLocaleString("ko-KR")} · {run.status}{run.error ? ` · ${run.error}` : ""}</p>{run.summary && Object.keys(run.summary).length > 0 && <details className="mt-3"><summary className="cursor-pointer text-xs font-bold text-[#666]">실행 결과 상세</summary><pre className="mt-2 overflow-x-auto whitespace-pre-wrap rounded-lg bg-white/80 p-3 text-xs leading-5 text-[#666]">{JSON.stringify(run.summary, null, 2)}</pre></details>}</div>)}</div></div>
        </section>
      )}
    </div>
  );
}
