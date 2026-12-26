"use client";

import { useState } from "react";
import { captionText, LIMITS, type InstagramBody, type SocialBody } from "@/lib/reuse/rules";
import type { ReuseDraft } from "@/lib/reuse/store";

function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState("");
  return (
    <button type="button" className="h-9 border border-[var(--line)] bg-white px-3 text-sm font-bold"
      onClick={() => {
        navigator.clipboard.writeText(text).then(() => setState("복사했습니다"), () => setState("복사하지 못했습니다"));
        window.setTimeout(() => setState(""), 2000);
      }}>
      <span aria-live="polite">{state || label}</span>
    </button>
  );
}

function Count({ now, max }: { now: number; max: number }) {
  return <span className={`text-xs ${now > max ? "font-bold text-red-700" : "text-[var(--muted)]"}`}>{now} / {max}자</span>;
}

export default function SocialEditor({ draft, disabled, onSave }: { draft: ReuseDraft; disabled: boolean; onSave: (body: SocialBody) => Promise<void> }) {
  const [body, setBody] = useState<SocialBody>(draft.body!);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const changed = JSON.stringify(body) !== JSON.stringify(draft.body);

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      await onSave(body);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "저장하지 못했습니다.");
      setSaving(false);
    }
  };

  return (
    <div className="mt-5">
      {draft.warnings.length > 0 && (
        <div className="mb-4 border border-amber-300 bg-amber-50 p-4 text-sm leading-6 text-amber-950">
          <b>올리기 전에 확인해 주세요</b>
          <ul className="mt-1 list-disc pl-5">{draft.warnings.map((item) => <li key={item}>{item}</li>)}</ul>
        </div>
      )}
      {"posts" in body ? (
        <ol className="space-y-4">
          {body.posts.map((post, index) => (
            <li key={index}>
              <div className="mb-1 flex items-center justify-between gap-3">
                <label htmlFor={`post-${index}`} className="text-sm font-bold">{index + 1}편</label>
                <span className="flex items-center gap-3"><Count now={post.length} max={LIMITS.post} /><CopyButton text={post} label="복사" /></span>
              </div>
              <textarea id={`post-${index}`} rows={6} value={post} className="w-full border border-[var(--line)] p-3 text-sm leading-6"
                onChange={(event) => setBody({ posts: body.posts.map((other, at) => (at === index ? event.target.value : other)) })} />
            </li>
          ))}
        </ol>
      ) : <Instagram body={body} onChange={setBody} />}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" disabled={disabled || saving || !changed} onClick={() => void save()}
          className="h-11 border border-[#262626] bg-white px-5 text-sm font-bold disabled:opacity-40">{saving ? "저장 중" : "고친 내용 저장"}</button>
        {changed && <span className="text-sm text-[var(--muted)]">아직 저장하지 않았습니다.</span>}
        {error && <span className="text-sm font-semibold text-red-700" role="alert">{error}</span>}
      </div>
    </div>
  );
}

function Instagram({ body, onChange }: { body: InstagramBody; onChange: (body: InstagramBody) => void }) {
  const card = (index: number, value: Partial<InstagramBody["cards"][number]>) => onChange({
    ...body, cards: body.cards.map((other, at) => (at === index ? { ...other, ...value } : other)),
  });
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-bold">카드에 넣을 글 {body.cards.length}장</p>
        <CopyButton label="카드 글 모두 복사" text={body.cards.map((item, index) => `[${index + 1}]\n${item.title}\n${item.text}`.trim()).join("\n\n")} />
      </div>
      <ol className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {body.cards.map((item, index) => (
          <li key={index} className="border border-[var(--line)] bg-[#fdf3ec] p-4">
            <p className="text-xs font-bold text-[#9a4414]">{index + 1}번 카드</p>
            <textarea aria-label={`${index + 1}번 카드 제목`} rows={2} maxLength={LIMITS.cardTitle} value={item.title}
              onChange={(event) => card(index, { title: event.target.value })}
              className="mt-2 w-full resize-none border border-transparent bg-transparent text-lg font-bold leading-7 focus:border-[#262626] focus:bg-white" />
            <textarea aria-label={`${index + 1}번 카드 설명`} rows={4} maxLength={LIMITS.cardText} value={item.text}
              onChange={(event) => card(index, { text: event.target.value })}
              className="mt-1 w-full resize-none border border-transparent bg-transparent text-sm leading-6 focus:border-[#262626] focus:bg-white" />
          </li>
        ))}
      </ol>
      <div className="mb-1 mt-5 flex items-center justify-between gap-3">
        <label htmlFor="caption" className="text-sm font-bold">카드 아래에 붙는 글</label>
        <span className="flex items-center gap-3"><Count now={captionText(body).length} max={LIMITS.caption} /><CopyButton text={captionText(body)} label="해시태그까지 복사" /></span>
      </div>
      <textarea id="caption" rows={9} value={body.caption} onChange={(event) => onChange({ ...body, caption: event.target.value })}
        className="w-full border border-[var(--line)] p-3 text-sm leading-6" />
      <label htmlFor="hashtags" className="mb-1 mt-3 block text-sm font-bold">해시태그 (띄어쓰기로 나눕니다)</label>
      <input id="hashtags" value={body.hashtags.map((tag) => `#${tag}`).join(" ")} className="h-11 w-full border border-[var(--line)] px-3 text-sm"
        onChange={(event) => onChange({ ...body, hashtags: event.target.value.split(" ").map((tag) => tag.replace(/#/g, "")) })} />
    </>
  );
}
