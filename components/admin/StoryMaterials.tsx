"use client";

import { useRef, useState } from "react";
import CaseNoteBox from "./planner/CaseNoteBox";
import type { PlanImageView } from "./planner/TopicTools";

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
  const [masked, setMasked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const input = useRef<HTMLInputElement>(null);

  async function load() {
    setMessage("");
    try {
      const [notes, pictures] = await Promise.all([
        fetch(`/api/admin/planner/notes?refs=${encodeURIComponent(noteRef)}`, { cache: "no-store" }),
        portfolio ? fetch(`/api/admin/planner/images?topicIds=${encodeURIComponent(noteRef)}`, { cache: "no-store" }) : null,
      ]);
      if (!notes.ok || (pictures && !pictures.ok)) throw new Error();
      if (pictures) setImages((await pictures.json()).images || []);
      setNote((await notes.json()).notes?.[noteRef] || "");
    } catch {
      setMessage("메모를 불러오지 못했습니다. 접었다가 다시 펼쳐 주세요.");
    }
  }

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    setMessage("");
    const form = new FormData();
    form.set("topicId", noteRef);
    form.set("masked", masked ? "yes" : "no");
    for (const file of Array.from(files)) form.append("files", file);
    try {
      const response = await fetch("/api/admin/planner/images", { method: "POST", body: form });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "이미지를 올리지 못했습니다.");
      setImages(payload.images);
      setMasked(false);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "이미지를 올리지 못했습니다.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  async function remove(id: string) {
    if (!window.confirm("이 이미지를 지울까요?")) return;
    const response = await fetch(`/api/admin/planner/images?id=${id}`, { method: "DELETE" });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) { setMessage(payload.error || "지우지 못했습니다."); return; }
    setImages((current) => current.filter((image) => image.id !== id));
  }

  return (
    <details
      className="mt-5 rounded-xl border border-[var(--line)] bg-white p-5 text-sm"
      onToggle={(event) => { if (event.currentTarget.open && note === null) void load(); }}
    >
      <summary className="cursor-pointer text-base font-bold">{portfolio ? "사례 메모·후기 이미지 넣기" : "사례 메모 넣기"}</summary>
      {note !== null && (
        <div className="mt-4 space-y-4">
          <CaseNoteBox
            noteRef={noteRef}
            note={note}
            hint="이미 써진 글에는 저절로 들어가지 않습니다. 저장한 뒤 아래에서 글을 다시 써 주세요."
            onSaved={(_, next) => setNote(next)}
          />
          {canRewrite && (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={rewriting || !note}
                className="btn-gradient h-10 px-4 font-bold text-white disabled:opacity-50"
                onClick={() => {
                  if (window.confirm(portfolio
                    ? "메모를 넣어 글만 다시 씁니다. 목업 이미지는 그대로입니다. 지금 글은 새 글로 바뀌고 AI 비용이 듭니다."
                    : "메모를 넣어 글을 다시 씁니다. 주제는 그대로입니다. 지금 글은 새 글로 바뀌고 AI 비용이 듭니다.")) onRewrite();
                }}
              >
                {rewriting ? "다시 쓰는 중…" : "메모 넣고 글 다시 쓰기"}
              </button>
              <span className="text-[var(--muted)]">{note ? "직접 고친 내용도 새 글로 바뀝니다." : "메모를 저장하면 누를 수 있습니다."}</span>
            </div>
          )}
          {portfolio && (
            <div className="border border-[var(--line)] px-4 py-3">
              <p className="font-bold">후기 이미지 <span className="font-normal text-[var(--muted)]">· 외주 작가가 글 끝에 넣습니다</span></p>
              <label className="mt-2 flex min-h-10 items-center gap-2">
                <input type="checkbox" className="h-5 w-5 accent-[#eb6826]" checked={masked} onChange={(event) => setMasked(event.target.checked)} />
                이름·프로필 사진·회사명을 가렸습니다
              </label>
              <input
                ref={input}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                multiple
                className="sr-only"
                id={`story-images-${noteRef}`}
                disabled={!masked || busy}
                onChange={(event) => void upload(event.target.files)}
              />
              <label
                htmlFor={`story-images-${noteRef}`}
                aria-disabled={!masked || busy}
                className={`mt-2 inline-flex h-9 cursor-pointer items-center border border-[var(--line)] bg-white px-3 font-bold ${!masked || busy ? "pointer-events-none opacity-50" : ""}`}
              >
                {busy ? "올리는 중…" : "후기 이미지 올리기"}
              </label>
              {images.length > 0 && (
                <ul className="mt-3 flex flex-wrap gap-3">
                  {images.map((image) => (
                    <li key={image.id} className="w-28">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={image.url} alt={image.fileName} className="h-20 w-28 border border-[var(--line)] bg-[#f7f7f7] object-contain" />
                      <button type="button" className="mt-1 text-xs font-bold text-[var(--muted)]" onClick={() => void remove(image.id)}>지우기</button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
      {note === null && !message && <p className="mt-3 text-[var(--muted)]">불러오는 중입니다.</p>}
      {message && <p role="status" className="mt-3 font-semibold text-[#c2571a]">{message}</p>}
    </details>
  );
}
