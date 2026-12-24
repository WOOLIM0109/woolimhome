"use client";

import { useRef, useState } from "react";
import { IMAGE_READING_LIMIT } from "@/lib/content-ops/case-note";

export type PlanImageView = {
  id: string;
  topicId: string;
  fileName: string;
  url: string;
  /** AI가 이미지에서 읽은 내용. null 이면 아직 읽지 않은 것입니다. */
  reading: string | null;
  readingSource: "ai" | "staff" | null;
};

const SEND_LIMIT = 4 * 1024 * 1024;

/** 서버가 한 번에 받는 크기가 4.5MB 남짓이라, 큰 사진은 보내기 전에 줄입니다. */
async function fitForUpload(file: File) {
  if (file.size <= SEND_LIMIT) return file;
  const picture = await createImageBitmap(file).catch(() => null);
  if (!picture) return file;
  const scale = Math.min(1, 2400 / picture.width, 6000 / picture.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  const context = canvas.getContext("2d");
  if (!context) return file;
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
  return blob ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
}

/**
 * 이미지 올리기와 「AI가 읽은 내용」. 편성표와 검토 화면이 같이 씁니다.
 *
 * 여러 장을 고르면 한 장씩 올리고, 올린 것마다 AI가 읽습니다.
 */
export default function PlanImages({
  noteRef,
  images,
  buttonLabel,
  needsMask = false,
  onImages,
}: {
  noteRef: string;
  images: PlanImageView[];
  buttonLabel: string;
  /** 후기처럼 개인정보가 보이기 쉬운 이미지는 가림 확인을 받습니다. */
  needsMask?: boolean;
  onImages: (images: PlanImageView[]) => void;
}) {
  const [masked, setMasked] = useState(false);
  const [progress, setProgress] = useState("");
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const busy = Boolean(progress);

  async function patch(body: Record<string, unknown>) {
    const response = await fetch("/api/admin/planner/images", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "처리하지 못했습니다.");
    onImages(payload.images);
  }

  async function upload(list: FileList | null) {
    const files = Array.from(list || []);
    if (!files.length) return;
    setMessage("");
    const failures: string[] = [];
    const known = new Set(images.map((image) => image.id));
    const added: string[] = [];
    for (const [index, file] of files.entries()) {
      setProgress(`올리는 중 ${index + 1}/${files.length}`);
      try {
        const form = new FormData();
        form.set("topicId", noteRef);
        form.set("masked", masked ? "yes" : "no");
        form.append("files", await fitForUpload(file));
        const response = await fetch("/api/admin/planner/images", { method: "POST", body: form });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error || `${file.name}: 올리지 못했습니다.`);
        for (const image of payload.images as PlanImageView[]) {
          if (!known.has(image.id)) { known.add(image.id); added.push(image.id); }
        }
        onImages(payload.images);
      } catch (error) {
        failures.push(error instanceof Error ? error.message : `${file.name}: 올리지 못했습니다.`);
      }
    }
    for (const [index, id] of added.entries()) {
      setProgress(`AI가 읽는 중 ${index + 1}/${added.length}`);
      try {
        await patch({ action: "read", id });
      } catch (error) {
        failures.push(`이미지를 읽지 못했습니다. ${error instanceof Error ? error.message : ""}`);
      }
    }
    setProgress("");
    setMasked(false);
    setMessage([...new Set(failures)].join(" "));
    if (input.current) input.current.value = "";
  }

  async function run(label: string, work: () => Promise<void>) {
    setProgress(label);
    setMessage("");
    try {
      await work();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "처리하지 못했습니다.");
    } finally {
      setProgress("");
    }
  }

  async function remove(id: string) {
    if (!window.confirm("이 이미지를 지울까요?")) return;
    await run("지우는 중", async () => {
      const response = await fetch(`/api/admin/planner/images?id=${id}`, { method: "DELETE" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "지우지 못했습니다.");
      onImages(images.filter((image) => image.id !== id));
    });
  }

  function read(image: PlanImageView) {
    if (image.readingSource === "staff" && !window.confirm("직원이 고친 내용이 있습니다. AI가 새로 읽은 것으로 바꿀까요?")) return;
    void run("AI가 읽는 중", () => patch({ action: "read", id: image.id }));
  }

  const locked = busy || (needsMask && !masked);
  const small = "text-xs font-bold text-[var(--muted)] disabled:opacity-50";
  return (
    <div className="text-sm">
      {needsMask && (
        <label className="mb-2 flex min-h-10 items-center gap-2">
          <input type="checkbox" className="h-5 w-5 accent-[#eb6826]" checked={masked} onChange={(event) => setMasked(event.target.checked)} />
          올릴 이미지 모두 이름·프로필 사진·회사명을 가렸습니다
        </label>
      )}
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        multiple
        className="sr-only"
        id={`plan-images-${noteRef}`}
        disabled={locked}
        onChange={(event) => void upload(event.target.files)}
      />
      <label
        htmlFor={`plan-images-${noteRef}`}
        aria-disabled={locked}
        className={`inline-flex h-9 cursor-pointer items-center border border-[var(--line)] bg-white px-3 font-bold ${locked ? "pointer-events-none opacity-50" : ""}`}
      >
        {progress ? `${progress}…` : buttonLabel}
      </label>
      <span className="ml-2 text-[var(--muted)]">여러 장을 한 번에 골라도 됩니다. (10장까지)</span>

      {images.length > 0 && (
        <ul className="mt-3 divide-y divide-[var(--line)] border-y border-[var(--line)]">
          {images.map((image) => (
            <li key={image.id} className="flex gap-4 py-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={image.url} alt={image.fileName} className="h-20 w-28 shrink-0 border border-[var(--line)] bg-[#f7f7f7] object-contain" />
              <div className="min-w-0 flex-1">
                {editing?.id === image.id ? (
                  <>
                    <label className="block font-semibold">
                      글에 쓸 내용
                      <textarea
                        className="mt-1 w-full border border-[var(--line)] bg-white px-3 py-2 text-sm font-normal"
                        rows={5}
                        maxLength={IMAGE_READING_LIMIT}
                        value={editing.text}
                        onChange={(event) => setEditing({ id: image.id, text: event.target.value })}
                      />
                    </label>
                    <div className="mt-2 flex gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        className="h-9 bg-[#eb6826] px-4 font-bold text-white disabled:opacity-50"
                        onClick={() => void run("저장하는 중", async () => { await patch({ action: "save", id: image.id, reading: editing.text }); setEditing(null); })}
                      >
                        저장
                      </button>
                      <button type="button" className="h-9 border border-[var(--line)] bg-white px-4 font-bold" onClick={() => setEditing(null)}>그만두기</button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="font-bold">
                      {image.reading === null ? "아직 읽지 않았습니다" : image.readingSource === "staff" ? "직원이 고친 내용" : "AI가 읽은 내용"}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap break-words">
                      {image.reading === null
                        ? <span className="text-[var(--muted)]">읽지 않은 이미지는 글 내용에 반영되지 않습니다.</span>
                        : image.reading || <span className="text-[var(--muted)]">비워 두었습니다. 글 내용에 반영하지 않습니다.</span>}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-4">
                      <button type="button" disabled={busy} className={small} onClick={() => read(image)}>{image.reading === null ? "AI로 읽기" : "다시 읽기"}</button>
                      <button type="button" disabled={busy} className={small} onClick={() => setEditing({ id: image.id, text: image.reading || "" })}>고치기</button>
                      <button type="button" disabled={busy} className={small} onClick={() => void remove(image.id)}>지우기</button>
                    </div>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {message && <p role="status" className="mt-2 font-semibold text-[#c2571a]">{message}</p>}
    </div>
  );
}
