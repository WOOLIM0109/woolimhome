"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BLOG_LABELS, REUSE_CHANNELS } from "@/lib/planner/labels";
import type { ReuseChannel } from "@/lib/planner/types";
import type { ReuseDraft, ReuseItem } from "@/lib/reuse/store";
import SocialEditor from "./SocialEditor";

async function call<T>(body?: unknown): Promise<T> {
  const response = await fetch("/api/admin/reuse", body
    ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
    : { cache: "no-store" });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || "답이 오지 않았습니다. 화면을 새로 고쳐 확인해 주세요.");
  return data as T;
}

const day = (value: string) => new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", timeZone: "Asia/Seoul" }).format(new Date(value));

export default function ReuseBoard({ blog, only }: {
  /** 한 블로그의 글만 보여 줍니다. */
  blog?: ReuseItem["blog"];
  /** 쓸 곳을 하나로 정해 둡니다. 채널 메뉴에서 열 때 씁니다. */
  only?: ReuseChannel;
}) {
  const [items, setItems] = useState<ReuseItem[] | null>(null);
  const [message, setMessage] = useState("");
  const [plannedOnly, setPlannedOnly] = useState(false);
  const [openId, setOpenId] = useState("");

  useEffect(() => { call<{ items: ReuseItem[] }>().then((data) => setItems(data.items), (error) => setMessage(error.message)); }, []);

  if (!items) return <p className="mt-8 text-[var(--muted)]" role="status">{message || "글을 불러오는 중입니다."}</p>;
  const shown = items.filter((item) => (!blog || item.blog === blog)
    && (!plannedOnly || (only ? item.planned.includes(only) : item.planned.length > 0)));
  const replace = (id: string, draft: ReuseDraft) => setItems((current) => current!.map((item) => (item.id === id
    ? { ...item, drafts: [...item.drafts.filter((other) => other.channel !== draft.channel), draft] } : item)));

  return (
    <>
      <ol className="mt-6 list-decimal bg-[#f7f7f7] p-4 pl-9 text-sm leading-7">
        <li>{only ? "블로그 글을 고르고 만들기를 누릅니다. 1분 안팎 걸립니다." : "글을 고르고 쓸 곳을 누릅니다. 인스타그램과 스레드는 1분 안팎, 칼럼은 3~5분 걸립니다."}</li>
        <li>읽어 보고 고친 뒤 저장합니다. 노란 상자가 있으면 그 부분부터 확인합니다.</li>
        <li>{only ? "복사해서 앱에 직접 올립니다." : "복사해서 직접 올립니다. 칼럼은 비공개로 저장되며, 칼럼 화면에서 공개합니다."}</li>
      </ol>
      <label className="mt-5 flex items-center gap-2 text-sm font-semibold">
        <input type="checkbox" checked={plannedOnly} onChange={(event) => setPlannedOnly(event.target.checked)} />
        편성에서 「다시 쓰기」로 정한 글만 보기
      </label>
      {shown.length ? (
        <ul className="mt-4 border-t border-[#262626]">
          {shown.map((item) => (
            <Item key={item.id} item={item} only={only} open={openId === item.id}
              onToggle={() => setOpenId(openId === item.id ? "" : item.id)}
              onDraft={(draft) => replace(item.id, draft)} />
          ))}
        </ul>
      ) : (
        <p className="mt-4 border border-dashed border-[var(--line)] p-5 text-sm text-[var(--muted)]">
          {plannedOnly ? "편성에서 다시 쓰기로 정한 글이 아직 없습니다. 표시를 끄면 승인된 글이 모두 보입니다." : "승인된 블로그 글이 없습니다. 글을 승인하면 여기에 나옵니다."}
        </p>
      )}
    </>
  );
}

function Item({ item, only, open, onToggle, onDraft }: { item: ReuseItem; only?: ReuseChannel; open: boolean; onToggle: () => void; onDraft: (draft: ReuseDraft) => void }) {
  const [channel, setChannel] = useState<ReuseChannel>(only || item.planned[0] || "instagram");
  const [busy, setBusy] = useState<ReuseChannel | null>(null);
  const [message, setMessage] = useState("");
  const draft = item.drafts.find((other) => other.channel === channel);
  const label = REUSE_CHANNELS.find((other) => other.value === channel)!.label;
  const made = REUSE_CHANNELS.filter((other) => (!only || other.value === only) && item.drafts.some((one) => one.channel === other.value && (one.body || one.columnId)));
  const exists = Boolean(draft?.body || draft?.columnId);

  const create = async () => {
    if (exists && !window.confirm(channel === "homepage"
      ? "칼럼을 하나 더 씁니다. 앞서 만든 칼럼은 칼럼 목록에 그대로 남습니다. 계속할까요?"
      : `지금 있는 ${label} 글을 지우고 새로 씁니다. 고친 내용도 사라집니다. 계속할까요?`)) return;
    setBusy(channel);
    setMessage("");
    try {
      const data = await call<{ draft: ReuseDraft }>({ action: "create", id: item.id, channel });
      onDraft(data.draft);
      setMessage(`${label} 글을 만들었습니다. 읽어 보고 고쳐 주세요.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "만들지 못했습니다.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <li className="border-b border-[var(--line)]">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full flex-col gap-2 px-1 sm:flex-row sm:items-center sm:justify-between py-4 text-left hover:bg-[#fafafa]">
        <span className="min-w-0 flex-1">
          <span className="block font-bold">{item.title}</span>
          <span className="mt-1 block text-sm text-[var(--muted)]">
            {day(item.date)} · {BLOG_LABELS[item.blog]} 블로그
            {item.planned.length > 0 && ` · 편성: ${REUSE_CHANNELS.filter((other) => item.planned.includes(other.value)).map((other) => other.label).join(", ")}`}
          </span>
        </span>
        <span className="text-sm font-semibold">{!made.length ? "아직 없음" : only ? "만들어 둠" : `만든 글: ${made.map((other) => other.label).join(", ")}`}</span>
      </button>
      {open && (
        <div className="pb-6 pl-1">
          {!only && <div className="flex flex-wrap gap-2" role="group" aria-label="쓸 곳">
            {REUSE_CHANNELS.map((other) => (
              <button key={other.value} type="button" aria-pressed={channel === other.value} disabled={busy !== null}
                onClick={() => { setChannel(other.value); setMessage(""); }}
                className={`h-10 border px-4 text-sm font-bold disabled:opacity-50 ${channel === other.value ? "border-[#262626] bg-[#262626] text-white" : "border-[var(--line)] bg-white"}`}>
                {other.label}
              </button>
            ))}
          </div>}
          {channel === "homepage" && item.portfolio ? (
            <p className="mt-4 text-sm text-[var(--muted)]">포트폴리오 글은 칼럼으로 다시 쓰지 않습니다.</p>
          ) : (
            <>
              {channel === "homepage" && <p className="mt-4 text-sm leading-6 text-[var(--muted)]">블로그 글을 그대로 옮기지 않고, 같은 사람이 그다음에 궁금해할 것을 새로 씁니다.</p>}
              <button type="button" onClick={() => void create()} disabled={busy !== null}
                className="mt-4 h-11 bg-[#eb6826] px-5 text-sm font-bold text-white disabled:cursor-wait disabled:opacity-60">
                {busy ? (busy === "homepage" ? "쓰는 중입니다. 3~5분 걸립니다" : "쓰는 중입니다. 1분 안팎 걸립니다") : exists ? `${label} 새로 쓰기` : `${label} 만들기`}
              </button>
            </>
          )}
          {message && <p className="mt-3 text-sm font-semibold" role="status">{message}</p>}
          {draft?.columnId && (
            <p className="mt-4 text-sm">
              비공개 칼럼: <Link className="font-bold underline" href={`/admin/columns/edit/${draft.columnId}`}>{draft.columnTitle || "칼럼 열기"}</Link>
            </p>
          )}
          {draft?.body && (
            <SocialEditor key={`${channel}-${draft.updatedAt}`} draft={draft} disabled={busy !== null}
              onSave={async (body) => {
                const data = await call<{ draft: ReuseDraft }>({ action: "save", id: item.id, channel, body });
                onDraft(data.draft);
                setMessage("저장했습니다.");
              }} />
          )}
        </div>
      )}
    </li>
  );
}
