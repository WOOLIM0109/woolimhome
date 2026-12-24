"use client";

import { useState } from "react";
import PlanImages, { type PlanImageView } from "./PlanImages";

/**
 * 편성 칸 아래의 이미지 칸과 시험 글 버튼.
 *
 * 직원이 올린 이미지는 AI가 읽어 글에 반영하고, 외주 작가가 포스팅할 때 내려받습니다.
 * 없어도 글은 나갑니다.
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
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function trial() {
    if (!window.confirm("이 칸으로 새 기준 시험 글을 씁니다. 2~4분 걸리고 AI 비용이 듭니다. 시험 글은 발행하지 않습니다.")) return;
    setBusy(true);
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
      setBusy(false);
    }
  }

  return (
    <div className="pb-4 text-sm md:pl-[154px]">
      <PlanImages noteRef={topicId} images={images} buttonLabel="이미지 올리기" onImages={(next) => onImages(topicId, next)} />
      <p className="mt-2 text-[var(--muted)]">
        {materials.length > 0 && `있으면 좋은 이미지: ${materials.join(", ")}. `}
        AI가 읽어 글에 반영하고, 외주 작가가 글에 넣습니다. 이름과 연락처가 보이면 가리고 올려 주세요.
      </p>
      {canTrial && (
        <button type="button" disabled={busy} className="mt-2 h-9 border border-[var(--line)] px-3 font-bold disabled:opacity-50" onClick={() => void trial()}>
          {busy ? "시험 글 쓰는 중…" : "새 기준 시험 글 쓰기"}
        </button>
      )}
      {message && <p role="status" className="mt-2 font-semibold text-[#c2571a]">{message}</p>}
    </div>
  );
}
