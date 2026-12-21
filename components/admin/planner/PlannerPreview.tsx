"use client";

import { useState } from "react";
import {
  approveBoard, approvePlan, editTopic, removeTopic, restoreTopic, returnBoard, returnPlan, submitBoard, submitPlan, togglePick,
} from "@/lib/planner/board";
import { DEMO_KEYWORDS, demoBoard, demoPlan } from "@/lib/planner/demo";
import PlannerView from "./PlannerView";
import RoleSwitch from "./RoleSwitch";
import type { PlannerRole } from "./WeeklyProposals";

/** 저장하지 않는 시험 화면입니다. 새로고침하면 처음으로 돌아갑니다. */
export default function PlannerPreview() {
  const [role, setRole] = useState<PlannerRole>("staff");
  const [round, setRound] = useState(0);
  const [state, setState] = useState(() => ({ board: demoBoard(), plan: demoPlan() }));

  return (
    <section className="back-office min-h-screen bg-white">
      <div className="border-b border-[var(--line)] bg-[#f7f7f7]">
        <div className="mx-auto flex max-w-[1080px] flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
          <p><b>시험 화면</b> 내용은 예시이고 저장되지 않습니다. 실제 블로그와 연결되어 있지 않습니다.</p>
          <div className="flex items-center gap-2">
            <RoleSwitch role={role} onChange={setRole} />
            <button
              type="button"
              className="h-10 px-2 font-semibold underline underline-offset-4"
              onClick={() => { setState({ board: demoBoard(), plan: demoPlan() }); setRole("staff"); setRound((value) => value + 1); }}
            >
              처음부터
            </button>
          </div>
        </div>
      </div>
      <div className="mx-auto max-w-[1080px] px-5 py-10">
        <h1 className="text-[clamp(28px,2.6vw,38px)] font-bold leading-[1.3]">콘텐츠 편성</h1>
        <PlannerView
          key={round}
          role={role}
          board={state.board}
          plan={state.plan}
          keywords={DEMO_KEYWORDS}
          handlers={{
            onToggle: (id) => setState((now) => ({ ...now, board: togglePick(now.board, id) })),
            onOpinion: (opinion) => setState((now) => ({ ...now, board: { ...now.board, opinion } })),
            onSubmitBoard: (opinion) => setState((now) => ({ ...now, board: submitBoard({ ...now.board, opinion }) })),
            onApproveBoard: (ids) => setState((now) => approveBoard(now.board, now.plan, ids)),
            onReturnBoard: (note) => setState((now) => ({ ...now, board: returnBoard(now.board, note) })),
            onEdit: (id, next) => setState((now) => ({ ...now, plan: editTopic(now.plan, id, next) })),
            onRemove: (id) => setState((now) => ({ ...now, plan: removeTopic(now.plan, id) })),
            onRestore: (id) => setState((now) => ({ ...now, plan: restoreTopic(now.plan, id) })),
            onSubmitPlan: () => setState((now) => ({ ...now, plan: submitPlan(now.plan) })),
            onApprovePlan: () => setState((now) => ({ ...now, plan: approvePlan(now.plan) })),
            onReturnPlan: (note) => setState((now) => ({ ...now, plan: returnPlan(now.plan, note) })),
          }}
        />
      </div>
    </section>
  );
}
