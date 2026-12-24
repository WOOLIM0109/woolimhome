"use client";

import { useState } from "react";
import { CASE_NOTE_LIMIT } from "@/lib/content-ops/case-note";

/**
 * 사례 메모 칸. 편성표와 검토 화면이 같이 씁니다.
 *
 * 편성을 승인한 뒤에도 적을 수 있습니다. 비워 두면 메모 없이 지금처럼 씁니다.
 */
export default function CaseNoteBox({
  noteRef,
  note,
  hint,
  onSaved,
}: {
  noteRef: string;
  note: string;
  /** 언제까지 적으면 되는지. 자리마다 다릅니다. */
  hint: string;
  onSaved: (noteRef: string, note: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function save() {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/admin/planner/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ref: noteRef, note: draft }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "저장하지 못했습니다.");
      onSaved(noteRef, payload.note);
      setEditing(false);
      setMessage(payload.note ? "저장했습니다." : "메모를 비웠습니다.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="border border-[var(--line)] px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-bold">사례 메모 <span className="font-normal text-[var(--muted)]">· 없어도 글은 나갑니다</span></p>
        {!editing && (
          <button type="button" className="h-8 border border-[var(--line)] bg-white px-3 text-xs font-bold" onClick={() => { setDraft(note); setMessage(""); setEditing(true); }}>
            {note ? "고치기" : "메모 적기"}
          </button>
        )}
      </div>
      {!editing && note && <p className="mt-2 whitespace-pre-wrap">{note}</p>}
      {editing && (
        <div className="mt-2">
          <label className="block font-semibold">
            실제로 있었던 일을 두세 줄로 적어 주세요
            <textarea
              className="mt-1 w-full border border-[var(--line)] bg-white px-3 py-2 text-sm font-normal"
              rows={4}
              maxLength={CASE_NOTE_LIMIT}
              value={draft}
              placeholder={"어떤 고민으로 왔는지 / 무엇을 바꿨는지 / 어떻게 끝났는지\n예) 발표 2주 전에 의뢰. 기술 설명이 길다는 고민. 앞 3장 요약부터 다시 짜서 1주 만에 끝냄."}
              onChange={(event) => setDraft(event.target.value)}
            />
          </label>
          <p className="mt-1 text-[var(--muted)]">회사 이름, 사람 이름, 연락처는 빼 주세요. 적은 것만 글에 쓰고 없는 내용은 지어내지 않습니다.</p>
          <div className="mt-2 flex gap-2">
            <button type="button" disabled={busy} className="h-9 bg-[#eb6826] px-4 font-bold text-white disabled:opacity-50" onClick={() => void save()}>{busy ? "저장 중…" : "저장"}</button>
            <button type="button" disabled={busy} className="h-9 border border-[var(--line)] bg-white px-4 font-bold" onClick={() => { setEditing(false); setMessage(""); }}>그만두기</button>
          </div>
        </div>
      )}
      <p className="mt-2 text-xs text-[var(--muted)]">{hint}</p>
      {message && <p role="status" className="mt-2 font-semibold text-[#c2571a]">{message}</p>}
    </div>
  );
}
