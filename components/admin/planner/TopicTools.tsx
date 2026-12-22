"use client";

import { useRef, useState } from "react";

export type PlanImageView = { id: string; topicId: string; fileName: string; url: string };

/**
 * 편성 칸 아래의 이미지 칸과 시험 글 버튼.
 *
 * 이미지는 직원이 올리고 외주 작가가 포스팅할 때 내려받습니다. 없어도 글은 나갑니다.
 */
export default function TopicTools({
  topicId,
  materials,
  images,
  canTrial,
  onImages,
}: {
  topicId: string;
  materials: string[];
  images: PlanImageView[];
  canTrial: boolean;
  onImages: (topicId: string, images: PlanImageView[]) => void;
}) {
  const [busy, setBusy] = useState<"" | "upload" | "trial">("");
  const [message, setMessage] = useState("");
  const input = useRef<HTMLInputElement>(null);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy("upload");
    setMessage("");
    const form = new FormData();
    form.set("topicId", topicId);
    for (const file of Array.from(files)) form.append("files", file);
    try {
      const response = await fetch("/api/admin/planner/images", { method: "POST", body: form });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "이미지를 올리지 못했습니다.");
      onImages(topicId, payload.images);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "이미지를 올리지 못했습니다.");
    } finally {
      setBusy("");
      if (input.current) input.current.value = "";
    }
  }

  async function remove(id: string) {
    if (!window.confirm("이 이미지를 지울까요?")) return;
    const response = await fetch(`/api/admin/planner/images?id=${id}`, { method: "DELETE" });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) { setMessage(payload.error || "지우지 못했습니다."); return; }
    onImages(topicId, images.filter((image) => image.id !== id));
  }

  async function trial() {
    if (!window.confirm("이 칸으로 새 기준 시험 글을 씁니다. 2~4분 걸리고 AI 비용이 듭니다. 시험 글은 발행하지 않습니다.")) return;
    setBusy("trial");
    setMessage("시험 글을 쓰고 있습니다. 창을 닫지 마세요. (2~4분)");
    try {
      const response = await fetch("/api/admin/planner/writing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "trial", topicId }),
      });
      const payload = await response.json();
      setMessage(response.ok && !payload.error
        ? "다 썼습니다. 위 「글쓰기 기준」 탭에서 지금 글과 비교해 보세요."
        : payload.error || "시험 글을 쓰지 못했습니다.");
    } catch {
      setMessage("연결이 끊겼습니다. 「글쓰기 기준」 탭에서 다 써졌는지 확인해 주세요.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="pb-4 text-sm md:pl-[154px]">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          multiple
          className="sr-only"
          id={`plan-images-${topicId}`}
          onChange={(event) => void upload(event.target.files)}
        />
        <label
          htmlFor={`plan-images-${topicId}`}
          className={`inline-flex h-9 cursor-pointer items-center border border-[var(--line)] bg-white px-3 font-bold ${busy ? "pointer-events-none opacity-50" : ""}`}
        >
          {busy === "upload" ? "올리는 중…" : "이미지 올리기"}
        </label>
        {canTrial && (
          <button type="button" disabled={Boolean(busy)} className="h-9 border border-[var(--line)] px-3 font-bold disabled:opacity-50" onClick={() => void trial()}>
            {busy === "trial" ? "시험 글 쓰는 중…" : "새 기준 시험 글 쓰기"}
          </button>
        )}
        <span className="text-[var(--muted)]">
          {images.length ? `이미지 ${images.length}장` : materials.length ? `있으면 좋은 이미지: ${materials.join(", ")}` : "이미지는 없어도 글이 나갑니다."}
        </span>
      </div>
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
      {message && <p role="status" className="mt-2 font-semibold text-[#c2571a]">{message}</p>}
    </div>
  );
}
