import type { BlogChannel, PlanTopic, PolicyChange, ProposalKind, ReuseChannel } from "./types.ts";

export const BLOG_LABELS: Record<BlogChannel, string> = {
  naver_consulting: "컨설팅",
  naver_design: "디자인",
};

export const REUSE_CHANNELS: { value: ReuseChannel; label: string }[] = [
  { value: "homepage", label: "홈페이지 칼럼" },
  { value: "instagram", label: "인스타그램" },
  { value: "threads", label: "스레드" },
];

export const POLICY_STATUS_LABELS: Record<PolicyChange["status"], string> = {
  confirmed: "확정",
  reported: "보도 기준",
  unknown: "미확인",
};

export const PROPOSAL_GROUPS: { kind: ProposalKind; title: string; description: string }[] = [
  { kind: "topic", title: "글 주제가 이렇게 바뀝니다", description: "고른 것만 발행 일정에 들어갑니다." },
  { kind: "style", title: "글쓰기 방식이 이렇게 바뀝니다", description: "앞으로 쓰는 모든 글에 적용됩니다." },
  { kind: "task", title: "사람이 할 일", description: "AI가 대신할 수 없는 일입니다. 안 해도 글은 나갑니다." },
];

export function dayLabel(date: string) {
  return new Intl.DateTimeFormat("ko-KR", {
    month: "long", day: "numeric", weekday: "short", timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

export function reuseLabel(topic: PlanTopic) {
  return REUSE_CHANNELS.filter((item) => topic.reuse.includes(item.value))
    .map((item) => item.label).join(", ") || "없음";
}

export function monthLabel(month: string) {
  return `${month.slice(0, 4)}년 ${Number(month.slice(5))}월`;
}

export function weekLabel(weekStart: string) {
  return `${dayLabel(weekStart).replace(/ \(.*\)$/, "")} 주`;
}

/** 그 주 월요일. 편성표를 주 단위로 묶을 때 씁니다. */
export function mondayOf(date: string) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() - ((value.getUTCDay() + 6) % 7));
  return value.toISOString().slice(0, 10);
}
