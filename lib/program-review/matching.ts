import type { Requirements } from "./requirements";
import type { MatchProfile } from "./profiles";
import { isNationwideSource, mentionsBroadRegion, regionsNameAPlace } from "./daily-scope.ts";
import { resolvePlace, titlePlace, type Place } from "./region-places.ts";
import type { FieldMapping } from "./field-mapping.ts";
import { fieldCodeName, fieldVerdict } from "./field-verdict.ts";
import { companyVerdict, noticeConditions } from "./company-verdict.ts";

export type ProgramMatch = {
  targetKind: MatchProfile["targetKind"];
  targetId: string;
  targetName: string;
  verdict: "candidate" | "mismatch" | "unknown";
  reasons: string[];
  score: number;
};
export type MatchOptions = {
  now: Date | string | number;
  programDeadlineAt?: string | null;
  /**
   * 공고를 낸 게시판의 분류 (`openchat_sources.category`).
   *
   * 지역 제한 문장을 못 찾았을 때 **전국 단위 기관이면 전국으로 본다** (규칙 ③).
   * 주지 않으면 예전처럼 '확인 필요' 로 남는다 — 모르면 사람을 부르는 쪽이다.
   */
  sourceCategory?: string | null;
  /** 공고 제목. 규칙 ③ 의 안전장치에만 쓴다 (제목이 지역을 말하면 '전국' 으로 보지 않는다) */
  programTitle?: string | null;
  /**
   * 공고 줄 자신의 지역 칸(`openchat_programs.regions`). 요건 추출과 **다른
   * 자리**라 따로 받는다 — 2차 검수 2번. 여기에 지역 이름이 하나라도 있으면
   * 규칙 ③ 을 쓰지 않는다.
   */
  programRegions?: readonly (string | null)[] | null;
  /**
   * 분야 트리로 옮긴 결과 (2단계, 2026-12-28). `field-verdict.ts` 참고.
   * 공고 것과 그 회사 것이 **둘 다** 지금 문구로 옮겨져 있을 때만 쓴다. 하나라도 없으면 예전 낱말 맞대기.
   */
  fieldMappings?: {
    program: FieldMapping | null;
    company: (profile: MatchProfile) => FieldMapping | null;
  } | null;
  /** 수집기가 뽑아 둔 조건 (`raw_payload.collector_conditions`). 청년·지원 종류·중복 등. 없으면 그 축은 보지 않는다. */
  collectorConditions?: unknown;
};
export type RankedProgramMatch = ProgramMatch & { programId: string };
// 6: 1단계 규칙 ①~⑥ (2026-12-08). 인증으로 탈락시키지 않고, 빈 인증 목록을
//    '모름' 으로 보고, 전국 단위 기관 공고의 빈 지역을 전국으로 보고, 점수를 접었다.
// 7: 회사 칸 6개 (2027-01-03). 청년 대표·원하지 않는 지원은 분명할 때 제외, 나머지는 '확인할 것'.
export const MATCHING_RULE_VERSION = 7;

/** Database verdicts stay stable; partial positive matches are explicitly conditional. */
export function matchVerdictLabel(match: Pick<ProgramMatch, "verdict" | "reasons">) {
  if (match.verdict === "mismatch") return "제외";
  if (match.verdict === "unknown") return "확인 필요";
  return match.reasons.some((reason) => reason.startsWith("조건부 후보:")) ? "조건부 후보" : "후보";
}

const REGION_ALIASES: Array<[string, string[]]> = [
  ["부산", ["부산", "부산시", "부산광역시"]], ["서울", ["서울", "서울시", "서울특별시"]],
  ["대구", ["대구", "대구시", "대구광역시"]], ["인천", ["인천", "인천시", "인천광역시"]],
  ["광주", ["광주광역시"]], ["대전", ["대전", "대전시", "대전광역시"]],
  ["울산", ["울산", "울산시", "울산광역시"]], ["세종", ["세종", "세종시", "세종특별자치시"]],
  ["경기", ["경기", "경기도"]], ["강원", ["강원", "강원도", "강원특별자치도"]],
  ["충북", ["충북", "충청북도"]], ["충남", ["충남", "충청남도"]],
  ["전북", ["전북", "전라북도", "전북특별자치도"]], ["전남", ["전남", "전라남도"]],
  ["경북", ["경북", "경상북도"]], ["경남", ["경남", "경상남도"]],
  ["제주", ["제주", "제주도", "제주특별자치도"]],
];

function normalized(value: string) { return value.normalize("NFKC").replace(/[\s()（）·,.:\-/]/g, "").toLowerCase(); }
/**
 * 분야 한 쌍이 같은 것을 가리키는가.
 *
 * 공고의 분야는 길게 적히고(`디스플레이 소재·부품·장비`) 우리가 적는 말은
 * 짧다(`디스플레이`). 그래서 **토막 단위 일치**와 **포함**을 본다.
 *
 * ★ 꾸미는 말은 혼자서 일치 근거가 되지 못한다. `AI` 를 일치로 보면
 * 마케팅 회사가 `AI 기반 공정 자동화` 에 걸려서 디스플레이 공정 공고의
 * 일치 근거를 얻는다. 그것이 바로 지금 고치려는 증상이다. 이런 말들은
 * 거의 모든 공고에 붙고 **무슨 분야인지를 말해 주지 않는다**. 그래서
 * 글자가 통째로 같을 때만 맞다고 본다 (`AI` 공고의 분야가 정말 `AI` 하나일 때).
 */
const FIELD_SPLIT = /[\s·,/&()（）]+/;
const GENERIC_FIELD_WORDS = new Set(["ai", "it", "ict", "dx", "sw", "hw", "iot", "r&d", "rd",
  "디지털", "스마트", "혁신", "기술", "플랫폼", "데이터", "솔루션", "서비스", "제품", "산업", "기업"]
  .map((word) => word.normalize("NFKC").replace(/[\s()（）·,.:\-/]/g, "").toLowerCase()));
function fieldMatches(ours: string, theirs: string) {
  const a = normalized(ours);
  const b = normalized(theirs);
  if (!a || !b) return false;
  if (a === b) return true;
  // 꾸미는 말은 통째로 같을 때만. 위에서 이미 걸러졌으므로 여기서 끝낸다.
  if (GENERIC_FIELD_WORDS.has(a)) return false;
  if (a.length < 2) return false;
  const tokens = theirs.split(FIELD_SPLIT).map(normalized).filter(Boolean);
  return tokens.includes(a) || b.includes(a);
}

function hasEvidence(requirements: Requirements, path: string) {
  const text = requirements.evidence?.[path];
  return typeof text === "string" && /^\[source:[^\]\r\n]+ (?:p|para)\.\d+\]\s+\S/.test(text);
}
function list(requirements: Requirements, field: "regions" | "target_types" | "support_fields" | "industries_included" | "industries_excluded" | "required_certifications") {
  const values = requirements[field];
  return values?.length && values.every((value, index) => value.trim() && hasEvidence(requirements, `${field}.${index}`)) ? values : null;
}
function isoDay(value: string | null | undefined) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value ? parsed : null;
}
function timestamp(value: string | null | undefined) {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return isoDay(value) === null ? null : Date.parse(`${value}T23:59:59.999+09:00`);
  if (!/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/i.test(value) || isoDay(value.slice(0, 10)) === null) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}
function region(value: string | null) {
  if (!value) return null;
  const text = value.trim();
  if (text === "전국") return { name: "전국", broadOnly: true };
  for (const [name, aliases] of REGION_ALIASES) {
    if (aliases.includes(text)) return { name, broadOnly: true };
    if (aliases.some((alias) => text.startsWith(`${alias} `))) return { name, broadOnly: false };
  }
  return null;
}
/**
 * 적어 둔 사업자 유형이 **뜻하는 유형들**.
 *
 * 「중소기업기본법」 상 중소기업은 소기업과 중기업을 합친 것이고, 소상공인은
 * 소기업 중 상시근로자 기준을 채운 곳이다. 그래서 **소상공인은 소기업이자
 * 중소기업**이다. 중소기업확인서와 소상공인확인서를 둘 다 받을 수 있다.
 *
 * 글자가 똑같을 때만 맞다고 보면, '소상공인' 이라고 적어 둔 고객사가
 * '중소기업' 을 받는 공고에서 가점을 못 받는다 — 실제로는 받을 수 있는데도.
 *
 * ★ '중소기업' 이라는 글자 안에 '소기업' 이 들어 있다. 짧은 이름부터 찾으면
 * 중기업이 소기업으로 둔갑하므로, 긴 이름을 먼저 가린다.
 */
function businessTypes(value: string) {
  const text = normalized(value);
  const out = new Set([text]);
  if (text.includes("소상공인")) { out.add("소상공인"); out.add("소기업"); out.add("중소기업"); }
  if (text.includes("중소기업")) out.add("중소기업");
  else if (text.includes("소기업")) { out.add("소기업"); out.add("중소기업"); }
  if (text.includes("중기업")) { out.add("중기업"); out.add("중소기업"); }
  return out;
}

/** 회사 위치를 시·도(와 구·군)로. 읽지 못하면 null. */
function companyPlace(value: string | null) {
  const place = resolvePlace(value);
  if (place && place !== "nationwide" && place !== "relative" && place.provinces.length === 1) {
    return { province: place.provinces[0], district: place.district };
  }
  const broad = region(value);
  return broad && broad.name !== "전국" ? { province: broad.name, district: null } : null;
}

function institutionOnly(value: string) {
  return /^(?:연구기관|연구소|국공립연구기관|정부출연연구기관|공공연구기관|대학|대학교|대학산학협력단|대학교산학협력단|산학협력단|지자체|지방자치단체|광역자치단체|기초자치단체)(?:만|전용)?$/.test(normalized(value));
}
function certification(value: string) {
  const text = normalized(value);
  const names: Record<string, string> = {
    여성기업확인서: "여성기업", 여성기업확인: "여성기업", 벤처기업확인서: "벤처기업", 벤처기업확인: "벤처기업",
    장애인기업확인서: "장애인기업", 장애인기업확인: "장애인기업",
  };
  return names[text] || text;
}
/**
 * 이 회사가 **어떤 인증을 가졌는지 우리가 다 아는가.**
 *
 * ★ 규칙 ② (2026-12-08). 빈 목록 `[]` 은 '하나도 없음' 이 아니라 **'모름'** 이다.
 *   예전에는 `certifications !== null` 만 보아서, 아무도 물어본 적 없는 빈칸이
 *   "확인해 봤더니 하나도 없다" 로 읽힐 수 있었다.
 *
 *   ※ 2026-12-07 에 (주)이엘그룹·주식회사 선랑제이디씨가 인증을 이유로
 *     '제외' 까지 간 것을 **이 규칙만으로 설명하지는 못한다.** 프로필 만드는
 *     쪽이 `certifications_complete` 를 늘 참/거짓으로 채우므로, 거짓이면
 *     예전 코드도 '확인 필요' 로 두었다. 그 제외를 실제로 막는 것은 규칙 ①
 *     (인증으로는 떨어뜨리지 않는다) 이다. 이 규칙은 그 뒤를 받친다.
 *
 *   '정말 하나도 없다' 를 말하려면 `certificationsComplete: true` 를 함께
 *   적어야 한다. 빈칸과 '없음' 은 다른 말이다.
 */
function certificationsComplete(profile: MatchProfile) {
  if (profile.certifications === null) return false;
  if (!profile.certifications.length && profile.certificationsComplete !== true) return false;
  return profile.certificationsComplete !== false
    && !profile.missingFields.some((field) => /certificat|인증/i.test(field));
}
function industry(value: string) {
  const text = normalized(value);
  if (["유흥", "유흥업", "유흥주점업", "일반유흥주점업", "무도유흥주점업"].includes(text)) return "유흥";
  if (["도박", "도박업", "도박장운영업"].includes(text)) return "도박";
  return text;
}

function anniversary(founded: number, years: number) {
  const date = new Date(founded);
  const year = date.getUTCFullYear() + years;
  const month = date.getUTCMonth();
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return Date.UTC(year, month, Math.min(date.getUTCDate(), lastDay));
}

/**
 * 공고가 **원문에 적어 둔 가점**을 찾아 적는다.
 *
 * ★ 규칙 ⑥ (2026-12-08). **우리가 만들어 내던 점수는 접었다.** 점수가
 *   적합도처럼 보였지만 실제로는 **'확인된 칸이 몇 개인가'** 를 세고 있었다.
 *   그래서 커피 가공 회사(카페알트로)의 1순위가 「2027년 마이데이터 중계
 *   인프라 운영 지원사업」이 되었다 — 맞은 것은 '소상공인이다' 하나뿐인데
 *   40점으로 가장 높았다 (실측 2026-12-07).
 *
 *   `score` 는 늘 0 이다. 칸은 남겨 둔다 (표의 칸과 옛 판정 기록이 쓴다).
 *   목록 차례는 **확정 후보 수**로 매긴다 (`rankDailyCandidates`).
 *
 *   다만 **공고가 원문에 적어 둔 가점**(`bonus_points`)은 그대로 찾는다.
 *   그것은 우리가 지어낸 숫자가 아니라 원문의 배점이고, 카드에 '가점 3개 중
 *   2개 해당' 으로 보여 줄 값이다 (기획서 v2 §4).
 */
function scoring(requirements: Requirements, profile: MatchProfile) {
  const reasons: string[] = [];
  const score = 0;
  // A verified held certificate is usable even when the rest of the inventory
  // is incomplete. An unknown absence can never establish a rejection.
  const held = new Set((profile.certifications || []).map(certification));
  const awarded = new Set<string>();
  for (const [index, bonus] of (requirements.bonus_points || []).entries()) {
    if (bonus.item && bonus.points !== null && Number.isFinite(bonus.points) && bonus.points > 0
      && hasEvidence(requirements, `bonus_points.${index}.item`) && hasEvidence(requirements, `bonus_points.${index}.points`)
      && held.has(certification(bonus.item)) && !awarded.has(certification(bonus.item))) {
      const points = Math.min(10, bonus.points);
      awarded.add(certification(bonus.item));
      // 원문이 적어 둔 배점이다. 우리 점수에는 더하지 않는다 (규칙 ⑥).
      reasons.push(`현재 인증과 일치하는 가점: ${bonus.item} +${points}`);
    }
  }
  return { score, reasons };
}

/**
 * 공고가 **"대표자가 같으면 한 명의만"** 이라고 적어 두었는가. 적힌 문장을 그대로 돌려줍니다.
 *
 * `exclusion_rules` 에는 뜻이 전혀 다른 문장이 섞여 들어옵니다 (실측 2026-11-06,
 * 살아 있는 공고 163건 중 81건에 값이 있고 그중 19건에 대표자 문구가 있음).
 *
 * 걸러야 하는 것:
 *   "공동대표 또는 각자대표 체제는 대표자 **전원이** 신청 제한 사유에 해당하지
 *    않아야 함"  ← 공동대표 자격 조건이지, 명의를 하나로 줄이라는 말이 아니다
 *   "메인비즈와 이노비즈를 모두 보유한 기업은 1개 협회를 선택하여 1건만 신청"
 *    ← 협회 선택이지 명의가 아니다
 *   "1개 기업당 1명 지원"  ← 사람 수다
 *   "여타 정부·지자체 지원사업에 중복 신청 금지"  ← 다른 사업과의 중복이다
 *
 * 잡아야 하는 것:
 *   "대표자가 같은 다수 기업(법인, 사업체)은 1개 기업만 신청 가능"
 *   "대표자 1인당 한 사업장만 신청 가능"
 *   "공동대표일 경우 협의 후 위임대표가 한 사업장만 신청 가능"
 *
 * 그래서 **대표를 가리키는 말**과 **하나로 줄이라는 말**이 한 문장에 같이 있고,
 * '전원이' 가 없을 때만 봅니다. 애매하면 잡지 않습니다 — 잡지 못하면 우리
 * 원칙(한 공고에 한 명의)으로 접을 뿐이고, 잘못 잡으면 공고가 요구하지도 않은
 * 것을 요구한다고 적게 됩니다.
 */
const OWNER_WORDS = /대표자|대표\s*1\s*인|동일\s*대표|같은\s*대표|공동대표|각자대표|위임대표|동일인|특수관계/;
const ONE_ENTITY = /(?:1\s*개|한|하나의?)\s*(?:기업|명의|사업장|업체|사업체|사업자)/;
/** 공동대표 **전원이** 자격을 갖춰야 한다 — 명의를 줄이라는 말이 아니다. */
const ALL_MUST_QUALIFY = /전원이/;

export function oneEntityPerOwnerRule(requirements: Requirements): string | null {
  const rules = requirements.exclusion_rules;
  if (!Array.isArray(rules)) return null;
  for (const rule of rules) {
    const text = typeof rule === "string" ? rule.trim() : "";
    if (!text || ALL_MUST_QUALIFY.test(text)) continue;
    if (OWNER_WORDS.test(text) && ONE_ENTITY.test(text)) return text.slice(0, 200);
  }
  return null;
}

/** 같은 대표의 여러 명의를 접을 때 붙는 말머리. 되살릴 때 이것으로 고릅니다. */
export const SAME_OWNER_REASON = "같은 대표 명의";

/**
 * 같은 대표의 여러 명의 중 **한 명의만** 남깁니다.
 *
 * 경동종합상사는 박선영 대표 명의로 사업자가 5개(법인 1·개인 4), 이엘그룹은
 * 4개입니다. 대표자가 같아 특수관계이고, 한 공고에 여러 명의로 신청하지
 * 않습니다. 접지 않으면 한 공고에 같은 고객사가 5줄로 뜨고, 후보 수로 순위를
 * 매기니 **경동이 걸리는 공고가 전부 위로 올라갑니다.**
 *
 * 남기는 기준은 판정 결과입니다 — 후보 → 조건부 후보 → 확인 필요 순이고,
 * 같으면 점수가 높은 쪽, 그래도 같으면 이름 순(돌릴 때마다 같은 답이 나오게).
 * 요건을 더 많이 적어 둔 명의가 점수가 높으니 대개 그 명의가 남습니다.
 *
 * 접은 명의는 `제외` 로 돌리고 **왜 접었는지와 어느 명의를 권하는지** 를
 * 사유 맨 앞에 적습니다. 판정 근거는 그대로 남으니 "본점은 업력 때문에
 * 안 된다" 같은 것은 그 줄을 열어 보면 그대로 있습니다.
 *
 * 공고가 **스스로** 한 명의만 받는다고 적어 둔 경우(`exclusion_rules`)는
 * 그 문장을 근거로 함께 적습니다 — 우리 원칙이 아니라 공고의 요구입니다.
 */
export function foldSameOwnerEntities(
  matches: readonly ProgramMatch[],
  profiles: readonly MatchProfile[],
  noticeRule?: string | null,
): ProgramMatch[] {
  const groups = new Map<string, number[]>();
  matches.forEach((match, index) => {
    const owner = profiles[index]?.ownerKey;
    // 이미 제외된 명의는 접을 거리가 아닙니다 — 접어도 달라지는 것이 없습니다.
    if (!owner || match.verdict === "mismatch") return;
    const found = groups.get(owner) ?? [];
    found.push(index);
    groups.set(owner, found);
  });

  const quality = (match: ProgramMatch) => {
    const label = matchVerdictLabel(match);
    return label === "후보" ? 0 : label === "조건부 후보" ? 1 : 2;
  };
  const folded = [...matches];
  for (const indexes of groups.values()) {
    if (indexes.length < 2) continue;
    const best = [...indexes].sort((left, right) => {
      const a = matches[left], b = matches[right];
      // ★ 규칙 ⑥ — 점수로 가리던 자리다. 점수는 이제 늘 0 이라 가름이 되지 않는다.
      return quality(a) - quality(b)
        || b.reasons.filter(isConfirmed).length - a.reasons.filter(isConfirmed).length
        || (a.targetName < b.targetName ? -1 : a.targetName > b.targetName ? 1 : 0);
    })[0];
    const keep = matches[best];
    const others = indexes.filter((index) => index !== best);
    folded[best] = { ...keep, reasons: [
      `${SAME_OWNER_REASON} ${indexes.length}개 중 이 명의를 권합니다 (다른 명의: ${
        others.map((index) => matches[index].targetName).join(" · ")})`,
      ...keep.reasons] };
    for (const index of others) {
      folded[index] = { ...matches[index], verdict: "mismatch", reasons: [
        noticeRule
          ? `${SAME_OWNER_REASON} 중 「${keep.targetName}」 로 신청하세요 — 공고가 한 명의만 받습니다: ${noticeRule}`
          : `${SAME_OWNER_REASON} 중 「${keep.targetName}」 로 신청하세요 — 한 공고에 한 명의만 냅니다`,
        ...matches[index].reasons] };
    }
  }
  return folded;
}

/** Conservative screening only. Unknown data never becomes a rejection or a score penalty. */
export function matchProgram(requirements: Requirements, profiles: MatchProfile[], options: MatchOptions): ProgramMatch[] {
  const now = options.now instanceof Date ? options.now.getTime()
    : typeof options.now === "number" ? options.now : Date.parse(options.now);
  const documentDeadline = hasEvidence(requirements, "deadline_at") ? timestamp(requirements.deadline_at) : null;
  const deadline = documentDeadline ?? timestamp(options.programDeadlineAt);
  const regions = list(requirements, "regions");
  const types = list(requirements, "target_types");
  const included = list(requirements, "industries_included");
  const excluded = list(requirements, "industries_excluded");
  const certifications = list(requirements, "required_certifications");
  // 이 공고가 인증을 묻는가 — 자격으로든 가점으로든.
  const certificationsAsked = Boolean(requirements.required_certifications?.length
    || requirements.bonus_points?.length);
  const geographic = regions?.map(region);
  const regionEvidence = regions?.map((_, index) => requirements.evidence![`regions.${index}`]).join(" ") || "";
  const simpleRegion = geographic?.every((entry) => entry?.broadOnly)
    && !/이전|전입|지점|예정|제외|일부|무관|관계없이|상관없이|불문|아니어도|제한\s*없|필수[\s\S]{0,20}아니/.test(regionEvidence);
  const exclusiveRegion = simpleRegion && /한정|(?:소재|본사|본점|사업장|거주)[\s\S]{0,100}(?:기업만|사업자만|신청|지원\s*대상|신청\s*자격)|(?:신청|지원\s*대상|신청\s*자격)[\s\S]{0,100}(?:소재|본사|본점|사업장|거주)/.test(regionEvidence);
  const allowedRegions = new Set(geographic?.map((entry) => entry?.name));
  const allRegionsMismatch = Boolean(profiles.length && simpleRegion && !allowedRegions.has("부산") && !allowedRegions.has("전국")
    && profiles.every((profile) => {
      const location = region(profile.region);
      return location && location.name !== "전국" && !allowedRegions.has(location.name);
    }));
  // ── 지역 2차 (2026-12-28) ──────────────────────────────────────────
  // 12-24 실측: 부산 회사 한 곳 기준 공고 603건 중 225건이 지역 때문에 '확인 필요' 였고,
  // 다른 시·도 공고 31건이 '조건부 후보' 로 올라가 있었다. 세 가지를 더한다.
  //   ① 위치 문구 — 「경기도 소재 중소기업」·「대구시에 주소와 사업장을 둔」처럼 근거 문장이 회사 위치를 말하면
  //      '소재 기업만' 같은 글자가 없어도 제한으로 본다.
  //   ② 시·군·구 이름표 (`region-places.ts`) — 「부천소재」·「칠곡군」을 시·도로 바꾼다. '관내' 는 제목의 [지역].
  //   ③ 제목의 [지역] — 지역 문장을 못 뽑은 공고라도 제목이 「[경기] 용인시 …」면 경기 공고로 본다 (대표님 결정 12-27).
  // 예외 문구(이전·예정·제외·타지역 …)가 있으면 예전처럼 사람에게 넘긴다.
  const titleArea = titlePlace(options.programTitle);
  const places = regions?.map((value) => {
    const place = resolvePlace(value);
    return place === "relative" ? titleArea : place;
  });
  const placeException = /이전|전입|지점|예정|제외|일부|무관|관계없이|상관없이|불문|아니어도|제한\s*없|필수[\s\S]{0,20}아니|타\s*지역|외\s*지역|외\s*소재|(?:으로|로)\s*(?:사업장|본사|본점)/.test(regionEvidence);
  const placesKnown = Boolean(places?.length && places.every((place) => place !== null) && !placeException);
  const allowedProvinces = new Set(placesKnown
    ? places!.flatMap((place) => place === "nationwide" ? ["전국"] : (place as Place).provinces) : []);
  // 시설 주소(「센터주소 : 경남 양산시 …」)는 회사 위치 제한이 아니다 — 입주하러 옮겨 오면 된다.
  const facilityAddress = /센터\s*주소|(?:소재지|위치|주소)\s*[:：]/.test(regionEvidence);
  const locationWording = !facilityAddress
    && /소재|사업장|본사|본점|공장|주소|거주|관내|도내|내에|內|관할|일\s*것/.test(regionEvidence);
  // 제목의 [지역]과 지역 칸이 같은 곳을 말하면 그 지자체의 공고다.
  const titleAgrees = Boolean(titleArea && allowedProvinces.size
    && [...allowedProvinces].every((name) => titleArea.provinces.includes(name)));
  const placeExclusive = placesKnown && (exclusiveRegion || locationWording || titleAgrees);
  const targetEvidence = types?.map((_, index) => requirements.evidence![`target_types.${index}`]).join(" ") || "";
  const allInstitutions = Boolean(types?.length && types.every(institutionOnly)
    && !/기업|창업|소상공인|사업자|협약|컨소시엄|공동|주관|참여/.test(targetEvidence));

  // ★ 같은 대표의 여러 명의는 한 명의만 남깁니다 (아래 fold). 공고가 스스로
  // 한 명의만 받는다고 적어 두었으면 그 문장을 근거로 함께 적습니다.
  const ownerRule = oneEntityPerOwnerRule(requirements);
  const notice = noticeConditions(options.collectorConditions, requirements.exclusion_rules);
  const matches: ProgramMatch[] = profiles.map((profile) => {
    const mismatches: string[] = [];
    const unknowns: string[] = [];
    const positives: string[] = [];
    if (Number.isFinite(now) && deadline !== null && deadline < now) mismatches.push("공고 마감이 지남");
    if (allInstitutions) mismatches.push("대상이 연구기관·대학·지자체 전용");
    if (allRegionsMismatch) mismatches.push("부산·전국 공고가 아니며 대상 전원의 확인된 지역과 불일치");
    if (!allRegionsMismatch && exclusiveRegion && !allowedRegions.has("전국")) {
      const location = region(profile.region);
      if (location && location.name !== "전국" && !allowedRegions.has(location.name)) mismatches.push("원문의 명시된 소재지 제한과 확인된 대상 지역 불일치");
    }
    if (!Number.isFinite(now)) unknowns.push("판정 기준 시각 정보 부족");
    if (deadline === null) unknowns.push("공고 마감 시각 정보 부족");
    const missing = new Set(profile.missingFields);
    if (!profile.region) missing.add("region");
    if (isoDay(profile.foundedOn) === null) missing.add("founded_on");
    if (!profile.businessType) missing.add("businessType");
    if (profile.industries === null) missing.add("industries");
    if (profile.employees === null) missing.add("employees");
    if (profile.revenueKrw === null) missing.add("revenueKrw");
    // 인증 칸이 비어 있는 것은 **이 공고가 인증을 물을 때만** 흠이다. 묻지 않는
    // 공고에까지 '정보 부족' 을 붙이면 모든 카드가 '조건부 후보' 가 되어, 정말
    // 확인할 것이 있는 카드가 묻힌다 (2026-12-07: 후보의 97%가 이미 조건부였다).
    //
    // ★ 더하는 것만으로는 모자라고 **빼야 한다.** 프로필 만드는 쪽이
    //   (`profiles.ts`) 인증 목록이 완전하지 않으면 `missingFields` 에 늘
    //   'certifications' 를 담아 보내므로, 위의 `new Set(profile.missingFields)`
    //   에 이미 들어와 있다.
    if (certificationsAsked) { if (!certificationsComplete(profile)) missing.add("certifications"); }
    else for (const field of [...missing]) if (/certificat|인증/i.test(field)) missing.delete(field);
    if (missing.size) unknowns.push(`프로필 확인 필요(정보 부족): ${[...missing].sort().join(", ")}`);
    if (!regions && isNationwideSource(options.sourceCategory)
      && !mentionsBroadRegion(options.programTitle)
      && !regionsNameAPlace(options.programRegions)) {
      // ★ 규칙 ③ (2026-12-08). 전국 단위 기관 공고에 지역 제한 문장이 없으면
      //   **없는 것이 정상**이다. 까닭은 `daily-scope.ts` 에 적어 두었다.
      //
      // ★ 문장은 아래 '전국 대상' 가지와 **글자까지 같아야 한다.** 전달 쪽이
      //   글자로 가린다 — `customer-delivery.ts` 의 `NATIONWIDE` 와 다르면
      //   '고객사 지역이 직접 맞았다' 로 읽혀 **자동으로 미리 골라지고 그대로
      //   나간다.** 부산 회사에 경기 공고가 가는 것을 막으려고 둔 잠금이다.
      positives.push("확인된 지역 일치: 전국 대상");
    }
    else if (!regions && titleArea) {
      // ③ 제목의 [지역]. 원문 문장이 아니라 제목 근거라 이유에 그렇게 적는다.
      const home = companyPlace(profile.region);
      const label = `[${titleArea.provinces.join("ㆍ")}]`;
      if (!home) unknowns.push("지역 세부 요건 또는 대상 지역 정보 부족");
      else if (!titleArea.provinces.includes(home.province)) mismatches.push(`공고 제목의 지역 ${label}과 대상 지역 불일치`);
      else if (!titleArea.district || titleArea.district === home.district) positives.push(`확인된 지역 일치: ${home.province}`);
      else unknowns.push(`구·군 단위 지역 요건 확인 필요: ${titleArea.district}`);
    }
    else if (!regions) unknowns.push("공고 지역 요건의 확정 근거 정보 부족");
    else if (simpleRegion && allowedRegions.has("전국")) positives.push("확인된 지역 일치: 전국 대상");
    else if (placesKnown && !allowedProvinces.has("전국") && companyPlace(profile.region)
      && !allowedProvinces.has(companyPlace(profile.region)!.province)) {
      // ①② 다른 시·도. 위치 문구나 제목이 받쳐 주면 제외, 아니면 예전처럼 확인.
      if (allRegionsMismatch) { /* 위에서 이미 제외 */ }
      else if (placeExclusive) mismatches.push("원문의 명시된 소재지 제한과 확인된 대상 지역 불일치");
      else unknowns.push("지역 요건 추가 확인 필요: 대상 전원의 불일치가 확정되지 않음");
    }
    else if (placesKnown && !simpleRegion && companyPlace(profile.region)) {
      // ② 같은 시·도 안의 시·군·구 공고. 구·군이 하나라도 적혀 있으면 그 구·군 공고다 —
      //   「부산광역시 기장군 수산자원연구센터 공고」처럼 시·도 칸은 낸 곳일 때가 많다. 회사 구·군이 같을 때만 일치.
      const home = companyPlace(profile.region)!;
      const own = places!.filter((place): place is Place => place !== "nationwide" && place!.provinces.includes(home.province));
      const district = own.find((place) => place.district)?.district;
      if (district ? Boolean(home.district) && own.some((place) => place.district === home.district) : own.length > 0) {
        positives.push(`확인된 지역 일치: ${home.province}`);
      }
      else unknowns.push(`구·군 단위 지역 요건 확인 필요: ${district}`);
    }
    else if (!simpleRegion || !region(profile.region)) unknowns.push("지역 세부 요건 또는 대상 지역 정보 부족");
    else if (!allowedRegions.has("전국") && !allowedRegions.has(region(profile.region)!.name) && !allRegionsMismatch) {
      unknowns.push("지역 요건 추가 확인 필요: 대상 전원의 불일치가 확정되지 않음");
    }
    else if (simpleRegion && region(profile.region) && (allowedRegions.has("전국") || allowedRegions.has(region(profile.region)!.name))) {
      positives.push(`확인된 지역 일치: ${allowedRegions.has("전국") ? "전국 대상" : region(profile.region)!.name}`);
    }
    if (!types) unknowns.push("공고 대상 요건의 확정 근거 정보 부족");
    else if (types.every(institutionOnly) && !allInstitutions) unknowns.push("기관과 기업의 참여 범위는 정독 확인 필요");
    const heldTypes = profile.businessType ? businessTypes(profile.businessType) : null;
    if (types && heldTypes && types.some((type) => heldTypes.has(normalized(type)))) {
      positives.push(`확인된 사업자 유형 일치: ${profile.businessType}`);
    }

    const age = requirements.business_age;
    if (age && age.min_years === null && age.max_years === null) {
      unknowns.push("업력의 엄격 경계 또는 예외 조건은 정독 확인 필요");
    } else if (age) {
      const founded = isoDay(profile.foundedOn);
      const asOf = hasEvidence(requirements, "business_age.as_of") ? isoDay(age.as_of) : null;
      const ageEvidence = ["min_years", "max_years", "basis", "as_of"].map((key) => requirements.evidence?.[`business_age.${key}`] || "").join(" ");
      if (founded === null || asOf === null || founded > asOf || !age.basis || !hasEvidence(requirements, "business_age.basis")) {
        unknowns.push("업력 판정 정보 부족: 설립일과 원문 기준일·산정 기준 확인 필요");
      } else if ((age.min_years !== null && age.max_years !== null && age.min_years > age.max_years)
        || /다만|예외|특례|신\s*산업|딥테크|초격차|간주|면제|\d\s*년\s*(?:미만|초과)/.test(ageEvidence)) {
        unknowns.push("업력 범위 상충 또는 예외 조건은 정독 확인 필요");
      }
      else {
        for (const [key, label] of [["min_years", "최소"], ["max_years", "최대"]] as const) {
          const years = age[key];
          if (years === null) continue;
          if (!hasEvidence(requirements, `business_age.${key}`) || !Number.isInteger(years) || years < 0) {
            unknowns.push(`업력 ${label} 범위의 확정 근거 정보 부족`); continue;
          }
          const boundary = anniversary(founded, years);
          if (key === "min_years" && boundary > asOf) mismatches.push(`원문 기준일 ${age.as_of} 기준 업력 ${years}년 미달`);
          if (key === "max_years" && boundary < asOf) mismatches.push(`원문 기준일 ${age.as_of} 기준 업력 ${years}년 초과`);
          if ((key === "min_years" && boundary <= asOf) || (key === "max_years" && boundary >= asOf)) {
            positives.push(`확인된 업력 ${label} 요건 일치: 원문 기준일 ${age.as_of}`);
          }
        }
      }
    }
    if (requirements.industries_excluded?.length && !excluded) unknowns.push("제외 업종의 확정 근거 정보 부족");
    if (excluded?.length) {
      if (profile.industries === null || !profile.industries.length) unknowns.push("제외 업종 비교 정보 부족: 현재 업종 확인 필요");
      else {
        const found = excluded.find((item) => profile.industries!.some((held) => industry(held) === industry(item)));
        if (found) mismatches.push(`원문에서 제외한 업종에 해당: ${found}`);
        else if (excluded.some((item) => profile.industries!.some((held) => {
          const a = industry(item), b = industry(held);
          return a.length >= 2 && b.length >= 2 && (a.includes(b) || b.includes(a));
        }))) unknowns.push("제외 업종의 범주 비교는 정독 확인 필요");
      }
    }
    if (requirements.required_certifications?.length && !certifications) unknowns.push("필수 인증의 확정 근거 정보 부족");
    if (certifications?.length) {
      const evidence = certifications.map((_, index) => requirements.evidence![`required_certifications.${index}`]).join(" ");
      if (/또는|혹은|택\s*1|택일|중\s*(?:하나|1|한)|하나\s*이상|우대|가점|권장|선택|면제|해당\s*시/.test(evidence)) {
        unknowns.push("필수 인증의 선택·예외 조건은 정독 확인 필요");
      }
      else {
        const held = new Set((profile.certifications || []).map(certification));
        const missingCertifications = certifications.filter((item) => !held.has(certification(item)));
        if (!missingCertifications.length) positives.push(`확인된 필수 인증 일치: ${certifications.join(", ")}`);
        else if (!certificationsComplete(profile)) unknowns.push("필수 인증 비교 정보 부족: 현재 인증 보유 현황 확인 필요");
        // ★ 규칙 ① (2026-12-08). **인증으로는 자동 탈락시키지 않는다.**
        //
        //   공고가 '필수 인증' 이라고 적어 둔 것의 대부분이 인증이 아니라
        //   **제출서류**였다 (실측 2026-12-07: 33개 공고가 요구한 34건 중 27건이
        //   중소기업확인서·소상공인확인서). 하루면 발급받는 서류이지 미리 갖고
        //   있어야 하는 자격이 아니다. 근거 문장도 '제출서류 | 상품기술서,
        //   유효한 중소기업확인서' 처럼 **서류 목록**이었고, 신청서 서식의 빈칸
        //   ('□소상공인 □소기업 … 중소기업확인서 번호')이 걸린 것도 있었다.
        //   그렇게 231짝이 틀리게 떨어졌다.
        //
        //   어느 글자가 서류이고 어느 글자가 자격인지는 원문을 읽어야 안다.
        //   그래서 **사람에게 넘긴다** (기획서 v2 §5 의 등급 C).
        else unknowns.push(`필수 인증 보유 여부는 정독 확인 필요 (원문이 요구한 것: ${missingCertifications.join(", ")})`);
      }
    }
    // ★ 분야 축 — 이 공고가 무슨 사업인가를 우리 아이템과 댄다.
    //
    // 자격(누가 낼 수 있나)만 보던 것이 LGD 공고에 고객사 13곳을 전원 후보로
    // 올린 원인이다(2026-11-03 실측). 분야는 자격과 다른 질문이다.
    //
    // 빈칸을 부적합으로 쓰지 않는다 — 공고가 분야를 안 적었거나 우리 아이템이
    // 비어 있으면 제외하지 않는다. 1차 수정 때 그 실수로 고객마다 같은 추천이 나왔다.
    const fields = list(requirements, "support_fields");
    const programCodes = options.fieldMappings?.program ?? null;
    const companyCodes = programCodes ? options.fieldMappings!.company(profile) : null;
    if (programCodes && companyCodes) {
      // ★ 2단계 (2026-12-28). 트리 코드끼리 맞댄다. 제외 조건은 예전과 같다 —
      //   분야가 자격이라고 공고에 적혀 있고 분야 칸 전부에 근거가 있을 때만.
      const required = Boolean(fields) && requirements.support_field_required === true
        && hasEvidence(requirements, "support_field_required");
      const result = fieldVerdict(programCodes, companyCodes, required);
      const names = (codes: string[]) => codes.map(fieldCodeName).join(", ");
      if (result?.kind === "hit") positives.push(`확인된 분야 일치: ${names(result.codes)}`);
      else if (result?.kind === "excluded") mismatches.push(`공고 분야와 불일치: ${names(result.codes)} (우리 사업과 무관)`);
      else if (result?.kind === "check") unknowns.push(`분야 일치 여부는 정독 확인 필요: 공고 분야 ${names(result.codes)}`);
      else if (result?.kind === "no_company_fields") unknowns.push("분야 비교 정보 부족: 우리 아이템 분야 확인 필요");
    }
    else if (fields) {
      const ourFields = (profile.itemFields ?? []).filter((value) => value.trim());
      const notOurFields = (profile.itemNotFields ?? []).filter((value) => value.trim());
      const hit = ourFields.find((ours) => fields.some((theirs) => fieldMatches(ours, theirs)));
      // 확실히 아니라고 적어 둔 분야에 걸리는가. 사람이 고른 말만 쓴다.
      const blocked = notOurFields.flatMap((ours) =>
        fields.filter((theirs) => fieldMatches(ours, theirs)).map((theirs) => ({ ours, theirs })));
      if (hit) positives.push(`확인된 분야 일치: ${hit}`);
      else if (blocked.length && requirements.support_field_required === true
        && hasEvidence(requirements, "support_field_required")) {
        // 분야가 자격 요건이라고 공고에 적혀 있을 때만 제외한다.
        // 신청 트랙 구분일 뿐이면(택1 같은 것) 분야가 달라도 낼 수 있다.
        mismatches.push(`공고 분야와 불일치: ${blocked[0].theirs} (우리 사업과 무관)`);
      }
      else if (blocked.length) unknowns.push(`분야 차이 확인 필요: ${blocked[0].theirs}`);
      else if (!ourFields.length) unknowns.push("분야 비교 정보 부족: 우리 아이템 분야 확인 필요");
      else unknowns.push("분야 일치 여부는 정독 확인 필요");
    }
    // Inclusion and size constraints are left for reading; they are outside automatic rejection rules.
    if (requirements.industries_included?.length && (!included || !profile.industries?.some((held) => included.some((item) => industry(held) === industry(item))))) {
      unknowns.push("포함 업종 요건은 정독 확인 필요");
    }
    else if (included && profile.industries?.some((held) => included.some((item) => industry(held) === industry(item)))) {
      positives.push("확인된 포함 업종 일치");
    }
    for (const [key, field, label] of [["max_employees", "employees", "상시근로자"], ["max_revenue_krw", "revenueKrw", "매출"]] as const) {
      const limit = requirements.size?.[key];
      if (limit !== null && limit !== undefined
        && (!hasEvidence(requirements, `size.${key}`) || profile[field] === null || profile[field] > limit)) {
        unknowns.push(`${label} 상한 요건은 정독 확인 필요`);
      }
      else if (limit !== null && limit !== undefined) positives.push(`확인된 ${label} 상한 요건 일치`);
    }
    if (profile.company) {
      const result = companyVerdict(profile.company, notice);
      mismatches.push(...result.mismatches); unknowns.push(...result.unknowns); positives.push(...result.positives);
    }
    const scored = scoring(requirements, profile);
    const conditional = unknowns.length > 0 && positives.length > 0 && Number.isFinite(now);
    const verdict = mismatches.length ? "mismatch" : unknowns.length && !conditional ? "unknown" : "candidate";
    return {
      targetKind: profile.targetKind, targetId: profile.targetId, targetName: profile.targetName, verdict,
      reasons: [...new Set([...mismatches, ...unknowns, ...positives, ...scored.reasons,
        ...(verdict === "candidate" ? [conditional ? "조건부 후보: 확인된 일치가 있으며 나머지 요건은 확인 필요" : "명백한 제외 요건에 해당하지 않음"] : [])])],
      score: scored.score,
    };
  });
  return foldSameOwnerEntities(matches, profiles, ownerRule);
}

/**
 * A program occupies one reading slot even if several targets match; unknowns stay eligible.
 *
 * **확정 후보가 있는 공고를 먼저 채운다.** 점수만 보고 고르면 요건이 하나도
 * 확인되지 않은 공고가 여러 고객사의 요건이 확정된 공고를 밀어낸다.
 */
export function rankDailyCandidates(matches: RankedProgramMatch[], limit = 8): string[] {
  const maximum = Number.isFinite(limit) ? Math.max(0, Math.min(8, Math.floor(limit))) : 8;
  const ranks = new Map<string, { confirmed: number; evidence: number }>();
  for (const match of matches) {
    if (match.verdict === "mismatch" || !match.programId.trim()) continue;
    const rank = ranks.get(match.programId) ?? { confirmed: 0, evidence: 0 };
    if (matchVerdictLabel(match) === "후보") rank.confirmed += 1;
    // ★ 규칙 ⑥ (2026-12-08). 점수 대신 **원문에서 확인된 근거가 몇 개인가**로
    //   가린다. 점수는 늘 0 이라 차례를 매기지 못한다.
    rank.evidence = Math.max(rank.evidence, match.reasons.filter(isConfirmed).length);
    ranks.set(match.programId, rank);
  }
  return [...ranks].sort(([a, left], [b, right]) => right.confirmed - left.confirmed
    || right.evidence - left.evidence || (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, maximum).map(([programId]) => programId);
}

/** 원문에서 **확인된** 근거 한 줄인가. 모름·확인 필요·조건부는 세지 않는다. */
export function isConfirmed(reason: string) {
  return reason.startsWith("확인된 ");
}
