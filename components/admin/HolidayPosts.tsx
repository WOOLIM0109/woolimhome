"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { holidayDayLabel, type HolidayPostView } from "@/lib/content-ops/holiday-ahead";

const BLOG: Record<string, string> = { naver_consulting: "컨설팅 블로그", naver_design: "디자인 블로그" };
const STATE: Record<HolidayPostView["state"], string> = {
  none: "아직 안 만듦", making: "만드는 중", held: "보류됨 · 채널 화면에서 확인", ready: "",
};
const keyOf = (post: HolidayPostView) => `${post.date}-${post.slotKey}`;

function titleOf(post: HolidayPostView) {
  if (post.title) return `「${post.title}」`;
  return post.format === "portfolio" ? "포트폴리오 글 (작업물도 미리 골라 둡니다)" : "그날 요일에 맞는 주제로 씁니다";
}

/** 쉬는 날 나갈 글을 미리 챙기는 창과 안내 줄. 검토 화면이 비어도 남아 있어야 해서 상태를 따로 둡니다. */
export function useHolidayPosts(showBanner: boolean) {
  const [posts, setPosts] = useState<HolidayPostView[]>([]);
  const [asking, setAsking] = useState<{ posts: HolidayPostView[]; after: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [problem, setProblem] = useState("");

  const read = useCallback(async (query = "") => {
    const response = await fetch(`/api/admin/holiday-posts${query}`, { cache: "no-store" });
    const data = await response.json().catch(() => null);
    if (!response.ok || !Array.isArray(data?.posts)) throw new Error(data?.error || "공휴일 글을 확인하지 못했습니다.");
    return data.posts as HolidayPostView[];
  }, []);

  const refresh = useCallback(async () => {
    if (!showBanner) return;
    try { setPosts(await read()); } catch { /* 안내 줄만 빠집니다. 검토는 그대로 할 수 있습니다. */ }
  }, [read, showBanner]);

  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  /** 발행을 승인한 뒤 부릅니다. 그 블로그의 다음 글이 쉬는 날이면 창을 띄웁니다. */
  const ask = useCallback(async (channel: string, scheduledAt: string | null) => {
    if (!BLOG[channel]) return;
    try {
      const params = new URLSearchParams({ channel, ...(scheduledAt ? { after: scheduledAt } : {}) });
      const waiting = (await read(`?${params}`)).filter((post) => post.state === "none");
      if (waiting.length) setAsking({ posts: waiting, after: scheduledAt });
    } catch { /* 승인은 이미 끝났습니다. 안내 줄에서 다시 챙길 수 있습니다. */ }
  }, [read]);

  const make = useCallback(async (targets: HolidayPostView[], after: string | null) => {
    setBusy(true);
    setProblem("");
    setMessage("");
    const failures: string[] = [];
    for (const post of targets) {
      try {
        const response = await fetch("/api/admin/holiday-posts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ date: post.date, slotKey: post.slotKey, after }),
        });
        const data = await response.json().catch(() => null);
        if (!response.ok) failures.push(`${holidayDayLabel(post.date)} ${data?.error || "글을 만들지 못했습니다."}`);
      } catch {
        failures.push(`${holidayDayLabel(post.date)} 연결이 끊겼습니다. 다시 눌러 주세요.`);
      }
    }
    if (failures.length < targets.length) {
      setMessage("공휴일 글을 만들기 시작했습니다. 다 되면 「검토 요청」 맨 위에 올라옵니다. 이 화면은 닫아도 됩니다.");
    }
    setProblem(failures.join(" "));
    setAsking(null);
    setBusy(false);
    await refresh();
  }, [refresh]);

  const waiting = posts.filter((post) => post.state === "none");
  const element = (
    <>
      {message && <p className="rounded-xl bg-emerald-50 p-4 text-sm font-bold text-emerald-900" role="status">{message}</p>}
      {problem && <p className="rounded-xl bg-red-50 p-4 text-sm font-bold text-red-700" role="alert">{problem}</p>}
      {showBanner && posts.length > 0 && (
        <section className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950" aria-label="공휴일 글 안내">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-bold">공휴일에 나갈 글을 미리 챙겨 주세요</p>
              <ul className="mt-2 space-y-1 text-sm">
                {posts.map((post) => (
                  <li key={keyOf(post)}>
                    <strong>{holidayDayLabel(post.date)} {post.holiday} · {BLOG[post.channel]}</strong>
                    {` ${titleOf(post)} · ${STATE[post.state]}`}
                  </li>
                ))}
              </ul>
            </div>
            {waiting.length > 0 && (
              <button type="button" disabled={busy} onClick={() => void make(waiting, null)}
                className="shrink-0 rounded-xl bg-amber-600 px-4 py-3 text-sm font-bold text-white hover:bg-amber-700 disabled:cursor-wait disabled:opacity-60">
                {busy ? "맡기는 중…" : "지금 글 만들기"}
              </button>
            )}
          </div>
        </section>
      )}
      {asking && (
        <HolidayDialog posts={asking.posts} busy={busy}
          onMake={() => void make(asking.posts, asking.after)}
          onLater={() => { setAsking(null); void refresh(); }} />
      )}
    </>
  );
  return { ask, refresh, element };
}

function HolidayDialog({ posts, busy, onMake, onLater }: {
  posts: HolidayPostView[]; busy: boolean; onMake: () => void; onLater: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby="holiday-posts-title"
      onCancel={(event) => { event.preventDefault(); if (!busy) onLater(); }}
      className="m-auto w-[min(92vw,520px)] rounded-2xl border border-[var(--line)] bg-white p-6 text-[var(--foreground)] shadow-xl backdrop:bg-black/40 sm:p-7">
      <h2 id="holiday-posts-title" className="text-xl font-bold">다음 글은 공휴일에 나갑니다</h2>
      <ul className="mt-4 space-y-2">
        {posts.map((post) => (
          <li key={keyOf(post)} className="rounded-xl bg-amber-50 p-4">
            <p className="text-sm font-bold text-amber-900">{holidayDayLabel(post.date)} {post.holiday} · {BLOG[post.channel]}</p>
            <p className="mt-1 font-bold">{titleOf(post)}</p>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-sm leading-7">
        쉬는 날에는 승인할 수 없으니 미리 예약해 두어야 합니다.<br />
        지금 글을 만들어 둘까요? 다 되면 읽어 보고 승인해 주세요.
      </p>
      <div className="mt-5 flex flex-wrap gap-2">
        <button type="button" autoFocus disabled={busy} onClick={onMake}
          className="btn-gradient rounded-xl px-5 py-3 text-sm font-bold text-white disabled:cursor-wait disabled:opacity-60">
          {busy ? "맡기는 중…" : "지금 글 만들기"}
        </button>
        <button type="button" disabled={busy} onClick={onLater}
          className="rounded-xl border border-[var(--line)] px-5 py-3 text-sm font-bold disabled:opacity-60">나중에 하기</button>
      </div>
    </dialog>
  );
}
