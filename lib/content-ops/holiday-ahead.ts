import type { ContentChannel, ContentFormat, WorkflowStatus } from "./types";

/** 쉬는 날짜(2027-02-08) → 이름(설날 연휴). */
export type Holidays = Record<string, string>;

type Slot = { key: string; channel: ContentChannel; format: ContentFormat; weekday: number; hour: number };

export type HolidayPost = { date: string; holiday: string; slotKey: string; channel: ContentChannel; format: ContentFormat; hour: number };

/** none 은 아직 만들지 않음, making 은 만드는 중, held 는 만들다 보류됨, ready 는 다 만들어짐. */
export type HolidayPostState = "none" | "making" | "held" | "ready";

export type HolidayPostView = HolidayPost & { state: HolidayPostState; title: string | null; workItemId: string | null };

/** 연휴를 넉넉히 덮는 기간. 이보다 먼 글은 아직 챙길 때가 아닙니다. */
export const LOOKAHEAD_DAYS = 14;

const DAY = 86_400_000;

export function kstDateOf(value: string | number | Date) {
  return new Date(new Date(value).getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
}

/**
 * 이 날 다음에 나갈 그 블로그 글이 쉬는 날이면 모두 돌려줍니다.
 *
 * 글은 나가는 날 아침에 만들어집니다. 쉬는 날에는 승인할 사람이 없으니 그 앞 글을
 * 승인할 때 미리 챙깁니다. 쉬지 않는 날 글을 만나면 멈춥니다. 그 글을 승인할 때
 * 다시 물으면 되기 때문입니다.
 */
export function holidayPostsAfter(from: string, channel: string, slots: Slot[], holidays: Holidays): HolidayPost[] {
  const posts: HolidayPost[] = [];
  for (let step = 1; step <= LOOKAHEAD_DAYS; step += 1) {
    const date = addDays(from, step);
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    const todays = slots.filter((slot) => slot.channel === channel && slot.weekday === weekday);
    if (!todays.length) continue;
    if (!holidays[date]) break;
    posts.push(...todays.map((slot) => ({
      date, holiday: holidays[date], slotKey: slot.key, channel: slot.channel, format: slot.format, hour: slot.hour,
    })));
  }
  return posts;
}

export function holidayPostState(status: WorkflowStatus | null | undefined): HolidayPostState {
  if (!status) return "none";
  if (status === "on_hold") return "held";
  return ["topic_candidate", "researching", "creating", "draft_waiting"].includes(status) ? "making" : "ready";
}

export function holidayDayLabel(date: string) {
  const day = new Date(`${date}T00:00:00Z`);
  return `${day.getUTCMonth() + 1}월 ${day.getUTCDate()}일(${"일월화수목금토"[day.getUTCDay()]})`;
}

/** 아직 오지 않은 쉬는 날에 나갈 글이면 그날 이름. 지난 글에는 표시하지 않습니다. */
export function upcomingHolidayName(scheduledAt: string | null | undefined, holidays: Holidays, today: string) {
  if (!scheduledAt) return null;
  const date = kstDateOf(scheduledAt);
  return date >= today ? holidays[date] || null : null;
}
