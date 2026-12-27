"use client";

import { useEffect, useState } from "react";
import TopicTools from "./TopicTools";
import type { PlanImageView } from "./PlanImages";
import IntentBox from "./IntentBox";
import CaseNoteBox from "./CaseNoteBox";
import type { SearchIntent } from "@/lib/content-ops/search-intent";
import { clashingIds, planDifferences } from "@/lib/planner/board";
import { BLOG_LABELS, REUSE_CHANNELS, dayLabel, mondayOf, monthLabel, reuseLabel, weekLabel } from "@/lib/planner/labels";
import type { BlogChannel, EditableTopicFields, MonthlyPlan, PlannerKeyword, PlanTopic } from "@/lib/planner/types";
import ReviewBar from "./ReviewBar";
import type { PlannerRole } from "./WeeklyProposals";

function TopicEditor({
  topic,
  keywords,
  onSave,
  onClose,
}: {
  topic: PlanTopic;
  keywords: PlannerKeyword[];
  onSave: (next: Partial<EditableTopicFields>) => void;
  onClose: () => void;
}) {
  const [date, setDate] = useState(topic.date);
  const [keyword, setKeyword] = useState(topic.keyword || "");
  const [title, setTitle] = useState(topic.title);
  const [reuse, setReuse] = useState(topic.reuse);
  const options = keywords.filter((item) => item.channel === topic.channel);
  const listed = options.some((item) => item.keyword === topic.keyword);
  const month = topic.date.slice(0, 7);
  const lastDay = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
  const chosen = keyword === topic.keyword ? topic : options.find((item) => item.keyword === keyword) ?? topic;
  // 검색어만 바꾸고 제목을 그대로 두면 엉뚱한 글이 됩니다.
  const titleBehind = Boolean(keyword) && keyword !== topic.keyword && title === topic.title;

  return (
    <form
      className="grid gap-4 border-l-[3px] border-[#eb6826] bg-[#fafafa] p-5 sm:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault();
        onSave({ date, keyword: keyword || null, category: chosen.category, monthlySearch: chosen.monthlySearch, title: title.trim(), reuse });
      }}
    >
      <label className="block text-sm font-bold">
        날짜
        <input
          type="date"
          className="form-input mt-2 font-normal"
          required
          min={`${month}-01`}
          max={`${month}-${lastDay}`}
          value={date}
          onChange={(event) => setDate(event.target.value)}
        />
      </label>
      {topic.keyword && (
        <label className="block text-sm font-bold">
          검색어
          <select className="form-input mt-2 font-normal" value={keyword} onChange={(event) => setKeyword(event.target.value)}>
            {!listed && <option value={topic.keyword}>{topic.keyword} (월 {topic.monthlySearch?.toLocaleString("ko-KR")}회)</option>}
            {[...new Set(options.map((item) => item.category))].map((category) => (
              <optgroup key={category} label={category}>
                {options.filter((item) => item.category === category).map((item) => (
                  <option key={item.keyword} value={item.keyword}>{item.keyword} (월 {item.monthlySearch.toLocaleString("ko-KR")}회)</option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
      )}
      {topic.keyword && (
        <label className="block text-sm font-bold sm:col-span-2">
          제목
          <input className="form-input mt-2 font-normal" required value={title} onChange={(event) => setTitle(event.target.value)} />
          {titleBehind && <span className="mt-2 block text-[#b91c1c]">검색어가 바뀌었습니다. 제목도 맞게 고쳐 주세요.</span>}
        </label>
      )}
      <fieldset className="text-sm sm:col-span-2">
        <legend className="font-bold">다른 곳에도 쓰기</legend>
        <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
          {REUSE_CHANNELS.map((item) => (
            <label key={item.value} className="flex min-h-10 items-center gap-2">
              <input
                type="checkbox"
                className="h-5 w-5 accent-[#eb6826]"
                checked={reuse.includes(item.value)}
                onChange={() => setReuse((values) => (values.includes(item.value) ? values.filter((value) => value !== item.value) : [...values, item.value]))}
              />
              {item.label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex gap-3 sm:col-span-2">
        <button type="submit" className="h-11 bg-[#262626] px-5 font-bold text-white disabled:opacity-40" disabled={titleBehind || !title.trim()}>고친 내용 넣기</button>
        <button type="button" className="h-11 border border-[var(--line)] bg-white px-5 font-bold" onClick={onClose}>취소</button>
      </div>
    </form>
  );
}

function Differences({ plan }: { plan: MonthlyPlan }) {
  return (
    <ul className="mt-5 border-t border-[#262626]">
      {planDifferences(plan).map(({ id, type, before, after }) => {
        const shown = (after || before)!;
        return (
          <li key={id} className="border-b border-[var(--line)] py-4 text-sm leading-6">
            <b className="text-base">{BLOG_LABELS[shown.channel]} · {type === "removed" ? "뺌" : type === "added" ? "더함" : "바꿈"}</b>
            {before && <span className="block text-[var(--muted)]">지금: {dayLabel(before.date)} · {before.title} · 다시 쓰기 {reuseLabel(before)}</span>}
            {after && <span className="block font-semibold">바뀌면: {dayLabel(after.date)} · {after.title} · 다시 쓰기 {reuseLabel(after)}</span>}
          </li>
        );
      })}
    </ul>
  );
}

export default function PlanTable({
  plan,
  keywords,
  role,
  onEdit,
  onRemove,
  onRestore,
  onSubmit,
  onApprove,
  onReturn,
  live = false,
  blog,
}: {
  plan: MonthlyPlan;
  keywords: PlannerKeyword[];
  role: PlannerRole;
  onEdit: (id: string, next: Partial<EditableTopicFields>) => void;
  onRemove: (id: string) => void;
  onRestore: (id: string) => void;
  onSubmit: () => void;
  onApprove: () => void;
  onReturn: (note: string) => void;
  live?: boolean;
  blog?: BlogChannel;
}) {
  const [images, setImages] = useState<Record<string, PlanImageView[]>>({});
  const imageTopicKey = live ? [...new Set([...plan.draft, ...plan.approved].map((topic) => topic.id))].sort().join(",") : "";
  useEffect(() => {
    if (!imageTopicKey) return;
    let cancelled = false;
    void fetch(`/api/admin/planner/images?topicIds=${encodeURIComponent(imageTopicKey)}`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : { images: [] }))
      .then((payload: { images: PlanImageView[] }) => {
        if (cancelled) return;
        const grouped: Record<string, PlanImageView[]> = {};
        for (const image of payload.images || []) (grouped[image.topicId] ||= []).push(image);
        setImages(grouped);
      });
    return () => { cancelled = true; };
  }, [imageTopicKey]);
  const [intents, setIntents] = useState<Record<string, SearchIntent>>({});
  const intentKey = live ? [...new Set([...plan.draft, ...plan.approved].map((topic) => topic.keyword).filter(Boolean) as string[])]
    .map((keyword) => keyword.replace(/\s/g, "")).sort().join(",") : "";
  useEffect(() => {
    if (!intentKey) return;
    let cancelled = false;
    void fetch(`/api/admin/planner/intent?keywords=${encodeURIComponent(intentKey)}`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : { intents: {} }))
      .then((payload: { intents: Record<string, SearchIntent> }) => { if (!cancelled) setIntents(payload.intents || {}); });
    return () => { cancelled = true; };
  }, [intentKey]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!imageTopicKey) return;
    let cancelled = false;
    void fetch(`/api/admin/planner/notes?refs=${encodeURIComponent(imageTopicKey)}`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : { notes: {} }))
      .then((payload: { notes: Record<string, string> }) => { if (!cancelled) setNotes(payload.notes || {}); });
    return () => { cancelled = true; };
  }, [imageTopicKey]);
  const [filter, setFilter] = useState<BlogChannel | "all">(blog ?? "all");
  const [editingId, setEditingId] = useState<string | null>(null);
  const editable = role === "staff" && plan.stage === "staff";
  const reviewing = role === "owner" && plan.stage === "owner";
  // 첫 승인 전에는 견줄 편성이 없습니다. 전부 「더함」으로 보여 주는 것은 뜻이 없습니다.
  const first = plan.approved.length === 0;
  const differences = planDifferences(plan);
  const changed = new Map(first ? [] : differences.map((item) => [item.id, item.type]));
  const clashes = clashingIds(plan.draft);
  // 뺀 칸도 흐리게 남겨 두어야 되살릴 수 있습니다. 대표에게는 승인된 편성을 보여 줍니다.
  const removed = differences.flatMap((item) => (item.type === "removed" && item.before ? [item.before] : []));
  const source = role === "owner" && !first ? plan.approved : [...plan.draft, ...removed];
  const topics = source
    .filter((topic) => filter === "all" || topic.channel === filter)
    .sort((left, right) => left.date.localeCompare(right.date) || left.channel.localeCompare(right.channel));
  const weeks = [...new Set(topics.map((topic) => mondayOf(topic.date)))];

  return (
    <section className="mt-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2 className="text-2xl font-bold">{monthLabel(plan.month)} 편성</h2>
        <div className="flex gap-2" role="group" aria-label="블로그 고르기">
          {(["all", "naver_consulting", "naver_design"] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              className={`h-10 border px-4 text-sm font-bold ${filter === value ? "border-[#262626] bg-[#262626] text-white" : "border-[var(--line)]"}`}
              onClick={() => setFilter(value)}
            >
              {value === "all" ? "전체" : BLOG_LABELS[value]}
            </button>
          ))}
        </div>
      </div>

      {plan.ownerNote && (
        <p className="mt-5 border-l-[3px] border-[#eb6826] bg-[#fdf3ec] p-4"><b>대표님이 돌려보냈습니다.</b> {plan.ownerNote}</p>
      )}
      {role === "staff" && plan.stage === "owner" && (
        <p className="mt-5 bg-[#f7f7f7] p-4 font-semibold">대표님께 올렸습니다. {first ? "승인되면 이 달 편성으로 정해집니다." : "승인 전까지는 원래 편성대로 나갑니다."}</p>
      )}
      {editable && differences.length > 0 && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-4 bg-[#fdf3ec] p-4">
          <p className="font-semibold">{first ? `글 ${plan.draft.length}편의 초안입니다. 고친 뒤 대표님께 올려 주세요.` : `고친 칸이 ${differences.length}개 있습니다. 대표님이 승인해야 실제로 바뀝니다.`}</p>
          <button type="button" className="btn-gradient h-11 px-5 font-bold text-white" onClick={() => { setEditingId(null); onSubmit(); }}>대표님께 올리기</button>
        </div>
      )}
      {reviewing && (
        <div className="mt-6">
          <h3 className="text-lg font-bold">{first ? `직원이 올린 첫 편성 ${plan.draft.length}편` : `직원이 바꾼 것 ${differences.length}개`}</h3>
          {!first && <Differences plan={plan} />}
          <ReviewBar approveLabel="이대로 승인하기" onApprove={onApprove} onReturn={onReturn} />
          <h3 className="mt-10 text-lg font-bold">{first ? "올린 편성" : "지금 편성"}</h3>
        </div>
      )}

      {weeks.map((week) => (
        <div key={week} className="mt-8">
          <h3 className="border-b border-[#262626] pb-3 font-bold">{weekLabel(week)}</h3>
          <ul>
            {topics.filter((topic) => mondayOf(topic.date) === week).map((topic) => {
              const state = role === "staff" ? changed.get(topic.id) : undefined;
              const gone = state === "removed";
              return (
                <li key={topic.id} className="border-b border-[var(--line)]">
                  <div className={`grid gap-x-6 gap-y-2 py-4 md:grid-cols-[130px_minmax(0,1fr)_auto] ${gone ? "opacity-50" : ""}`}>
                    <div>
                      <b className="block whitespace-nowrap">{dayLabel(topic.date)}</b>
                      <span className={`text-sm font-bold ${topic.channel === "naver_design" ? "text-[#c2571a]" : "text-[#404040]"}`}>{BLOG_LABELS[topic.channel]}</span>
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm text-[var(--muted)]">
                        {topic.category}
                        {topic.keyword && ` · ${topic.keyword} 월 ${topic.monthlySearch?.toLocaleString("ko-KR") ?? "-"}회`}
                      </p>
                      <p className={`mt-1 font-bold ${gone ? "line-through" : ""}`}>{topic.keyword ? topic.title : "어떤 작업물을 쓸지 그날 자동으로 고릅니다"}</p>
                      {!topic.keyword && <p className="mt-1 text-sm text-[var(--muted)]">제목은 작업물이 정해진 뒤 새 기준(검색어 + 사례 이야기)으로 붙습니다. 사례 메모와 후기 이미지는 그 뒤 「검토 요청」의 글에서 넣습니다.</p>}
                      <p className="mt-1 text-sm text-[var(--muted)]">다시 쓰기: {reuseLabel(topic)}{topic.materials.length > 0 && ` · 있으면 좋은 것: ${topic.materials.join(", ")}`}</p>
                      {state && <p className="mt-2 text-sm font-bold text-[#c2571a]">{gone ? "뺀 칸 (승인 전)" : "고친 칸 (승인 전)"}</p>}
                      {!gone && clashes.has(topic.id) && role === "staff" && <p className="mt-2 text-sm font-bold text-[#b91c1c]">같은 날 같은 블로그에 글이 두 편입니다.</p>}
                      {topic.similarPost && !gone && (
                        <p className="mt-2 text-sm font-semibold text-[#b91c1c]">
                          비슷한 옛 글: {topic.similarPost.title}, {topic.similarPost.date}
                        </p>
                      )}
                    </div>
                    {editable && (
                      <div className="flex items-start gap-2">
                        {state && <button type="button" className="h-10 border border-[var(--line)] bg-white px-4 text-sm font-bold" onClick={() => { setEditingId(null); onRestore(topic.id); }}>되돌리기</button>}
                        {!gone && <button type="button" className="h-10 border border-[var(--line)] px-4 text-sm font-bold" aria-expanded={editingId === topic.id} onClick={() => setEditingId(editingId === topic.id ? null : topic.id)}>고치기</button>}
                        {!gone && <button type="button" className="h-10 px-3 text-sm font-bold text-[var(--muted)]" onClick={() => {
                          // 첫 편성에서는 견줄 원본이 없어 뺀 칸을 되살릴 수 없습니다.
                          if (first && !window.confirm(`「${topic.title}」을 뺄까요? 되돌릴 수 없습니다.`)) return;
                          setEditingId(null);
                          onRemove(topic.id);
                        }}>빼기</button>}
                      </div>
                    )}
                  </div>
                  {live && !gone && topic.keyword && (
                    <IntentBox
                      keyword={topic.keyword}
                      channel={topic.channel}
                      category={topic.category}
                      title={topic.title}
                      intent={intents[topic.keyword.replace(/\s/g, "")] || null}
                      onIntent={(keyword, next) => setIntents((current) => ({ ...current, [keyword.replace(/\s/g, "")]: next }))}
                    />
                  )}
                  {live && !gone && topic.keyword && (
                    <div className="mb-3 md:ml-[154px]">
                      <CaseNoteBox
                        noteRef={topic.id}
                        note={notes[topic.id] || ""}
                        hint={`${dayLabel(topic.date)} 오전 ${topic.channel === "naver_design" ? 9 : 10}시 전에 저장하면 글에 들어갑니다. 편성을 승인한 뒤에도 적을 수 있습니다.`}
                        onSaved={(ref, next) => setNotes((current) => ({ ...current, [ref]: next }))}
                      />
                    </div>
                  )}
                  {live && !gone && topic.keyword && (
                    <TopicTools
                      topicId={topic.id}
                      materials={topic.materials}
                      images={images[topic.id] || []}
                      canTrial
                      onImages={(id, next) => setImages((current) => ({ ...current, [id]: next }))}
                    />
                  )}
                  {editable && editingId === topic.id && !gone && (
                    <TopicEditor
                      topic={topic}
                      keywords={keywords}
                      onClose={() => setEditingId(null)}
                      onSave={(next) => { onEdit(topic.id, next); setEditingId(null); }}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}
