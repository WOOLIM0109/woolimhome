/** 그 달 fromDay 일부터 한 번만 할 일인지. lastDone 은 마지막으로 한 날(YYYY-MM-DD)입니다. */
export function dueMonthlyWork(today: string, fromDay: number, lastDone: string | null) {
  const start = `${today.slice(0, 7)}-${String(fromDay).padStart(2, "0")}`;
  return today >= start && (!lastDone || lastDone < start);
}
