"use client";

import { useState } from "react";
import { canSubmitBoard } from "@/lib/planner/board";
import { POLICY_STATUS_LABELS, PROPOSAL_GROUPS, dayLabel } from "@/lib/planner/labels";
import type { PlanTopic, Proposal, WeeklyBoard } from "@/lib/planner/types";
import ReviewBar from "./ReviewBar";

export type PlannerRole = "staff" | "owner";

function ProposalRow({
  proposal,
  topic,
  checked,
  disabled,
  onToggle,
}: {
  proposal: Proposal;
  topic: PlanTopic | undefined;
  checked: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <li className={`border-b border-[var(--line)] py-5 ${checked ? "bg-[#fdf3ec]" : ""}`}>
      <label className={`flex items-start gap-4 px-4 ${disabled ? "" : "cursor-pointer"}`}>
        <input
          type="checkbox"
          className="mt-1 h-5 w-5 shrink-0 accent-[#eb6826]"
          checked={checked}
          disabled={disabled}
          onChange={onToggle}
        />
        <span className="min-w-0">
          <span className="block text-[17px] font-bold">{proposal.title}</span>
          <span className="mt-1 block text-[var(--muted)]">{proposal.reason}</span>
        </span>
      </label>
      <div className="px-4 pl-[52px]">
        {proposal.topicChange && topic && (
          <p className="mt-3 text-sm leading-6">
            <b>{dayLabel(topic.date)}</b>
            <span className="block text-[var(--muted)]">지금: {topic.title}</span>
            <span className="block font-semibold">바뀌면: {proposal.topicChange.next.title}</span>
          </p>
        )}
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-semibold text-[#404040] underline underline-offset-4">
            {proposal.styleChange ? "바꾸기 전과 후 보기" : "근거 보기"}
          </summary>
          {proposal.styleChange && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div className="border border-[var(--line)] bg-white p-4">
                <b className="text-[var(--muted)]">지금</b>
                <p className="mt-2 whitespace-pre-line leading-6">{proposal.styleChange.before}</p>
              </div>
              <div className="border border-[#eb6826] bg-white p-4">
                <b className="text-[#c2571a]">바뀌면</b>
                <p className="mt-2 whitespace-pre-line leading-6">{proposal.styleChange.after}</p>
              </div>
            </div>
          )}
          <ul className="mt-3 list-disc space-y-1 pl-5 text-[var(--muted)]">
            {proposal.evidence.map((line) => <li key={line}>{line}</li>)}
          </ul>
        </details>
      </div>
    </li>
  );
}

export default function WeeklyProposals({
  board,
  topics,
  role,
  onToggle,
  onOpinion,
  onSubmit,
  onApprove,
  onReturn,
}: {
  board: WeeklyBoard;
  /** 지금 승인된 편성. 「지금」 제목을 여기서 읽습니다. */
  topics: PlanTopic[];
  role: PlannerRole;
  onToggle: (id: string) => void;
  onOpinion: (value: string) => void;
  onSubmit: (opinion: string) => void;
  onApprove: (ids: string[]) => void;
  onReturn: (note: string) => void;
}) {
  const reviewing = role === "owner" && board.stage === "owner";
  const picking = role === "staff" && board.stage === "staff";
  // 대표는 직원이 고른 것이 모두 켜진 채로 시작하고, 뺄 것만 끕니다.
  const [declinedIds, setDeclinedIds] = useState<string[]>([]);
  // 글자마다 저장하지 않고, 칸을 나올 때 한 번 저장합니다.
  const [opinion, setOpinion] = useState(board.opinion);
  const ownerIds = board.pickedIds.filter((id) => !declinedIds.includes(id));

  if (role === "owner" && board.stage === "staff") {
    return <p className="mt-8 border border-[var(--line)] p-6">직원이 아직 고르는 중입니다. 올라오면 여기서 승인하실 수 있습니다.</p>;
  }

  if (board.stage === "approved") {
    const done = board.proposals.filter((item) => board.approvedIds.includes(item.id));
    return (
      <section className="mt-8">
        <h2 className="text-2xl font-bold">대표 승인이 끝났습니다</h2>
        {done.length > 0 ? (
          <ul className="mt-5 border-t border-[#262626]">
            {done.map((item) => (
              <li key={item.id} className="border-b border-[var(--line)] py-4">
                <b>{item.title}</b>
                <span className="mt-1 block text-sm text-[var(--muted)]">
                  {item.kind === "task" ? "직원이 할 일입니다." : item.kind === "topic" ? "발행 일정에 넣었습니다." : "앞으로 쓰는 글에 적용됩니다."}
                </span>
              </li>
            ))}
          </ul>
        ) : <p className="mt-4 text-[var(--muted)]">승인한 제안이 없습니다. 원래 편성대로 나갑니다.</p>}
        {board.opinion.trim() && <p className="mt-5"><b>직원 의견</b> {board.opinion}</p>}
      </section>
    );
  }

  const visible = role === "owner" ? board.proposals.filter((item) => board.pickedIds.includes(item.id)) : board.proposals;
  const rest = board.proposals.filter((item) => !visible.includes(item));

  return (
    <section className="mt-8">
      <h2 className="text-2xl font-bold leading-[1.45]">
        {role === "owner" ? `직원이 고른 것 ${visible.length}개` : board.headline}
      </h2>
      {board.ownerNote && (
        <p className="mt-5 border-l-[3px] border-[#eb6826] bg-[#fdf3ec] p-4"><b>대표님이 돌려보냈습니다.</b> {board.ownerNote}</p>
      )}
      {role === "staff" && board.stage === "owner" && (
        <p className="mt-5 bg-[#f7f7f7] p-4 font-semibold">대표님께 올렸습니다. 승인 전까지는 원래 편성대로 나갑니다.</p>
      )}

      {board.policyChanges.length > 0 && (
        <div className="mt-9">
          <h3 className="text-lg font-bold">달라진 제도</h3>
          <p className="mt-1 text-sm text-[var(--muted)]">소식지에서 가져옵니다. 관련 글은 이 내용에 맞춰 씁니다.</p>
          <ul className="mt-4 border-t border-[#262626]">
            {board.policyChanges.map((change) => (
              <li key={change.id} className="grid gap-x-5 gap-y-1 border-b border-[var(--line)] px-4 py-4 sm:grid-cols-[84px_minmax(0,1fr)]">
                <b className={`text-sm leading-7 ${change.status === "confirmed" ? "text-[#166534]" : change.status === "reported" ? "text-[#c2571a]" : "text-[#b91c1c]"}`}>{POLICY_STATUS_LABELS[change.status]}</b>
                <div>
                  <p className="text-[17px] font-bold">{change.title}</p>
                  <p className="mt-1 text-sm leading-6 text-[var(--muted)]">{change.detail}</p>
                  <p className="mt-1 text-sm leading-6"><b>글에는</b> {change.writing}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {PROPOSAL_GROUPS.map((group) => {
        const items = visible.filter((item) => item.kind === group.kind);
        if (!items.length) return null;
        return (
          <div key={group.kind} className="mt-9">
            <h3 className="text-lg font-bold">{group.title}</h3>
            <p className="mt-1 text-sm text-[var(--muted)]">{group.description}</p>
            <ul className="mt-4 border-t border-[#262626]">
              {items.map((item) => (
                <ProposalRow
                  key={item.id}
                  proposal={item}
                  topic={topics.find((topic) => topic.id === item.topicChange?.topicId)}
                  checked={role === "owner" ? ownerIds.includes(item.id) : board.pickedIds.includes(item.id)}
                  disabled={!picking && !reviewing}
                  onToggle={() => {
                    if (picking) onToggle(item.id);
                    else setDeclinedIds((ids) => (ids.includes(item.id) ? ids.filter((id) => id !== item.id) : [...ids, item.id]));
                  }}
                />
              ))}
            </ul>
          </div>
        );
      })}

      {role === "staff" ? (
        <div className="mt-9">
          <label htmlFor="weekly-opinion" className="text-lg font-bold">추가 의견이 있나요?</label>
          <textarea
            id="weekly-opinion"
            className="form-input mt-3"
            rows={3}
            placeholder="예: 이번 주는 제조업 고객 쪽으로 써 주세요"
            maxLength={2000}
            value={opinion}
            disabled={!picking}
            onChange={(event) => setOpinion(event.target.value)}
            onBlur={() => { if (opinion.trim() !== board.opinion.trim()) onOpinion(opinion); }}
          />
        </div>
      ) : (
        <div className="mt-9">
          <h3 className="text-lg font-bold">직원 의견</h3>
          <p className="mt-2 whitespace-pre-line">{board.opinion.trim() || "없습니다."}</p>
          {rest.length > 0 && (
            <details className="mt-6 text-sm">
              <summary className="cursor-pointer font-semibold underline underline-offset-4">직원이 고르지 않은 것 {rest.length}개</summary>
              <ul className="mt-3 list-disc space-y-1 pl-5 text-[var(--muted)]">{rest.map((item) => <li key={item.id}>{item.title}</li>)}</ul>
            </details>
          )}
        </div>
      )}

      {picking && (
        <button
          type="button"
          className="btn-gradient mt-6 h-12 px-6 font-bold text-white disabled:opacity-40"
          disabled={!canSubmitBoard({ ...board, opinion })}
          onClick={() => onSubmit(opinion)}
        >
          {board.pickedIds.length ? `고른 ${board.pickedIds.length}개 대표님께 올리기` : "대표님께 올리기"}
        </button>
      )}
      {reviewing && (
        <ReviewBar
          approveLabel={ownerIds.length || !visible.length ? (ownerIds.length ? `${ownerIds.length}개 승인하기` : "의견 승인하기") : "모두 빼고 마치기"}
          onApprove={() => onApprove(ownerIds)}
          onReturn={(note) => { setDeclinedIds([]); onReturn(note); }}
        />
      )}
    </section>
  );
}
