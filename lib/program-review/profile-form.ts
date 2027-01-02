import { PRODUCT_SUMMARY_MAX, parseCompanyColumn, type PriorBenefit } from "./company-columns.ts";

/**
 * 회사 요건 입력칸과 저장값 사이를 오간다. 고객사 화면과 자사 화면이 같이 쓴다.
 * 비운 칸은 '모른다'(null)로 남긴다 — 0 이나 '없음' 으로 바꾸지 않는다.
 */
type Row = Record<string, unknown>;
export type BenefitForm = { name: string; detail: string; status: PriorBenefit["status"]; ends_on: string };
export type ProfileForm = {
  text: Record<string, string>;
  certificationsComplete: boolean;
  youth: string; makeTypes: string[]; unwanted: string[];
  benefits: BenefitForm[];
  /** 받은 지원사업이 없다고 확인했다. 줄이 하나라도 있으면 쓰지 않는다. */
  noBenefits: boolean;
};

export const PROFILE_TEXT_FIELDS: readonly (readonly [string, string, string])[] = [
  ["region", "지역", "부산 북구"],
  ["founded_on", "설립일", "2021-03-02"],
  ["business_type", "기업형태", "소상공인 / 중소기업"],
  ["industries", "업종 (쉼표로 구분)", "경영컨설팅업, 광고 대행업"],
  ["employees", "직원수", "3"],
  ["revenue_krw", "매출 (원)", "120000000"],
  ["export_usd", "작년 수출액 (달러, 없으면 0)", "50000"],
  ["certifications", "보유 인증 (쉼표로 구분)", "여성기업, 벤처기업"],
  // ★ 업종(industries)과는 다른 축 — 무엇을 만들고 파는지. 분야가 지정된 공고를 판정할 때 쓴다.
  ["item_fields", "아이템 분야 (쉼표로 구분)", "AI 소프트웨어, 돌봄 플랫폼"],
  ["item_not_fields", "확실히 아닌 분야 (쉼표로 구분)", "제조, 농식품"],
];
const TEXT_KEYS = [...PROFILE_TEXT_FIELDS.map(([key]) => key), "product_summary", "notes"];
/** 화면에 칸이 없지만 저장소에는 있을 수 있는 요건. 고객사 저장은 통째로 바꾸므로 그대로 돌려보낸다. */
const HIDDEN_KEYS = ["revenue_band", "has_support_history"] as const;
export const YOUTH_LABELS: Record<string, string> = { all: "예 (대표 모두 만 39세 이하)", some: "공동대표 중 일부만", no: "아니오" };

function asText(value: unknown) {
  if (value === null || value === undefined) return "";
  return Array.isArray(value) ? value.join(", ") : String(value);
}
function asStrings(value: unknown) { return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []; }
function asList(value: string) {
  const items = value.split(/[,;\n]/).map((item) => item.trim()).filter(Boolean);
  return items.length ? items : null;
}
/** 비우면 null, 숫자가 아니면 NaN. */
function asNumber(value: string) {
  const trimmed = value.replace(/,/g, "").trim();
  if (!trimmed) return null;
  const number = Number(trimmed);
  return Number.isSafeInteger(number) && number >= 0 ? number : NaN;
}

export function profileToForm(profile: Row, defaults: Row = {}): ProfileForm {
  return {
    text: Object.fromEntries(TEXT_KEYS.map((key) => [key, asText(profile[key] ?? defaults[key])])),
    certificationsComplete: profile.certifications_complete === true,
    youth: asText(profile.rep_youth), makeTypes: asStrings(profile.make_types), unwanted: asStrings(profile.unwanted_support),
    benefits: (Array.isArray(profile.prior_benefits) ? profile.prior_benefits as Row[] : []).map((row) => ({
      name: asText(row.name), detail: asText(row.detail), status: row.status === "ongoing" ? "ongoing" : "ended", ends_on: asText(row.ends_on) })),
    noBenefits: Array.isArray(profile.prior_benefits) && !profile.prior_benefits.length,
  };
}

export function formToProfile(form: ProfileForm, original: Row): { profile: Row } | { error: string } {
  const text = (key: string) => (form.text[key] ?? "").trim();
  const numbers: Row = {};
  for (const [key, label] of [["employees", "직원수"], ["revenue_krw", "매출"], ["export_usd", "작년 수출액"]]) {
    numbers[key] = asNumber(text(key));
    if (Number.isNaN(numbers[key])) return { error: `${label}은(는) 0 이상의 숫자로 적어 주세요.` };
  }
  const founded = text("founded_on");
  if (founded && !/^\d{4}-\d{2}-\d{2}$/.test(founded)) return { error: "설립일은 2021-03-02 처럼 적어 주세요." };
  if (text("product_summary").length > PRODUCT_SUMMARY_MAX) return { error: `제품 설명은 ${PRODUCT_SUMMARY_MAX}자까지 적을 수 있습니다.` };
  // 줄을 추가만 하고 비워 둔 것은 버린다.
  const benefits = form.benefits.filter((row) => row.name.trim() || row.detail.trim() || row.ends_on.trim());
  const prior = parseCompanyColumn("prior_benefits", benefits.length ? benefits : form.noBenefits ? [] : null);
  if (!prior.ok) return { error: "받은 지원사업은 사업 이름이 있어야 하고, 날짜는 2028-03-31 처럼 적어 주세요." };
  // ★ 목록 칸은 안 건드렸으면 원래 목록을 그대로 보낸다. 쉼표가 든 값('소프트웨어(AI, 빅데이터)')이 쪼개지지 않게.
  const list = (key: string) => {
    const before = original[key];
    if (Array.isArray(before) && (form.text[key] ?? "") === asText(before)) return before.length ? before : null;
    return asList(form.text[key] ?? "");
  };
  return { profile: {
    // 비어 있던 칸은 보내지 않는다 — 참/거짓 칸에 null 을 보내면 서버가 거절한다.
    ...Object.fromEntries(HIDDEN_KEYS.filter((key) => original[key] !== undefined && original[key] !== null).map((key) => [key, original[key]])),
    region: text("region") || null, founded_on: founded || null, business_type: text("business_type") || null,
    industries: list("industries"), ...numbers,
    // 확인에 체크했으면 비워도 '없음을 확인했다' 는 뜻이라 빈 목록으로 보낸다.
    certifications: list("certifications") ?? (form.certificationsComplete ? [] : null),
    certifications_complete: form.certificationsComplete,
    item_fields: list("item_fields"), item_not_fields: list("item_not_fields"),
    rep_youth: form.youth || null, prior_benefits: prior.value,
    make_types: form.makeTypes.length ? form.makeTypes : null, unwanted_support: form.unwanted.length ? form.unwanted : null,
    product_summary: text("product_summary") || null, notes: text("notes") || null,
  } };
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : 1).map(([key, item]) => [key, canonical(item)]));
  return value ?? null;
}
/** 바뀐 칸만. 자사 저장은 이것만 보낸다 — 건드리지 않은 칸은 저장소 값이 그대로 남는다. */
export function changedFields(before: Row, after: Row): Row {
  return Object.fromEntries(Object.entries(after).filter(([key, value]) => {
    // 참/거짓 칸이 비어 있던 것과 '아니요' 는 화면에서 같다. 안 건드렸으면 보내지 않는다.
    if (value === false && (before[key] === null || before[key] === undefined)) return false;
    return JSON.stringify(canonical(value)) !== JSON.stringify(canonical(before[key]));
  }));
}

/** 화면에 보일 글. 새 칸이 아니면 null — 부르는 쪽의 보통 표시를 쓴다. */
export function companyColumnText(key: string, value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (key === "rep_youth") return YOUTH_LABELS[String(value)] ?? null;
  if (key === "export_usd" && typeof value === "number") return `${value.toLocaleString("ko-KR")}달러`;
  if (key === "prior_benefits" && Array.isArray(value)) return value.length ? (value as Row[]).map((row) =>
    `${asText(row.name)} (${row.status === "ongoing" ? "수행 중" : "종료"}${row.ends_on ? `, ${asText(row.ends_on)}` : ""})${row.detail ? ` — ${asText(row.detail)}` : ""}`).join("\n")
    : "없음 (확인함)";
  return null;
}
