/**
 * 회사 칸 6개 (2027-01-03). 고객사(`customer-profiles.ts`)와 자사(`profiles-store.ts`)가 같이 쓴다.
 *
 *   rep_youth         청년 대표(만 39세 이하)인가. 생년월일은 받지 않는다 — 여부만.
 *   prior_benefits    받은 지원사업. 빈 목록은 '확인했고 없음', null 은 '모름'.
 *   make_types        만드는 방식. 여러 개 가능.
 *   export_usd        작년 수출액(달러). 0 은 '없음', null 은 '모름'.
 *   unwanted_support  원하지 않는 지원.
 *   product_summary   제품 설명. 판정에는 쓰지 않는다.
 *
 * 저장소의 `valid_openchat_self_profile_patch` 도 같은 검사를 한다. 고르는 값을 바꾸면 거기도 바꾼다
 * (`company-columns-schema.test.mjs` 가 맞대어 본다).
 */
export const REP_YOUTH = ["all", "some", "no"] as const;
export const MAKE_TYPES = ["직접 제조", "OEM", "사서 판매", "서비스·프로그램"] as const;
export const UNWANTED_SUPPORT = ["융자", "연구개발", "인건비 필수", "공간 입주", "교육", "컨설팅", "행사·전시회"] as const;
export const BENEFIT_STATUS = ["ongoing", "ended"] as const;
export const PRODUCT_SUMMARY_MAX = 1000;
export const PRIOR_BENEFITS_MAX = 50;

export type RepYouth = (typeof REP_YOUTH)[number];
export type PriorBenefit = {
  name: string; detail: string | null; status: (typeof BENEFIT_STATUS)[number];
  /** 끝난 날. 수행 중이면 끝나는 날. 모르면 null */
  ends_on: string | null;
};
/** 판정이 쓰는 모양. 모르면 전부 null. */
export type CompanyColumns = {
  repYouth: RepYouth | null; priorBenefits: PriorBenefit[] | null; makeTypes: string[] | null;
  exportUsd: number | null; unwantedSupport: string[] | null;
};

export const COMPANY_COLUMN_KEYS = ["rep_youth", "prior_benefits", "make_types", "export_usd", "unwanted_support", "product_summary"] as const;
type Key = (typeof COMPANY_COLUMN_KEYS)[number];
export function isCompanyColumn(key: string): key is Key { return (COMPANY_COLUMN_KEYS as readonly string[]).includes(key); }

const INVALID = Symbol("invalid");
function text(value: unknown, max: number): string | typeof INVALID {
  if (typeof value !== "string" || value.includes("\u0000")) return INVALID;
  const trimmed = value.trim();
  return trimmed && trimmed.length <= max ? trimmed : INVALID;
}
function day(value: unknown) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
    && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}
function choices(value: unknown, allowed: readonly string[]) {
  return Array.isArray(value) && value.every((item) => allowed.includes(item as string)) ? [...new Set(value as string[])] : INVALID;
}
function benefit(value: unknown): PriorBenefit | typeof INVALID {
  if (!value || typeof value !== "object" || Array.isArray(value)) return INVALID;
  const row = value as Record<string, unknown>;
  if (Object.keys(row).some((key) => !["name", "detail", "status", "ends_on"].includes(key))) return INVALID;
  const name = text(row.name, 200);
  const detail = row.detail === null || row.detail === undefined || row.detail === "" ? null : text(row.detail, 500);
  const ends = row.ends_on === null || row.ends_on === undefined || row.ends_on === "" ? null : row.ends_on;
  if (name === INVALID || detail === INVALID || (ends !== null && !day(ends))
    || !(BENEFIT_STATUS as readonly unknown[]).includes(row.status)) return INVALID;
  return { name, detail, status: row.status as PriorBenefit["status"], ends_on: ends as string | null };
}

/** 값이 맞으면 저장할 모양으로, 틀리면 `ok: false`. 빈 값은 null('모름')이다. */
export function parseCompanyColumn(key: Key, value: unknown): { ok: true; value: unknown } | { ok: false } {
  if (value === null || value === undefined || value === "") return { ok: true, value: null };
  let out: unknown = INVALID;
  if (key === "rep_youth") out = (REP_YOUTH as readonly unknown[]).includes(value) ? value : INVALID;
  else if (key === "make_types") out = choices(value, MAKE_TYPES);
  else if (key === "unwanted_support") out = choices(value, UNWANTED_SUPPORT);
  else if (key === "export_usd") out = typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : INVALID;
  else if (key === "product_summary") out = text(value, PRODUCT_SUMMARY_MAX);
  else if (Array.isArray(value) && value.length <= PRIOR_BENEFITS_MAX) {
    const rows = value.map(benefit);
    out = rows.includes(INVALID) ? INVALID : rows;
  }
  return out === INVALID ? { ok: false } : { ok: true, value: out };
}

/** 저장된 요건에서 판정이 쓸 값만. 모양이 틀린 칸은 '모름' 으로 둔다. */
export function readCompanyColumns(profile: Record<string, unknown>): CompanyColumns {
  const read = (key: Key) => { const parsed = parseCompanyColumn(key, profile[key]); return parsed.ok ? parsed.value : null; };
  return {
    repYouth: read("rep_youth") as RepYouth | null,
    priorBenefits: read("prior_benefits") as PriorBenefit[] | null,
    makeTypes: read("make_types") as string[] | null,
    exportUsd: read("export_usd") as number | null,
    unwantedSupport: read("unwanted_support") as string[] | null,
  };
}
