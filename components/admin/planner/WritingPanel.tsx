"use client";

import { useCallback, useEffect, useState } from "react";
import type { TrialPair, TrialPost } from "@/lib/planner/writing-trials";

type State = { mode: "old" | "new"; changedAt: string | null; pairs: TrialPair[]; owner: boolean };

function Post({ label, post }: { label: string; post: TrialPost | null }) {
  return (
    <div className="min-w-0 border border-[var(--line)] p-5">
      <p className="text-sm font-bold text-[var(--muted)]">{label}</p>
      {post ? (
        <>
          <h4 className="mt-2 text-lg font-bold leading-snug">{post.title}</h4>
          <p className="mt-1 text-xs text-[var(--muted)]">공백 제외 {post.plainLength.toLocaleString("ko-KR")}자 · FAQ {post.faq.length}개</p>
          <div className="column-body mt-4 max-h-[640px] overflow-y-auto border-t border-[var(--line)] pt-4 text-[15px]" dangerouslySetInnerHTML={{ __html: post.html }} />
        </>
      ) : <p className="mt-2 text-[var(--muted)]">비교할 글이 없습니다.</p>}
    </div>
  );
}

/** 새 글쓰기 기준: 시험 글을 지금 글과 나란히 보고, 대표가 전환합니다. */
export default function WritingPanel() {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    const response = await fetch("/api/admin/planner/writing", { cache: "no-store" });
    const payload = await response.json();
    if (!response.ok) { setError(payload.error || "불러오지 못했습니다."); return; }
    setState(payload);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function switchTo(mode: "old" | "new") {
    const text = mode === "new"
      ? "새 글쓰기 기준으로 바꿀까요?\n\n지금부터 자동으로 쓰는 블로그 글이 편성표 주제와 새 순서로 쓰이고, 요일표가 컨설팅 월·수·목·금, 디자인 화·수·목으로 바뀝니다. 포트폴리오 글도 검색어와 사례 이야기 순서로 쓰고, 홈페이지 칼럼도 새 기준으로 씁니다. 이미 써 둔 글은 그대로입니다."
      : "예전 기준으로 되돌릴까요? 다음 자동 글부터 예전 방식과 요일표로 돌아갑니다. 홈페이지 칼럼도 함께 돌아갑니다.";
    if (!window.confirm(text)) return;
    setBusy(true);
    const response = await fetch("/api/admin/planner/writing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "switch", mode }),
    });
    const payload = await response.json();
    setBusy(false);
    if (!response.ok) { setError(payload.error || "바꾸지 못했습니다."); return; }
    setState(payload);
  }

  async function portfolioTrial() {
    if (!window.confirm("가장 최근 포트폴리오(목업까지 끝난 것)로 새 기준 시험 글을 씁니다. 3~4분 걸리고 AI 비용이 듭니다. 원래 글은 그대로 두고, 시험 글은 발행하지 않습니다.")) return;
    setBusy(true);
    setError("");
    setNote("포트폴리오 시험 글을 쓰고 있습니다. 창을 닫지 마세요. (3~4분)");
    try {
      const response = await fetch("/api/admin/planner/writing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "portfolioTrial" }),
      });
      const payload = await response.json();
      if (payload.pairs) setState(payload);
      if (!response.ok || payload.error) setError(payload.error || "시험 글을 쓰지 못했습니다.");
    } catch {
      setError("연결이 끊겼습니다. 잠시 뒤 새로고침해서 다 써졌는지 확인해 주세요.");
    } finally {
      setBusy(false);
      setNote("");
    }
  }

  if (!state) return <p className="mt-8 text-[var(--muted)]">{error || "불러오는 중…"}</p>;
  return (
    <section className="mt-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-l-[3px] border-[#eb6826] bg-[#fdf3ec] p-5">
        <div>
          <p className="text-lg font-bold">지금 기준: {state.mode === "new" ? "새 글쓰기 기준" : "예전 기준"}</p>
          <p className="mt-1 text-sm leading-6">
            {state.mode === "new"
              ? "자동 글은 승인된 편성표 주제로, 카테고리별 순서에 맞춰 쓰고 끝에 카톡 안내를 붙입니다."
              : "아직 예전 방식(3,500자·소제목 3개·FAQ 3개)으로 씁니다. 아래 시험 글을 보고 바꿔 주세요."}
          </p>
        </div>
        {state.owner ? (
          <button type="button" disabled={busy} className={`h-12 px-6 font-bold disabled:opacity-50 ${state.mode === "new" ? "border border-[var(--line)] bg-white" : "btn-gradient text-white"}`} onClick={() => void switchTo(state.mode === "new" ? "old" : "new")}>
            {state.mode === "new" ? "예전 기준으로 되돌리기" : "새 기준으로 바꾸기"}
          </button>
        ) : <p className="text-sm font-semibold">바꾸기는 대표님만 할 수 있습니다.</p>}
      </div>
      {error && <p role="alert" className="mt-4 font-bold text-[#b91c1c]">{error}</p>}
      <h3 className="mt-8 text-lg font-bold">시험 글과 지금 글 비교</h3>
      <p className="mt-1 text-sm text-[var(--muted)]">시험 글은 「발행 일정」 탭의 칸마다 있는 「새 기준 시험 글 쓰기」로 만듭니다. 발행하지 않습니다.</p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy} className="h-10 border border-[var(--line)] px-4 text-sm font-bold disabled:opacity-50" onClick={() => void portfolioTrial()}>
          최근 포트폴리오로 시험 글 쓰기
        </button>
        <span className="text-sm text-[var(--muted)]">포트폴리오는 편성 칸이 없어 여기서 씁니다. 같은 작업물의 원래 글과 비교합니다.</span>
      </div>
      {note && <p role="status" className="mt-2 text-sm font-semibold text-[#c2571a]">{note}</p>}
      {state.pairs.length === 0 && <p className="mt-5 bg-[#f7f7f7] p-4">아직 시험 글이 없습니다.</p>}
      {state.pairs.map((pair) => (
        <div key={pair.topicId} className="mt-6">
          <p className="font-bold">{pair.topicId.startsWith("portfolio-") ? "디자인 · 포트폴리오 · 같은 작업물의 원래 글과 비교" : `${pair.topicId.slice(0, 10)} · ${pair.channel === "naver_design" ? "디자인" : "컨설팅"} · ${pair.category}`}</p>
          <p className="mt-1 text-sm text-[var(--muted)]">{pair.question ? `이 글이 답한 질문: ${pair.question}` : "검색 의도를 정하기 전에 쓴 시험 글입니다. 다시 써 보세요."}</p>
          {pair.error ? <p className="mt-2 font-semibold text-[#b91c1c]">{pair.error}</p>
            : pair.status === "creating" ? <p className="mt-2 text-[var(--muted)]">쓰는 중입니다. 잠시 뒤 새로 고쳐 주세요.</p>
              : (
                <div className="mt-3 grid gap-4 lg:grid-cols-2">
                  <Post label="새 기준 시험 글" post={pair.trial} />
                  <Post label="지금 기준 최근 글" post={pair.current} />
                </div>
              )}
        </div>
      ))}
    </section>
  );
}
