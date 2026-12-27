// 테스트와 화면이 함께 읽습니다. @/ 별칭 대신 상대 경로를 씁니다.
import { DESIGN_TOPIC_FAMILIES } from "../content-ops/topic-rotation.ts";
import { DESIGN_COLUMN_CATEGORY } from "./categories.ts";
import { COLUMN_TOPIC_FAMILIES } from "./topic-plan.ts";

/**
 * 칼럼을 어느 사업부 것으로 쓰는지 (2026-12-28 대표 확정).
 *
 * 컨설팅은 화요일, 디자인은 목요일에 한 편씩입니다. 사업부는 분류로 가릅니다.
 * 따로 표시를 두면 직접 쓴 글이나 분류를 고친 글에서 둘이 어긋납니다.
 */
export type ColumnBrand = "consulting" | "design";

const BRAND_BY_WEEKDAY: Record<number, ColumnBrand> = { 2: "consulting", 4: "design" };

export function columnBrandForWeekday(weekday: number): ColumnBrand | null {
  return BRAND_BY_WEEKDAY[weekday] ?? null;
}

export function columnBrandOf(category: string | null | undefined): ColumnBrand {
  return category === DESIGN_COLUMN_CATEGORY ? "design" : "consulting";
}

export function columnFamilies(brand: ColumnBrand): readonly string[] {
  return brand === "design" ? DESIGN_TOPIC_FAMILIES : COLUMN_TOPIC_FAMILIES;
}

/** 디자인 칼럼의 주제를 정할 때와 본문을 쓸 때 함께 붙입니다. */
export const DESIGN_COLUMN_RULES = `
[이번 칼럼은 울림컴퍼니 디자인 사업부 글이다]
- 회사소개서, 제안서, IR 자료, PPT, 카탈로그 같은 결과물을 직접 만들거나 맡기려는 사람에게 쓴다.
- 결과물을 어떻게 기획하고 만드는지, 맡길 때 무엇을 준비하고 확인하는지를 다룬다.
- 정부지원사업, 정책자금, 인증의 자격과 금액 이야기로 바꾸지 않는다.
- 로고, CI·BI, 패키지 디자인은 울림이 하지 않는 일이다. 주제로 삼거나 맡기라고 권하지 않는다.
- 인쇄 규격, 해상도, 저작권 같은 사실은 조사에서 확인된 것만 쓴다.`;
