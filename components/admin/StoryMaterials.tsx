"use client";

import { useState } from "react";
import CaseNoteBox from "./planner/CaseNoteBox";
import PlanImages, { type PlanImageView } from "./planner/PlanImages";

/**
 * 검토 화면의 「사례 메모·후기 이미지」.
 *
 * 포트폴리오는 어떤 작업물인지 그날에야 정해져서 편성표에 미리 적을 수 없습니다.
 * 작업물이 정해진 뒤 여기서 적고, 목업은 그대로 둔 채 글만 다시 씁니다.
 * 목록에 글이 많아서, 펼칠 때만 불러옵니다.
 */
export default function StoryMaterials({
  noteRef,
  portfolio,
  canRewrite,
  rewriting,
  onRewrite,
}: {
  noteRef: string;
  portfolio: boolean;
  canRewrite: boolean;
  rewriting: boolean;
  onRewrite: () => void;
}) {
  const [note, setNote] = useState<string | null>(null);
  const [images, setImages] = useState<PlanImageView[]>([]);
  const [message, setMessage] = useState("");
  const hasMaterial = Boolean(note) || images.some((image) => image.reading);

  async function load() {
    setMessage("");
    try {
      const [notes, pictures] = await Promise.all([
        fetch(`/api/admin/planner/notes?refs=${encodeURIComponent(noteRef)}`, { cache: "no-store" }),
        fetch(`/api/admin/planner/images?topicIds=${encodeURIComponent(noteRef)}`, { cache: "no-store" }),
      ]);
      if (!notes.ok || !pictures.ok) throw new Error();
      setImages((await pictures.json()).images || []);
      setNote((await notes.json()).notes?.[noteRef] || "");
    } catch {
      setMessage("메모를 불러오지 못했습니다. 접었다가 다시 펼쳐 주세요.");
    }
  }

  return (
    <details
      className="mt-5 rounded-xl border border-[var(--line)] bg-white p-5 text-sm"
      onToggle={(event) => { if (event.currentTarget.open && note === null) void load(); }}
    >
      <summary className="cursor-pointer text-base font-bold">{portfolio ? "사례 메모·후기 이미지 넣기" : "사례 메모·이미지 넣기"}</summary>
      {note !== null && (
        <div className="mt-4 space-y-4">
          <CaseNoteBox
            noteRef={noteRef}
            note={note}
            hint="이미 써진 글에는 저절로 들어가지 않습니다. 저장한 뒤 아래에서 글을 다시 써 주세요."
            onSaved={(_, next) => setNote(next)}
          />
          <div className="border border-[var(--line)] px-4 py-3">
            <p className="mb-2 font-bold">{portfolio ? "후기 이미지" : "이미지"} <span className="font-normal text-[var(--muted)]">· AI가 읽어 글에 반영하고, 외주 작가가 글에 넣습니다</span></p>
            <PlanImages noteRef={noteRef} images={images} needsMask={portfolio} buttonLabel={portfolio ? "후기 이미지 올리기" : "이미지 올리기"} onImages={setImages} />
          </div>
          {canRewrite && (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={rewriting || !hasMaterial}
                className="btn-gradient h-10 px-4 font-bold text-white disabled:opacity-50"
                onClick={() => {
                  if (window.confirm(portfolio
                    ? "적은 내용을 넣어 글만 다시 씁니다. 목업 이미지는 그대로입니다. 지금 글은 새 글로 바뀌고 AI 비용이 듭니다."
                    : "적은 내용을 넣어 글을 다시 씁니다. 주제는 그대로입니다. 지금 글은 새 글로 바뀌고 AI 비용이 듭니다.")) onRewrite();
                }}
              >
                {rewriting ? "다시 쓰는 중…" : "이 내용으로 글 다시 쓰기"}
              </button>
              <span className="text-[var(--muted)]">{hasMaterial ? "직접 고친 내용도 새 글로 바뀝니다." : "메모를 저장하거나 이미지를 올려 읽으면 누를 수 있습니다."}</span>
            </div>
          )}
        </div>
      )}
      {note === null && !message && <p className="mt-3 text-[var(--muted)]">불러오는 중입니다.</p>}
      {message && <p role="status" className="mt-3 font-semibold text-[#c2571a]">{message}</p>}
    </details>
  );
}
