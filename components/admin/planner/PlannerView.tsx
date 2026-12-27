"use client";

import { useState } from "react";
import { weekLabel } from "@/lib/planner/labels";
import type { BlogChannel, EditableTopicFields, MonthlyPlan, PlannerKeyword, WeeklyBoard } from "@/lib/planner/types";
import PlanTable from "./PlanTable";
import WeeklyProposals, { type PlannerRole } from "./WeeklyProposals";

type Tab = "proposals" | "plan" | "writing";

export type PlannerHandlers = {
  onToggle: (id: string) => void;
  onOpinion: (opinion: string) => void;
  onSubmitBoard: (opinion: string) => void;
  onApproveBoard: (ids: string[]) => void;
  onReturnBoard: (note: string) => void;
  onEdit: (id: string, next: Partial<EditableTopicFields>) => void;
  onRemove: (id: string) => void;
  onRestore: (id: string) => void;
  onSubmitPlan: () => void;
  onApprovePlan: () => void;
  onReturnPlan: (note: string) => void;
};

/** 시험 화면과 실제 화면이 함께 쓰는 본문입니다. */
export default function PlannerView({
  role,
  board,
  plan,
  keywords,
  handlers,
  emptyBoard,
  emptyPlan,
  live = false,
  writingPanel,
  blog,
}: {
  role: PlannerRole;
  board: WeeklyBoard | null;
  plan: MonthlyPlan | null;
  keywords: PlannerKeyword[];
  handlers: PlannerHandlers;
  emptyBoard?: React.ReactNode;
  emptyPlan?: React.ReactNode;
  /** 실제 화면에서만 켭니다. 이미지 올리기와 시험 글은 저장소가 있어야 합니다. */
  live?: boolean;
  /** 「글쓰기 기준」 탭 내용. 없으면 탭을 보이지 않습니다. */
  writingPanel?: React.ReactNode;
  /** 브랜드 메뉴에서 열면 그 블로그부터 보여 줍니다. */
  blog?: BlogChannel;
}) {
  const [tab, setTab] = useState<Tab>(board && !blog ? "proposals" : "plan");
  const waiting = { proposals: board?.stage === "owner", plan: plan?.stage === "owner" };

  return (
    <>
      <div className="mt-6 flex gap-6 border-b border-[#262626]" role="tablist">
        {([["proposals", "이번 주 제안"], ["plan", "발행 일정"], ...(writingPanel ? [["writing", "글쓰기 기준"]] as const : [])] as const).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            className={`-mb-px border-b-[3px] pb-3 text-[17px] font-bold ${tab === value ? "border-[#eb6826] text-[#eb6826]" : "border-transparent text-[#404040]"}`}
            onClick={() => setTab(value)}
          >
            {label}{role === "owner" && value !== "writing" && waiting[value] && <span className="ml-2 bg-[#eb6826] px-2 py-0.5 text-xs text-white">승인 대기</span>}
          </button>
        ))}
      </div>
      {tab === "writing" ? writingPanel : tab === "proposals" ? (board ? (
        <>
          <p className="mt-6 text-sm text-[var(--muted)]">{weekLabel(board.weekStart)}</p>
          <WeeklyProposals
            key={`${board.weekStart}-${board.stage}`}
            board={board}
            topics={plan?.approved ?? []}
            role={role}
            onToggle={handlers.onToggle}
            onOpinion={handlers.onOpinion}
            onSubmit={handlers.onSubmitBoard}
            onApprove={handlers.onApproveBoard}
            onReturn={handlers.onReturnBoard}
          />
        </>
      ) : emptyBoard) : (plan ? (
        <PlanTable
          plan={plan}
          keywords={keywords}
          role={role}
          onEdit={handlers.onEdit}
          onRemove={handlers.onRemove}
          onRestore={handlers.onRestore}
          onSubmit={handlers.onSubmitPlan}
          onApprove={handlers.onApprovePlan}
          onReturn={handlers.onReturnPlan}
          live={live}
          blog={blog}
        />
      ) : emptyPlan)}
    </>
  );
}
