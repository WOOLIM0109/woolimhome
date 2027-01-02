"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { monthLabel } from "@/lib/planner/labels";
import type { BlogChannel } from "@/lib/planner/types";
import type { PlannerState } from "@/lib/planner/store";
import WritingPanel from "./WritingPanel";
import PlannerView from "./PlannerView";
import RoleSwitch from "./RoleSwitch";
import type { PlannerRole } from "./WeeklyProposals";

type Loaded = PlannerState & { owner: boolean; mailed?: "sent" | "off" | "failed" | null };

async function read(response: Response): Promise<Loaded> {
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || "편성 자료를 불러오지 못했습니다.");
  return data as Loaded;
}

export default function PlannerWorkspace({ blog }: { blog?: BlogChannel }) {
  const [state, setState] = useState<Loaded | null>(null);
  const [role, setRole] = useState<PlannerRole | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const latest = useRef<Loaded | null>(null);
  // 의견 칸을 나오면서 바로 올리기를 누르면 저장 두 번이 겹칩니다. 줄을 세워 하나씩 보냅니다.
  const waiting = useRef(new Set<string>());
  const queue = useRef<Promise<void>>(Promise.resolve());

  const show = useCallback((next: Loaded) => {
    latest.current = next;
    setState(next);
  }, []);

  const load = useCallback(async (month?: string) => {
    const response = await fetch(`/api/admin/planner${month ? `?month=${month}` : ""}`, { cache: "no-store" });
    show(await read(response));
  }, [show]);

  const enqueue = useCallback((job: () => Promise<void>) => {
    queue.current = queue.current.then(async () => {
      setBusy(true);
      try {
        await job();
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "처리하지 못했습니다.");
      } finally {
        setBusy(false);
      }
    });
  }, []);

  useEffect(() => { enqueue(() => load()); }, [enqueue, load]);

  const act = (action: string, values: Record<string, unknown> = {}) => {
    // 저장하는 동안 화면을 잠그면 의견 칸을 나오며 누른 버튼이 먹히지 않습니다.
    // 대신 같은 요청이 이미 줄에 있으면 두 번째 누름을 흘려보냅니다.
    const key = `${action}:${JSON.stringify(values)}`;
    if (waiting.current.has(key)) return;
    waiting.current.add(key);
    enqueue(() => send(action, values).finally(() => waiting.current.delete(key)));
  };

  const send = async (action: string, values: Record<string, unknown>) => {
    const now = latest.current;
    if (!now) return;
    setError("");
    const response = await fetch("/api/admin/planner", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...values, action, month: now.month, planVersion: now.planVersion, boardVersion: now.boardVersion,
      }),
    });
    // 남이 먼저 고쳤으면 지금 내용을 다시 보여 주고 이유를 알립니다.
    if (response.status === 409) await load(now.month);
    show(await read(response));
  };

  const alert = error && <p className="mt-6 border border-red-200 bg-red-50 p-4 font-semibold text-red-700" role="alert">{error}</p>;
  if (!state) return alert || <p className="mt-8 text-[var(--muted)]">편성을 불러오는 중입니다.</p>;

  const shownRole: PlannerRole = state.owner ? role ?? "owner" : "staff";
  return (
    <div aria-busy={busy}>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2 text-sm" role="group" aria-label="달 고르기">
          {state.months.map((month) => (
            <button
              key={month}
              type="button"
              aria-pressed={state.month === month}
              className={`h-10 border px-4 font-bold ${state.month === month ? "border-[#262626] bg-[#262626] text-white" : "border-[var(--line)]"}`}
              onClick={() => enqueue(() => load(month))}
            >
              {monthLabel(month)}
            </button>
          ))}
        </div>
        {state.owner && <RoleSwitch role={shownRole} onChange={setRole} />}
      </div>
      <p className="mt-5 bg-[#f7f7f7] p-4 text-sm leading-6">
        <b>글쓰기 연결</b> 「글쓰기 기준」 탭에서 대표님이 새 기준으로 바꾸면, 승인된 편성 주제로 자동 글을 씁니다. 바꾸기 전에는 지금 방식대로 나갑니다.
        <span className="mt-1 block text-[var(--muted)]">소식지 자료: {state.knowledgeAsOf ? `${state.knowledgeAsOf} 기준` : "아직 올라오지 않았습니다"}</span>
      </p>
      {alert}
      {state.mailed && (
        <p className="mt-6 border border-[var(--line)] p-4 font-semibold" role="status">
          {state.mailed === "sent" ? "대표님께 승인 요청 메일을 보냈습니다." : "대표님께 올렸습니다. 알림 메일은 가지 않았으니 직접 말씀드려 주세요."}
        </p>
      )}
    <PlannerView
        key={state.month}
        role={shownRole}
        board={state.board}
        plan={state.plan}
        keywords={state.keywords}
        live
        blog={blog}
        writingPanel={<WritingPanel />}
        handlers={{
          onToggle: (id) => act("toggle-pick", { id }),
          onOpinion: (opinion) => act("save-opinion", { opinion }),
          onSubmitBoard: (opinion) => act("submit-board", { opinion }),
          onApproveBoard: (ids) => act("approve-board", { ids }),
          onReturnBoard: (note) => act("return-board", { note }),
          onEdit: (id, next) => act("edit-topic", { id, ...next }),
          onRemove: (id) => act("remove-topic", { id }),
          onRestore: (id) => act("restore-topic", { id }),
          onSubmitPlan: () => act("submit-plan"),
          onApprovePlan: () => act("approve-plan"),
          onReturnPlan: (note) => act("return-plan", { note }),
        }}
        emptyPlan={(
          <div className="mt-8 border border-[var(--line)] p-6">
            <p className="font-bold">{monthLabel(state.month)} 편성이 아직 없습니다.</p>
            {state.month === "2027-01" ? (
              <button type="button" className="btn-gradient mt-5 h-12 px-6 font-bold text-white" onClick={() => act("start-plan")}>초안 불러오기</button>
            ) : (
              <>
                <p className="mt-2 text-[var(--muted)]">매달 2일 새벽에 다음 달 초안이 저절로 만들어집니다. 직원 보고는 20일, 대표님 승인은 25일까지입니다. 먼저 보고 싶으면 아래를 눌러 주세요. 초안이라 승인 전에는 글에 쓰이지 않습니다.</p>
                <button type="button" disabled={busy} className="btn-gradient mt-5 h-12 px-6 font-bold text-white disabled:opacity-50" onClick={() => act("draft-plan")}>
                  {busy ? "짜는 중 (1~2분)" : `${monthLabel(state.month)} 초안 짜기`}
                </button>
              </>
            )}
          </div>
        )}
        emptyBoard={(
          <div className="mt-8 border border-[var(--line)] p-6">
            <p className="font-bold">이번 주 제안이 아직 없습니다.</p>
            {state.plan?.approved.length ? (
              <button type="button" className="btn-gradient mt-5 h-12 px-6 font-bold text-white" onClick={() => act("start-board")}>이번 주 제안 받기</button>
            ) : <p className="mt-2 text-[var(--muted)]">발행 일정이 승인되면 받을 수 있습니다.</p>}
          </div>
        )}
      />
    </div>
  );
}
