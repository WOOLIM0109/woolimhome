// 테스트가 이 파일을 그대로 실행합니다. @/ 별칭 대신 상대 경로를 씁니다.
import { defaultCategoryFor, NEW_BLOG_SLOTS } from "../content-ops/category-writing.ts";
import { normalizeKeyword, type SearchIntent } from "../content-ops/search-intent.ts";
import type { BlogChannel, MonthlyPlan, PlannerKeyword, PlanTopic, PolicyChange, ReuseChannel } from "./types.ts";

/**
 * 다음 달 주제표 초안.
 *
 * 어느 날 어떤 검색어를 쓸지는 규칙으로 정하고, AI는 제목과 이유만 씁니다.
 * AI에게 통째로 맡기면 요일이나 검색어를 빠뜨려도 알아채기 어렵습니다.
 */

export type PlanSlot = { date: string; channel: BlogChannel; category: string };
export type FilledSlot = PlanSlot & { keyword: PlannerKeyword | null; earlier: PlanTopic[] };

/** 새 요일표대로 그 달의 글 자리를 폅니다. */
export function monthSlots(month: string): PlanSlot[] {
  const slots: PlanSlot[] = [];
  const day = new Date(`${month}-01T00:00:00Z`);
  while (day.toISOString().startsWith(month)) {
    const date = day.toISOString().slice(0, 10);
    for (const slot of NEW_BLOG_SLOTS.filter((item) => item.weekday === day.getUTCDay())) {
      slots.push({ date, channel: slot.channel as BlogChannel, category: defaultCategoryFor(slot, date) });
    }
    day.setUTCDate(day.getUTCDate() + 1);
  }
  return slots;
}

/**
 * 자리마다 검색어를 놓습니다.
 *
 * 이번 달에 안 쓴 것 → 문의가 온 것 → 쓴 지 오래된 것 → 많이 찾는 것 순서입니다.
 * 「브로슈어제작」과 「브로셔제작」처럼 같은 글이 되기 쉬운 말은 한 묶음으로 셉니다.
 * 검색어가 모자라면 같은 달에 두 번 놓지만, 편성표에서 바로 보이게 이유에 적습니다.
 */
export function assignKeywords(input: {
  slots: PlanSlot[]; keywords: PlannerKeyword[]; history: PlanTopic[]; inquiries?: Record<string, number>;
}): FilledSlot[] {
  const used = new Map<string, number>();
  const usedTopics = new Map<string, number>();
  const topicOf = (item: PlannerKeyword) => `${item.channel}|${item.topic || item.keyword}`;
  const members = new Map<string, Set<string>>();
  for (const item of input.keywords) members.set(topicOf(item), (members.get(topicOf(item)) || new Set()).add(item.keyword));
  const asked = new Map([...members].map(([topic, words]) => (
    [topic, [...words].reduce((sum, word) => sum + (input.inquiries?.[word] || 0), 0)])));
  // 묶음끼리는 대표 검색어로 견주고, 묶음 안에서도 대표를 먼저 씁니다.
  const lead = (item: PlannerKeyword) => (!item.topic || item.topic === item.keyword ? 1 : 0);
  return input.slots.map((slot) => {
    if (slot.category === "포트폴리오") return { ...slot, keyword: null, earlier: [] };
    const past = (item: PlannerKeyword) => input.history.filter((topic) => (
      topic.channel === slot.channel && topic.keyword && members.get(topicOf(item))?.has(topic.keyword)));
    const lastDate = (topics: PlanTopic[]) => topics.map((topic) => topic.date).sort().at(-1) || "";
    const lastTopic = (item: PlannerKeyword) => lastDate(past(item));
    const lastWord = (item: PlannerKeyword) => lastDate(past(item).filter((topic) => topic.keyword === item.keyword));
    const [keyword] = input.keywords
      .filter((item) => item.channel === slot.channel && item.category === slot.category)
      .sort((a, b) => (usedTopics.get(topicOf(a)) || 0) - (usedTopics.get(topicOf(b)) || 0)
        || (asked.get(topicOf(b)) || 0) - (asked.get(topicOf(a)) || 0)
        || lastTopic(a).localeCompare(lastTopic(b))
        || (used.get(a.keyword) || 0) - (used.get(b.keyword) || 0)
        || lastWord(a).localeCompare(lastWord(b))
        || lead(b) - lead(a)
        || b.monthlySearch - a.monthlySearch);
    if (!keyword) return { ...slot, keyword: null, earlier: [] };
    used.set(keyword.keyword, (used.get(keyword.keyword) || 0) + 1);
    usedTopics.set(topicOf(keyword), (usedTopics.get(topicOf(keyword)) || 0) + 1);
    return { ...slot, keyword, earlier: past(keyword).sort((a, b) => b.date.localeCompare(a.date)) };
  });
}

export function monthPlanPrompt(input: {
  month: string; today: string; slots: FilledSlot[]; intents: Record<string, SearchIntent>; policyChanges: PolicyChange[];
}) {
  const lines = input.slots.map((slot, index) => {
    if (!slot.keyword) return null;
    const intent = input.intents[normalizeKeyword(slot.keyword.keyword)];
    return `${index + 1}. ${slot.date} / ${slot.channel === "naver_design" ? "디자인" : "컨설팅"} / ${slot.category} / 검색어: ${slot.keyword.keyword}`
      + (intent ? `\n   찾는 사람의 질문: ${intent.question} / 답할 것: ${intent.mustAnswer.join(", ")}` : "")
      + (slot.earlier.length ? `\n   이미 쓴 제목: ${slot.earlier.slice(0, 3).map((topic) => topic.title).join(" | ")}` : "");
  }).filter(Boolean);
  return `당신은 울림컴퍼니 블로그의 편성 담당자입니다. 오늘은 ${input.today}이고, ${input.month} 글 제목을 정합니다.
울림컴퍼니는 정부지원사업·정책자금·기업인증 컨설팅과 PPT·회사소개서·IR·제안서 디자인을 합니다.

자리마다 제목 하나, 고른 이유 한 문장, 있으면 좋은 자료 0~2개를 정합니다.
- 검색어를 제목 앞쪽에 넣고 맞춤법대로 띄어 씁니다. 제목은 40자 안쪽입니다.
- 찾는 사람이 궁금한 것 하나에 답하는 제목을 씁니다. 「총정리」「완벽 가이드」는 쓰지 않습니다.
- 이미 쓴 제목이 있으면 다른 질문을 고릅니다. 말만 바꾼 같은 글이 되면 안 됩니다.
- 확정되지 않은 금액·날짜·접수 여부를 제목에 쓰지 않습니다.
- 자료는 직원이 구할 수 있는 것만 적습니다. 예: 오류 화면 캡처, 고치기 전후 한 쪽, 상담 사례 한두 줄. 없으면 비웁니다.
${input.policyChanges.length ? `\n[최근 제도 변화 — 확인 안 된 것은 확정처럼 쓰지 않는다]\n${input.policyChanges.map((change) => `- ${change.title}: ${change.detail} (${change.writing})`).join("\n")}\n` : ""}
[자리]
${lines.join("\n")}

JSON 하나만 답합니다.
{"topics":[{"number":1,"title":"","reason":"","materials":[]}]}`;
}

const REUSE: Record<string, ReuseChannel[]> = {
  "지원사업·사업계획서": ["homepage"], "공고 소식": ["threads"],
  "업체 찾는 키워드": ["instagram"], "만드는 법·양식": ["instagram"], "포트폴리오": ["instagram"],
};

function clean(value: unknown, limit: number) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, limit) : "";
}

/** AI가 제목을 못 쓴 자리는 검색어만 놓고 직원이 적게 합니다. 자리가 조용히 비지 않게 합니다. */
export function buildMonthPlan(month: string, slots: FilledSlot[], raw: string): MonthlyPlan {
  let rows: Record<string, unknown>[] = [];
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      const parsed = (JSON.parse(raw.slice(start, end + 1)) as { topics?: unknown }).topics;
      if (Array.isArray(parsed)) rows = parsed.filter((row) => row && typeof row === "object");
    } catch { /* 아래에서 직원이 적을 제목으로 채웁니다. */ }
  }
  const byNumber = new Map(rows.map((row) => [Number(row.number), row]));
  const seen = new Set<string>();
  const draft: PlanTopic[] = slots.map((slot, index) => {
    const base = {
      id: `${slot.date}-${slot.channel}`, date: slot.date, channel: slot.channel,
      category: slot.category, reuse: REUSE[slot.category] || [],
    };
    if (!slot.keyword) {
      return { ...base, keyword: null, monthlySearch: null, title: "실제 작업물에서 자동으로 고릅니다",
        reason: "완성된 작업물 중에서 겹치지 않는 것을 고릅니다.", materials: [], similarPost: null };
    }
    const row = byNumber.get(index + 1);
    const title = clean(row?.title, 80);
    const usable = title && !seen.has(title) && !slot.earlier.some((topic) => topic.title === title);
    if (usable) seen.add(title);
    const before = slot.earlier[0];
    return {
      ...base,
      keyword: slot.keyword.keyword, monthlySearch: slot.keyword.monthlySearch,
      title: usable ? title : `${slot.keyword.keyword} (제목을 적어 주세요)`,
      reason: (usable && clean(row?.reason, 200)) || "울림이 하는 일과 맞고 꾸준히 찾는 검색어입니다.",
      materials: usable && Array.isArray(row?.materials) ? row.materials.map((item) => clean(item, 60)).filter(Boolean).slice(0, 2) : [],
      similarPost: before ? { title: before.title, date: before.date, views: null } : null,
    };
  });
  return { month, draft, approved: [], stage: "staff", ownerNote: "" };
}
