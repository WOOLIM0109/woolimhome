"use client";

import { useState } from "react";
import type { SearchIntent } from "@/lib/content-ops/search-intent";

/**
 * 편성 칸의 「찾는 사람이 궁금한 것」.
 *
 * 글은 이 질문에 답하려고 씁니다. AI가 검색해 보고 정하고, 직원이 읽어 보고
 * 고칩니다. 직원이 고친 것은 AI가 다시 정해도 덮어쓰지 않습니다.
 */
export default function IntentBox({
  keyword,
  channel,
  category,
  title,
  intent,
  onIntent,
}: {
  keyword: string;
  channel: string;
  category: string;
  title: string;
  intent: SearchIntent | null;
  onIntent: (keyword: string, intent: SearchIntent) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState("");
  const [draft, setDraft] = useState({ question: "", mustAnswer: "", skip: "" });

  async function post(body: Record<string, unknown>) {
    const response = await fetch("/api/admin/planner/intent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ keyword, ...body }),
    });
    const payload = await response.json().catch(() => ({}));
    return { ok: response.ok, status: response.status, payload };
  }

  async function analyze(force = false) {
    setBusy(true);
    setMessage("이 검색어로 찾는 사람이 궁금한 것을 알아보고 있습니다. (30초~1분)");
    try {
      let result = await post({ action: "analyze", channel, category, title, force });
      if (result.status === 409 && window.confirm(`${result.payload.error}\n직원이 고친 내용을 AI가 새로 정한 것으로 바꿀까요?`)) {
        result = await post({ action: "analyze", channel, category, title, force: true });
      }
      if (!result.ok) throw new Error(result.payload.error || "정하지 못했습니다.");
      onIntent(keyword, result.payload.intent);
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "정하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  function startEdit() {
    setDraft({
      question: intent?.question || "",
      mustAnswer: (intent?.mustAnswer || []).join("\n"),
      skip: (intent?.skip || []).join("\n"),
    });
    setEditing(true);
  }

  async function save() {
    setBusy(true);
    const lines = (value: string) => value.split("\n").map((line) => line.trim()).filter(Boolean);
    const result = await post({
      action: "save",
      intent: {
        ...intent,
        question: draft.question,
        mustAnswer: lines(draft.mustAnswer),
        skip: lines(draft.skip),
      },
    });
    setBusy(false);
    if (!result.ok) { setMessage(result.payload.error || "저장하지 못했습니다."); return; }
    onIntent(keyword, result.payload.intent);
    setEditing(false);
    setMessage("");
  }

  const field = "mt-1 w-full border border-[var(--line)] bg-white px-3 py-2 text-sm";
  return (
    <div className="mb-3 border-l-[3px] border-[#eb6826] bg-[#fdf3ec] px-4 py-3 text-sm md:ml-[154px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-bold">찾는 사람이 궁금한 것 <span className="font-normal text-[var(--muted)]">· 글은 이 질문에 답합니다</span></p>
        <div className="flex gap-2">
          {intent && !editing && <button type="button" disabled={busy} className="h-8 border border-[var(--line)] bg-white px-3 text-xs font-bold disabled:opacity-50" onClick={startEdit}>고치기</button>}
          {!editing && (
            <button type="button" disabled={busy} className="h-8 border border-[var(--line)] bg-white px-3 text-xs font-bold disabled:opacity-50" onClick={() => void analyze()}>
              {busy ? "알아보는 중…" : intent ? "다시 정하기" : "검색 의도 정하기"}
            </button>
          )}
        </div>
      </div>

      {!intent && !editing && <p className="mt-1 text-[var(--muted)]">아직 정하지 않았습니다. 정하지 않으면 카테고리 순서만으로 씁니다.</p>}

      {intent && !editing && (
        <div className="mt-2 space-y-1">
          {intent.searcher && <p className="text-[var(--muted)]">{intent.searcher}</p>}
          <p className="font-semibold">Q. {intent.question}</p>
          <ul className="list-disc pl-5">
            {intent.mustAnswer.map((item) => <li key={item}>{item}</li>)}
          </ul>
          {intent.skip.length > 0 && <p className="text-[var(--muted)]">빼는 것: {intent.skip.join(", ")}</p>}
          {intent.gap && <p className="text-[var(--muted)]">상위 글이 놓친 것: {intent.gap}</p>}
          {intent.titleIdea && intent.titleIdea !== title && <p className="text-[var(--muted)]">의도에 맞춘 제목 안: {intent.titleIdea}</p>}
          <p className="text-xs text-[var(--muted)]">{intent.source === "staff" ? "직원이 고침" : "AI가 정함"} · {new Date(intent.checkedAt).toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" })}</p>
        </div>
      )}

      {editing && (
        <div className="mt-2 space-y-2">
          <label className="block font-semibold">첫 문단에서 답할 질문
            <input className={field} value={draft.question} maxLength={200} onChange={(event) => setDraft({ ...draft, question: event.target.value })} />
          </label>
          <label className="block font-semibold">꼭 답할 것 (한 줄에 하나, 5개까지)
            <textarea className={field} rows={4} value={draft.mustAnswer} onChange={(event) => setDraft({ ...draft, mustAnswer: event.target.value })} />
          </label>
          <label className="block font-semibold">빼는 것 (한 줄에 하나, 없어도 됨)
            <textarea className={field} rows={2} value={draft.skip} onChange={(event) => setDraft({ ...draft, skip: event.target.value })} />
          </label>
          <div className="flex gap-2">
            <button type="button" disabled={busy} className="h-9 bg-[#eb6826] px-4 text-sm font-bold text-white disabled:opacity-50" onClick={() => void save()}>저장</button>
            <button type="button" className="h-9 border border-[var(--line)] bg-white px-4 text-sm font-bold" onClick={() => setEditing(false)}>그만두기</button>
          </div>
        </div>
      )}

      {message && <p role="status" className="mt-2 font-semibold text-[#c2571a]">{message}</p>}
    </div>
  );
}
