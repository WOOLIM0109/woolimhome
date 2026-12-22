"use client";

import { useState } from "react";

/** 대표가 승인하거나 한마디를 붙여 돌려보내는 줄. 제안과 편성표가 함께 씁니다. */
export default function ReviewBar({
  approveLabel,
  approveDisabled = false,
  onApprove,
  onReturn,
}: {
  approveLabel: string;
  approveDisabled?: boolean;
  onApprove: () => void;
  onReturn: (note: string) => void;
}) {
  const [returning, setReturning] = useState(false);
  const [note, setNote] = useState("");

  if (returning) {
    return (
      <div className="mt-6 border border-[var(--line)] p-5">
        <label className="block font-bold" htmlFor="return-note">직원에게 전할 말</label>
        <textarea
          id="return-note"
          className="form-input mt-3"
          rows={3}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            className="h-11 bg-[#262626] px-5 font-bold text-white disabled:opacity-40"
            disabled={!note.trim()}
            onClick={() => onReturn(note)}
          >
            돌려보내기
          </button>
          <button type="button" className="h-11 border border-[var(--line)] px-5 font-bold" onClick={() => setReturning(false)}>
            취소
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-6 flex flex-wrap gap-3">
      <button
        type="button"
        className="btn-gradient h-12 px-6 font-bold text-white disabled:opacity-40"
        disabled={approveDisabled}
        onClick={onApprove}
      >
        {approveLabel}
      </button>
      <button type="button" className="h-12 border border-[var(--line)] px-6 font-bold" onClick={() => setReturning(true)}>
        돌려보내기
      </button>
    </div>
  );
}
