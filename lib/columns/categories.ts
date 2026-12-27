/** 디자인 사업부 칼럼의 분류. 이 분류인지로 컨설팅 칼럼과 디자인 칼럼을 가릅니다. */
export const DESIGN_COLUMN_CATEGORY = "기획·디자인";

/**
 * 칼럼 분류 열 개. 컨설팅 아홉 개(2026-12-22 확정)와 디자인 한 개(2026-12-28).
 *
 * AI 가 글마다 새 이름을 지어내 51건이 22가지로 흩어졌습니다. 발행된 글은
 * 20261222130000_column_categories_cleanup.sql 로 묶었고, 앞으로 쓰는 글은
 * 이 목록에서만 고릅니다. 이름을 바꾸려면 이미 발행된 글도 함께 바꿔야 합니다.
 */
export const COLUMN_CATEGORIES = [
  "정부지원사업·정책자금",
  "경영전략·조직",
  "기업인증·기술사업화",
  "영업·수출",
  "사업계획서·IR",
  "조달·입찰·공공시장",
  "제조·현장",
  "재무·자금운용",
  "창업·법인설립",
  DESIGN_COLUMN_CATEGORY,
] as const;

/** AI 가 컨설팅 칼럼에 고를 수 있는 분류. 디자인 칼럼은 고르지 않고 정해 넣습니다. */
export const CONSULTING_COLUMN_CATEGORIES = COLUMN_CATEGORIES.filter((item) => item !== DESIGN_COLUMN_CATEGORY);

export type ColumnCategory = (typeof COLUMN_CATEGORIES)[number];

/** AI 가 목록 밖 이름을 보냈을 때, 정해 둔 주제군으로 분류를 고릅니다. */
const BY_FAMILY: Record<string, ColumnCategory> = {
  "경영전략·사업기획": "경영전략·조직",
  "기업인증·제품인증·해외인증": "기업인증·기술사업화",
  "정부지원사업·R&D": "정부지원사업·정책자금",
  "정책자금·융자·투자유치": "정부지원사업·정책자금",
  "창업·법인설립": "창업·법인설립",
  "사업계획서·IR": "사업계획서·IR",
  "조직·업무체계": "경영전략·조직",
  "마케팅·영업": "영업·수출",
  "재무·수익구조": "재무·자금운용",
  "수출·해외진출": "영업·수출",
  "기술사업화·지식재산": "기업인증·기술사업화",
  "조달·입찰·공공시장": "조달·입찰·공공시장",
  "위기관리·문제해결": "경영전략·조직",
  "업종별 경영 이슈": "제조·현장",
  "컨설팅 사례·대표자 인터뷰": "경영전략·조직",
};

const flat = (value: string) => value.replace(/[\s·ㆍ・,/]/g, "");

/** 언제나 컨설팅 분류 아홉 개 중 하나를 돌려줍니다. 비어 있으면 화면에 「Column」이 나옵니다. */
export function columnCategory(value: unknown, topicFamily?: string | null): ColumnCategory {
  const name = typeof value === "string" ? flat(value) : "";
  return CONSULTING_COLUMN_CATEGORIES.find((item) => flat(item) === name)
    || BY_FAMILY[topicFamily || ""]
    || "경영전략·조직";
}
