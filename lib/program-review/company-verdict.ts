import type { CompanyColumns } from "./company-columns.ts";

/**
 * 회사 칸(`company-columns.ts`)을 공고 조건과 맞대어 본다 (2027-01-03).
 *
 * ★ 제외는 둘뿐이다.
 *   1. 청년 대표가 필수라고 **분명히** 적혀 있고 나이 기준이 만 39세인데, 대표가 청년이 아닐 때
 *   2. 공고의 지원 종류가 **전부** 이 회사가 원하지 않는 지원일 때
 * 나머지는 빼지 않고 '확인할 것' 으로 남긴다. 애매하면 사람이 본다.
 *
 * 공고 조건은 수집기가 뽑아 `raw_payload.collector_conditions` 에 담아 둔 것을 쓴다.
 */
export type NoticeConditions = {
  youth: { evidence: string; clear: boolean } | null;
  /** 지원 종류를 `;` 로 나눈 것 */
  supportKinds: string[];
  /** 이미 받은 사업·수행 중인 사업을 따지는 문장 */
  priorRules: string[];
  /** 그 밖의 자격 문장 */
  others: string[];
};
type Field = { value?: unknown; evidence?: unknown; confidence?: unknown };

function field(conditions: unknown, key: string): Field {
  if (!conditions || typeof conditions !== "object" || Array.isArray(conditions)) return {};
  const value = (conditions as Record<string, unknown>)[key];
  return value && typeof value === "object" && !Array.isArray(value) ? value as Field : {};
}
function texts(value: unknown): string[] {
  return (Array.isArray(value) ? value : [value]).filter((item): item is string => typeof item === "string" && Boolean(item.trim()))
    .map((item) => item.replace(/\s+/g, " ").trim());
}

/** 다른 사업과의 중복·수행 중 제한인가. 명의 제한(`동일 대표`)이나 사람 수 제한은 아니다. */
const PRIOR_RULE = /중복\s*(?:지원|수혜|참여|신청|선정|수급)|(?:동일|유사)[^.]{0,12}(?:과제|사업|내용)|수행\s*중|협약[^.]{0,12}(?:종료|진행|기간)|기\s*(?:지원|수혜|선정)|기지원|지원받은|지원\s*이력/;

export function noticeConditions(conditions: unknown, exclusionRules?: readonly string[] | null): NoticeConditions {
  const youth = field(conditions, "rep_youth_required");
  const rules = [...new Set([...texts(field(conditions, "exclusion_rules").value), ...texts(exclusionRules ?? [])])];
  return {
    youth: youth.value === true
      ? { evidence: texts(youth.evidence).join(" "), clear: youth.confidence === "clear" } : null,
    supportKinds: texts(field(conditions, "support_type").value).flatMap((item) => item.split(";")).map((item) => item.trim()).filter(Boolean),
    priorRules: [...new Set([...texts(field(conditions, "prior_benefit_excluded").value), ...rules.filter((rule) => PRIOR_RULE.test(rule))])],
    others: [...new Set([...texts(field(conditions, "other_requirements").value), ...rules])],
  };
}

/**
 * 나이 기준이 '만 39세 이하' 하나뿐이고 예외 문구가 없는가.
 * 34세·45세 기준이나 「모집규모 30% 이내는 나이 제한 없음」 같은 공고는 우리 칸(만 39세)으로 자를 수 없다.
 */
function plain39(evidence: string) {
  if (!/39\s*세|40\s*세\s*미만/.test(evidence)) return false;
  if (/무관|제한\s*없|또는|혹은|우대|가점|까지\s*가능|예외|연장|군\s*복무|우선/.test(evidence)) return false;
  const ages = [...evidence.replace(/40\s*세\s*미만/g, "39세").matchAll(/(\d{2})\s*세/g)].map((hit) => Number(hit[1]));
  return ages.every((age) => age <= 20 || age === 39);
}

/** 지원 종류 한 토막이 무엇인가. 모르는 말은 null — 그러면 제외하지 않는다. */
function supportKind(value: string): string | null {
  const text = value.replace(/\s+/g, "");
  if (/보조금|바우처|사업화|상금|투자/.test(text) && !/연구개발|R&D/i.test(text)) return null;
  if (/연구개발|기술개발|R&D/i.test(text)) return "연구개발";
  if (/^(?:융자|대출|보증|이차보전)/.test(text)) return "융자";
  if (/^(?:공간|입주|보육)/.test(text)) return "공간 입주";
  if (/^(?:교육|강의)/.test(text)) return "교육";
  if (/^(?:컨설팅|상담|멘토링)/.test(text)) return "컨설팅";
  if (/^(?:행사|전시|박람회)/.test(text)) return "행사·전시회";
  return null;
}

const quote = (value: string) => `「${value.length > 90 ? `${value.slice(0, 90)}…` : value}」`;
const plain = (value: string) => value.normalize("NFKC").replace(/[\s()·,.\-'"]/g, "").toLowerCase();

const EXPORT_RECORD = /수출\s*(?:실적|액)/;
const EXPORT_COMPANY = /수출\s*(?:유망|초보|강소|중소|중견|[·ㆍ]|\s)*기업/;
const FACTORY = /직접\s*생산|공장\s*등록|제조\s*시설|생산\s*시설/;
const RESELLER = /단순\s*(?:유통|도소매|무역|사입|수입)|유통만|무역상사/;
const OUTSOURCED = /(?:OEM|ODM|위탁\s*(?:제조|생산))[^.]{0,20}(?:제외|불가)/i;
const HIRING = /신규\s*(?:채용|고용)|고용\s*(?:의무|유지)|채용\s*의무|인건비[^.]{0,12}(?:필수|의무)/;

export function companyVerdict(company: CompanyColumns, notice: NoticeConditions) {
  const mismatches: string[] = [], unknowns: string[] = [], positives: string[] = [];

  if (notice.youth) {
    const sure = notice.youth.clear && plain39(notice.youth.evidence);
    if (company.repYouth === "no" && sure) mismatches.push("청년 대표 필수 공고: 대표가 만 39세 이하가 아님");
    else if (company.repYouth === "all" && sure) positives.push("확인된 청년 대표 요건 일치");
    else unknowns.push(`확인할 것 — 청년 조건: ${company.repYouth === null ? "대표가 청년인지 적혀 있지 않음"
      : company.repYouth === "some" ? "공동대표 중 일부만 청년" : "나이 기준이나 예외를 원문에서 확인"}`
      + (notice.youth.evidence ? ` (공고: ${quote(notice.youth.evidence)})` : ""));
  }

  const unwanted = new Set(company.unwantedSupport ?? []);
  if (unwanted.size) {
    const kinds = notice.supportKinds.map(supportKind);
    const hit = [...new Set(kinds.filter((kind): kind is string => kind !== null && unwanted.has(kind)))];
    if (hit.length && kinds.every((kind) => kind !== null && unwanted.has(kind))) mismatches.push(`원하지 않는 지원: ${hit.join(", ")}`);
    else if (hit.length) unknowns.push(`확인할 것 — 원하지 않는 지원이 섞여 있음: ${hit.join(", ")}`);
    const hiring = unwanted.has("인건비 필수") ? notice.others.find((rule) => HIRING.test(rule)) : undefined;
    if (hiring) unknowns.push(`확인할 것 — 인건비·채용 조건: 공고 ${quote(hiring)}`);
  }

  // 빈 목록은 '받은 적 없음을 확인했다' 라서 물을 것이 없다.
  if (notice.priorRules.length && (company.priorBenefits === null || company.priorBenefits.length)) {
    const rules = plain(notice.priorRules.join(" "));
    const named = (name: string) => plain(name).length >= 3 && rules.includes(plain(name));
    const rows = [...(company.priorBenefits ?? [])].sort((a, b) => Number(named(b.name)) - Number(named(a.name))
      || Number(b.status === "ongoing") - Number(a.status === "ongoing"));
    const ours = !rows.length ? "받은 지원사업이 적혀 있지 않음"
      : `우리 ${rows.slice(0, 3).map((row) => `${row.name}(${row.status === "ongoing" ? "수행 중" : "종료"}${row.ends_on ? ` ${row.ends_on}` : ""})`).join(", ")}`
        + (rows.length > 3 ? ` 외 ${rows.length - 3}건` : "");
    const rule = notice.priorRules.find((item) => rows.some((row) => plain(row.name).length >= 3 && plain(item).includes(plain(row.name))))
      ?? notice.priorRules[0];
    unknowns.push(`확인할 것 — 받은 지원사업과 겹치는지: ${ours} / 공고 ${quote(rule)}`);
  }

  const exporting = notice.others.find((rule) => EXPORT_RECORD.test(rule))
    ?? notice.others.find((rule) => EXPORT_COMPANY.test(rule) && !/제외|바우처|수행기관|컨소시엄/.test(rule));
  if (exporting) unknowns.push(`확인할 것 — 수출 조건: ${company.exportUsd === null ? "작년 수출액이 적혀 있지 않음"
    : `작년 수출액 ${company.exportUsd.toLocaleString("en-US")}달러`} / 공고 ${quote(exporting)}`);

  const made = company.makeTypes?.length ? `우리 ${company.makeTypes.join(", ")}` : "만드는 방식이 적혀 있지 않음";
  const known = company.makeTypes?.length ? company.makeTypes : null;
  const making = notice.others.find((rule) => FACTORY.test(rule))
    ?? notice.others.find((rule) => RESELLER.test(rule) && (!known || known.includes("사서 판매")))
    ?? notice.others.find((rule) => OUTSOURCED.test(rule) && (!known || known.includes("OEM")));
  if (making) unknowns.push(`확인할 것 — 만드는 방식: ${made} / 공고 ${quote(making)}`);

  return { mismatches, unknowns, positives };
}
