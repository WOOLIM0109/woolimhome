import { columnBrandForWeekday, type ColumnBrand } from "./brands.ts";

/**
 * 놓친 칼럼 일정 세기
 *
 * 칼럼 크론은 화·목 오전 10시 17분에 하루 한 번만 돕니다. 화요일은 컨설팅,
 * 목요일은 디자인입니다. 그날 실패하거나 배포와 시각이 겹치면 그 회차는
 * 그대로 사라졌습니다. 실제로 8월 11일과 13일 두 편이 그렇게 없어졌습니다.
 *
 * 그래서 실행할 때마다 지난 일주일에 나왔어야 할 편 수를 사업부별로 세고,
 * 실제로 나온 편 수와 견줘 모자란 사업부의 글을 다음 회차에서 채웁니다.
 *
 * 한 번에 한 편만 채웁니다. 밀린 것을 한꺼번에 만들면 지출이 튀고,
 * 같은 날 비슷한 글이 여러 편 쌓입니다.
 */

/** 되짚어 볼 기간(일). */
export const COLUMN_CATCHUP_LOOKBACK_DAYS = 7;

/** 화·목 일정을 시작한 날. 그 전 날짜는 놓친 것으로 세지 않습니다. */
export const COLUMN_WEEKLY_SINCE = "2026-12-29";

export type DueColumn = { date: string; brand: ColumnBrand };

/**
 * 오늘 이전에 칼럼이 나왔어야 할 날짜와 사업부.
 *
 * @param kstNow 한국 시각 기준의 오늘
 * @param days 며칠 전까지 되짚을지
 */
export function dueColumns(kstNow: Date, days = COLUMN_CATCHUP_LOOKBACK_DAYS): DueColumn[] {
  const due: DueColumn[] = [];
  for (let offset = days; offset >= 1; offset -= 1) {
    const day = new Date(kstNow.getTime());
    day.setUTCDate(day.getUTCDate() - offset);
    const date = day.toISOString().slice(0, 10);
    const brand = columnBrandForWeekday(day.getUTCDay());
    if (brand && date >= COLUMN_WEEKLY_SINCE) due.push({ date, brand });
  }
  return due;
}

/**
 * 채워야 할 사업부. 없으면 null 입니다. 한 번에 한 편만 채웁니다.
 *
 * @param due 나왔어야 할 칼럼
 * @param produced 실제로 나온 글의 사업부 (사람이 직접 쓴 것도 셉니다)
 */
export function missedColumnBrand(due: DueColumn[], produced: ColumnBrand[]): ColumnBrand | null {
  const count = (list: ColumnBrand[], brand: ColumnBrand) => list.filter((item) => item === brand).length;
  return due.find(({ brand }) => count(due.map((item) => item.brand), brand) > count(produced, brand))?.brand ?? null;
}
