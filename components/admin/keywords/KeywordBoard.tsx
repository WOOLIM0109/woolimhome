"use client";

import { useCallback, useEffect, useState } from "react";
import { KEYWORD_CATEGORIES, type KeywordCandidate } from "@/lib/planner/keyword-report-rules";
import type { KeywordReport } from "@/lib/planner/keyword-report";
import type { BlogChannel } from "@/lib/planner/types";

const CHANNELS: Record<BlogChannel, string> = { naver_consulting: "컨설팅", naver_design: "디자인" };
const number = (value: number) => value.toLocaleString("ko-KR");

function change(now: number, before: number | null) {
  if (before === null) return "처음 조회";
  if (now === before) return "그대로";
  return `${now > before ? "▲" : "▼"} ${number(Math.abs(now - before))}`;
}

export default function KeywordBoard() {
  const [report, setReport] = useState<KeywordReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [group, setGroup] = useState("");

  const call = useCallback(async (body?: unknown) => {
    const response = await fetch("/api/admin/keywords", body
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      : { cache: "no-store" });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) throw new Error(data?.error || "검색어 자료를 불러오지 못했습니다.");
    return data as KeywordReport;
  }, []);

  useEffect(() => { call().then(setReport, (error) => setMessage(error.message)); }, [call]);

  const run = async (body: unknown, done: string) => {
    setBusy(true);
    setMessage("");
    try {
      setReport(await call(body));
      setMessage(done);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "처리하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };

  if (!report) return <p className="mt-8 text-[var(--muted)]">{message || "검색어를 불러오는 중입니다."}</p>;
  const groupOf = (row: { channel: BlogChannel; category: string }) => `${CHANNELS[row.channel]} · ${row.category}`;
  const groups = (Object.keys(CHANNELS) as BlogChannel[]).flatMap((channel) => KEYWORD_CATEGORIES[channel].map((category) => groupOf({ channel, category })));
  const rows = report.rows.filter((row) => !group || groupOf(row) === group);
  return (
    <>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-4 bg-[#f7f7f7] p-4 text-sm leading-6">
        <p>
          <b>마지막 조회</b> {report.checkedOn || "없음"}{report.previousOn && ` (비교: ${report.previousOn})`}
          {!report.ready && <span className="block font-semibold text-amber-800">네이버 검색광고 열쇠가 아직 연결되지 않았습니다. 연결 전에는 마지막 조회 값을 그대로 보여 줍니다.</span>}
        </p>
        <button type="button" disabled={busy || !report.ready} onClick={() => void run({ action: "refresh" }, "새로 조회했습니다.")}
          className="h-11 border border-[#262626] bg-white px-5 font-bold disabled:opacity-40">{busy ? "처리 중" : "지금 새로 조회"}</button>
      </div>
      {message && <p className="mt-4 text-sm font-semibold" role="status">{message}</p>}

      <h2 className="mt-10 text-lg font-bold">새로 다룰 만한 검색어 {report.candidates.length}개</h2>
      <p className="mt-1 text-sm text-[var(--muted)]">「목록에 넣기」를 누르면 다음 달 주제표를 짤 때 쓰입니다. 글이 바로 나가지는 않습니다.</p>
      {report.candidates.length ? (
        <ul className="mt-4 border-t border-[#262626]">
          {report.candidates.map((item) => (
            <Candidate key={`${item.channel}-${item.keyword}`} item={item} busy={busy}
              onDecide={(action, category) => void run({ action, category, channel: item.channel, keyword: item.keyword },
                action === "add" ? `「${item.keyword}」를 목록에 넣었습니다.` : `「${item.keyword}」를 뺐습니다.`)} />
          ))}
        </ul>
      ) : <p className="mt-4 border border-dashed border-[var(--line)] p-5 text-sm text-[var(--muted)]">새로 권할 검색어가 없습니다. 다음 조회 때 다시 찾습니다.</p>}

      <h2 className="mt-10 text-lg font-bold">지금 쓰는 검색어 {report.rows.length}개</h2>
      <p className="mt-1 text-sm text-[var(--muted)]">비슷한 말은 한 묶음으로 봅니다. 주제표를 짤 때 다른 묶음부터 고르므로 같은 달에 비슷한 글이 겹치지 않습니다.</p>
      <label className="mt-4 flex flex-wrap items-center gap-3 text-sm font-bold">
        분류
        <select className="h-10 border border-[var(--line)] px-2 font-normal" value={group} onChange={(event) => setGroup(event.target.value)}>
          <option value="">전체 {report.rows.length}개</option>
          {groups.map((name) => <option key={name} value={name}>{name} {report.rows.filter((row) => groupOf(row) === name).length}개</option>)}
        </select>
      </label>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="border-y border-[#262626]">
            <tr>{["검색어", "묶음", "분류", "한 달 검색", "지난번보다", "쓴 글", "문의(90일)"].map((label) => <th key={label} className="px-2 py-3">{label}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={`${row.channel}-${row.keyword}`} className="border-b border-[var(--line)]">
                <td className="px-2 py-3 font-bold">{row.keyword}</td>
                <td className="px-2 py-3 text-[var(--muted)]">{row.topic || row.keyword}</td>
                <td className="px-2 py-3 text-[var(--muted)]">{groupOf(row)}</td>
                <td className="px-2 py-3">{number(row.monthlySearch)}회</td>
                <td className="px-2 py-3">{change(row.monthlySearch, row.previous)}</td>
                <td className="px-2 py-3">{row.posts ? `${row.posts}편 (마지막 ${row.lastDate?.slice(5).replace("-", "/")})` : "없음"}</td>
                <td className="px-2 py-3">{row.inquiries ? `${row.inquiries}건` : "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Candidate({ item, busy, onDecide }: { item: KeywordCandidate; busy: boolean; onDecide: (action: "add" | "skip", category: string) => void }) {
  const [category, setCategory] = useState(item.category);
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] py-4">
      <div className="min-w-0 flex-1">
        <p><b>{item.keyword}</b> <span className="text-sm text-[var(--muted)]">{CHANNELS[item.channel]} · 한 달 {number(item.monthlySearch)}회</span></p>
        {item.reason && <p className="mt-1 text-sm">{item.reason}</p>}
      </div>
      <div className="flex flex-wrap gap-2 text-sm">
        <select aria-label={`${item.keyword} 분류`} className="h-10 border border-[var(--line)] px-2" value={category} onChange={(event) => setCategory(event.target.value)}>
          {KEYWORD_CATEGORIES[item.channel].map((option) => <option key={option}>{option}</option>)}
        </select>
        <button type="button" disabled={busy} className="h-10 bg-[#262626] px-4 font-bold text-white disabled:opacity-50" onClick={() => onDecide("add", category)}>목록에 넣기</button>
        <button type="button" disabled={busy} className="h-10 border border-[var(--line)] px-4 font-bold disabled:opacity-50" onClick={() => onDecide("skip", category)}>빼기</button>
      </div>
    </li>
  );
}
