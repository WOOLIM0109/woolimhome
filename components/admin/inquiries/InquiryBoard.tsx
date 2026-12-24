"use client";

import { useCallback, useEffect, useState } from "react";
import { countInquiries, HEARD_OPTIONS, inquiryOrigin, ROUTES, type Inquiry } from "@/lib/inquiries/source";

type Post = { key: string; title: string; date: string };
const EMPTY = { route: "kakao", heard: "", from: "", category: "" };

export default function InquiryBoard() {
  const [items, setItems] = useState<Inquiry[] | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const call = useCallback(async (init?: RequestInit, query = "") => {
    const response = await fetch(`/api/admin/inquiries${query}`, { cache: "no-store", ...init });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.error || "문의 기록을 불러오지 못했습니다.");
    return data;
  }, []);

  const load = useCallback(async () => {
    const data = await call();
    setItems(data.items);
    setPosts(data.posts);
  }, [call]);

  useEffect(() => {
    call().then((data) => { setItems(data.items); setPosts(data.posts); }, (error) => setMessage(error.message));
  }, [call]);

  const run = async (job: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setMessage("");
    try {
      await job();
      await load();
      setMessage(done);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "처리하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await call({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
      setForm(EMPTY);
    }, "적었습니다.");
  };

  const counts = countInquiries(items || []);
  return (
    <>
      <form onSubmit={save} className="mt-8 border border-[var(--line)] p-6">
        <h2 className="text-lg font-bold">카톡·전화로 온 문의 적기</h2>
        <p className="mt-1 text-sm text-[var(--muted)]">상담요청서와 홈페이지 문의는 저절로 들어옵니다. 고객 이름과 연락처는 적지 않습니다.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-bold">문의가 온 곳
            <select className="input mt-1" value={form.route} onChange={(event) => setForm({ ...form, route: event.target.value })}>
              {(["kakao", "phone", "other"] as const).map((route) => <option key={route} value={route}>{ROUTES[route]}</option>)}
            </select>
          </label>
          <label className="text-sm font-bold">어떻게 알고 오셨는지
            <select className="input mt-1" value={form.heard} onChange={(event) => setForm({ ...form, heard: event.target.value })}>
              <option value="">모름</option>
              {HEARD_OPTIONS.map((option) => <option key={option}>{option}</option>)}
            </select>
          </label>
          <label className="text-sm font-bold">보고 온 글 (알 때만)
            <select className="input mt-1" value={form.from} onChange={(event) => setForm({ ...form, from: event.target.value })}>
              <option value="">모름</option>
              {posts.map((post) => <option key={post.key} value={post.key}>{post.date.slice(5).replace("-", "/")} {post.title}</option>)}
            </select>
          </label>
          <label className="text-sm font-bold">무엇을 물었는지 (한마디)
            <input className="input mt-1" maxLength={60} value={form.category} placeholder="예: 정책자금, 회사소개서" onChange={(event) => setForm({ ...form, category: event.target.value })} />
          </label>
        </div>
        <button disabled={busy} className="btn-gradient mt-5 h-12 px-6 font-bold text-white disabled:opacity-50">{busy ? "적는 중" : "적기"}</button>
        {message && <p className="mt-3 text-sm font-semibold" role="status">{message}</p>}
      </form>

      {items && (
        <>
          <div className="mt-8 grid gap-6 lg:grid-cols-2">
            <Tally title="어디서 알고 왔나" rows={counts.origins} empty="아직 들어온 문의가 없습니다." />
            <Tally title="문의가 온 글" rows={counts.posts} empty="아직 글에서 온 문의가 없습니다." />
          </div>
          <h2 className="mt-10 text-lg font-bold">최근 90일 문의 {items.length}건</h2>
          <ul className="mt-3 border-t border-[#262626]">
            {items.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] py-3 text-sm">
                <span>
                  <b>{new Date(item.received_at).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric" })}</b>
                  {" · "}{ROUTES[item.route]}{" · "}{inquiryOrigin(item)}{item.category && ` · ${item.category}`}
                  {item.source_key && <span className="block text-[var(--muted)]">{item.title || item.source_key}</span>}
                </span>
                {item.created_by && (
                  <button type="button" disabled={busy} className="underline underline-offset-4" onClick={() => {
                    if (window.confirm("이 기록을 지울까요? 되돌릴 수 없습니다.")) void run(() => call({ method: "DELETE" }, `?id=${item.id}`), "지웠습니다.");
                  }}>지우기</button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function Tally({ title, rows, empty }: { title: string; rows: { label: string; count: number }[]; empty: string }) {
  return (
    <section className="border border-[var(--line)] p-6">
      <h2 className="text-lg font-bold">{title}</h2>
      {rows.length ? (
        <ol className="mt-3">
          {rows.slice(0, 10).map((row) => (
            <li key={row.label} className="flex justify-between gap-4 border-b border-[var(--line)] py-2 last:border-0">
              <span className="min-w-0 break-words">{row.label}</span><b className="shrink-0">{row.count}건</b>
            </li>
          ))}
        </ol>
      ) : <p className="mt-3 text-sm text-[var(--muted)]">{empty}</p>}
    </section>
  );
}
