// 테스트가 이 파일을 그대로 실행합니다. @/ 별칭 대신 상대 경로를 씁니다.
import { SCREENING_RULE } from "./screening-claims.ts";
import { cleanSourceKey, inquiryUrl } from "../inquiries/source.ts";
import type { EditorialSlot } from "./types.ts";
import { searchIntentPlanningPrompt, type SearchIntent } from "./search-intent.ts";

/**
 * 새 글쓰기 기준 (2026-12-22 대표 확정).
 *
 * 예전 기준은 모든 글에 같은 틀을 씌웠습니다. 공백 제외 3,500자, 소제목 3개,
 * FAQ 3개, 볼드·느낌표·질문 최소 횟수. 그래서 서류 발급 경로를 묻는 사람에게도
 * 3,500자를 읽혔고, 분량을 채우려고 같은 말을 되풀이했습니다.
 *
 * 이제는 글이 답하는 질문이 무엇이냐에 따라 순서를 다르게 둡니다. 분량은 그
 * 순서를 다 채우면 끝입니다. 사실 확인, 상투어 금지, 100자 넘는 문장 금지는
 * 그대로 둡니다.
 */

export const WRITING_VERSION = 2;

export type WritingRule = {
  /** 화면과 기록에 쓰는 이름. */
  name: string;
  /** 글의 순서. 소제목이 이 순서를 따라갑니다. */
  order: string[];
  /** 글 끝 카톡 안내에 적는 「보내 주실 것」. */
  sendItems: string[];
  /** 서류 발급처럼 혼자 해결할 수 있는 글은 문의 안내를 한 줄로 줄입니다. */
  shortContact?: boolean;
};

export const WRITING_RULES = {
  grant: {
    name: "지원사업·사업계획서",
    order: ["질문에 대한 답", "잘못 쓴 예와 고친 예", "항목별 쓰는 법", "제출 전 체크리스트"],
    sendItems: ["공고문", "지금 써 둔 초안", "회사 소개 자료"],
  },
  fund: {
    name: "정책자금",
    order: ["받을 수 있는지", "막히는 이유", "준비 순서", "계약 전 확인할 것"],
    sendItems: ["업종과 업력", "작년 매출", "필요한 금액과 쓸 곳"],
  },
  cert: {
    name: "기업인증",
    order: ["필요한 회사인지", "조건 표", "서류와 걸리는 기간", "자주 막히는 곳"],
    sendItems: ["필요한 인증 이름", "직원 수", "받아야 하는 날짜"],
  },
  document: {
    name: "서류 발급·시스템",
    order: ["발급 경로", "화면 순서", "자주 나는 오류와 해결", "유효기간"],
    sendItems: ["필요한 서류 이름", "막힌 화면", "제출할 곳"],
    shortContact: true,
  },
  notice: {
    name: "공고 소식",
    order: ["대상·금액·마감 표", "되는 회사와 안 되는 회사", "지금 준비할 것", "공고 원문 주소"],
    sendItems: ["공고 이름", "창업일", "하는 일"],
  },
  companyProfile: {
    name: "회사소개서",
    order: ["질문에 대한 답", "용도별 구성", "전후 비교", "준비할 자료"],
    sendItems: ["지금 쓰는 소개서", "쓸 곳", "필요한 날짜"],
  },
  proposal: {
    name: "제안서·입찰",
    order: ["평가자가 먼저 보는 것", "핵심 장표", "제출 전 체크리스트"],
    sendItems: ["공고문", "원고", "제출일"],
  },
  ir: {
    name: "IR·피치덱",
    order: ["투자자가 궁금한 순서", "장표 구성 표", "뺄 것과 넣을 것"],
    sendItems: ["지금 자료", "발표 시간", "발표 날짜"],
  },
  catalog: {
    name: "카탈로그·브로슈어",
    order: ["용도와 쪽수", "진행 과정", "가격이 달라지는 이유", "인쇄 전 확인"],
    sendItems: ["제품 수", "제품 사진", "인쇄 부수"],
  },
  howTo: {
    name: "만드는 법",
    order: ["따라 할 방법", "자주 하는 실수와 고친 예", "직접 할지 맡길지"],
    sendItems: ["지금 파일", "막힌 곳", "필요한 날짜"],
  },
} satisfies Record<string, WritingRule>;

export type WritingRuleKey = keyof typeof WRITING_RULES;

/**
 * 편성 칸(카테고리·검색어)에서 글쓰기 순서를 고릅니다.
 *
 * 디자인 편성의 카테고리는 요일 이름(「업체 찾는 키워드」「만드는 법·양식」)이라
 * 무엇을 만드는 글인지는 검색어를 봐야 압니다. 「IR자료」는 만드는 법 칸에
 * 있어도 투자자 순서로 쓰는 편이 답에 가깝습니다. 그래서 검색어를 먼저 봅니다.
 */
export function writingRuleFor(input: {
  channel: string;
  category: string;
  keyword?: string | null;
  title?: string | null;
}): WritingRuleKey {
  const words = `${input.keyword || ""} ${input.title || ""}`;
  if (input.channel === "naver_design") {
    if (/IR|피치덱|투자/i.test(words)) return "ir";
    if (/카탈로그|브로슈어|리플렛/.test(words)) return "catalog";
    if (/제안서|입찰|입점/.test(words)) return "proposal";
    if (/만드는 법|양식/.test(input.category)) return "howTo";
    return "companyProfile";
  }
  if (/공고/.test(input.category)) return "notice";
  if (/서류|시스템/.test(input.category)) return "document";
  if (/인증/.test(input.category)) return "cert";
  if (/정책자금/.test(input.category)) return "fund";
  return "grant";
}

export const KAKAO_URL = "http://pf.kakao.com/_xjSKdG";

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

/**
 * 글 끝 카톡 안내.
 *
 * 모델에게 쓰게 하지 않고 코드로 붙입니다. 모델이 쓰면 글마다 말이 달라지고,
 * 주민등록등본 같은 민감한 서류를 보내 달라고 쓰기도 합니다.
 */
export function contactSectionHtml(key: WritingRuleKey, source?: { channel: "consulting" | "design"; key: string }) {
  const rule: WritingRule = WRITING_RULES[key];
  const link = `<a href="${KAKAO_URL}" target="_blank" rel="noopener noreferrer">울림컴퍼니 카카오톡</a>`;
  // 주소에 글 표시를 붙여, 어느 글을 보고 문의했는지 압니다. 카톡은 표시를 붙일 수 없습니다.
  const form = source && cleanSourceKey(source.key)
    ? `<p>카카오톡이 불편하시면 <a href="${escapeHtml(inquiryUrl(source.channel, source.key))}" target="_blank" rel="noopener noreferrer">상담 신청</a>으로 남겨 주셔도 됩니다.</p>`
    : "";
  if (rule.shortContact) {
    return `<p>막히는 곳이 있으면 ${link}으로 ${escapeHtml(rule.sendItems[1])}만 보내 주세요.</p>${form}`;
  }
  const items = rule.sendItems.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
  return `<h2>상담할 때 보내 주시면 좋은 것</h2>`
    + `<p>${link}으로 아래를 보내 주시면 바로 볼 수 있습니다.</p>`
    + `<ol>${items}</ol>`
    + `<p>다 없어도 괜찮습니다. 있는 것만 보내 주세요.</p>${form}`;
}

/** 본문을 쓸 때 붙이는 새 기준. 예전 분량·형식 조건을 대신합니다. */
export function writingRulesPrompt(input: {
  key: WritingRuleKey;
  category: string;
  keyword?: string | null;
  title?: string | null;
}) {
  const rule: WritingRule = WRITING_RULES[input.key];
  return `
[새 글쓰기 기준 — 이 글은 「${rule.name}」 순서로 쓴다]
${input.keyword ? `- 검색어 「${input.keyword}」를 제목 앞쪽에 넣는다. 사람들이 이 말로 찾는다. 띄어쓰기는 맞춤법대로 살린다(예: 사업계획서작성법 → 사업계획서 작성법, 부산정책자금 → 부산 정책자금).` : "- 사람들이 실제로 검색하는 말을 제목 앞쪽에 넣는다."}
${input.title ? `- 편성표에 정해 둔 가제: 「${input.title}」. 뜻을 유지하면 다듬어도 된다.` : ""}
- 첫 문단 두세 문장 안에 질문에 대한 답을 먼저 쓴다. 배경 설명으로 시작하지 않는다.
- 글은 아래 순서를 따른다. 각 단계는 h2 소제목 하나다. 소제목 문구는 독자의 말로 바꿔 쓴다.
${rule.order.map((step, index) => `  ${index + 1}. ${step}`).join("\n")}
- 비교표·전후 비교·체크리스트 중 하나 이상을 넣는다. 표는 ul/ol 로 나눠 쓴다.
- 실제 사례가 없으면 지어내지 않는다. 전후 비교를 예로 들 때는 「이해를 돕기 위한 예시」라고 밝힌다.
- 분량은 위 순서를 다 채우면 끝이다. 글자 수를 채우려고 같은 말을 되풀이하지 않는다.
- FAQ는 순서에서 다루지 못한, 사람들이 실제로 묻는 질문이 있을 때만 0~3개 쓴다.
- FAQ 답은 본문과 같은 사업의 조건으로 쓴다. 이름이 비슷한 다른 사업의 자격·금액·시기를 섞지 않는다.
- 통합공고에 없거나 끝난 사업을 신청할 길처럼 안내하지 않는다.
${["grant", "fund", "cert", "notice"].includes(input.key) ? `${SCREENING_RULE}\n` : ""}- 납세증명서처럼 유효기간이 짧은 서류는 미리 떼라고 하지 않는다. 지금은 체납 여부를 확인하고 접수 직전에 발급하라고 쓴다.
- 금액이 정해지지 않은 울림 서비스 가격은 숫자로 쓰지 않는다. 가격이 달라지는 이유만 쓴다.
- 글 끝에 상담 안내·카카오톡 문구를 쓰지 않는다. 시스템이 정해진 문구를 붙인다.`;
}

/**
 * 새 요일표 (2026-12-22 대표 확정). 주 7편.
 *
 * 컨설팅 월·수·목·금, 디자인 화·수·목. 홈페이지 칼럼은 그대로 둡니다.
 * 키는 예전 표와 겹치게 두어도 됩니다. 하루에 두 표가 같이 쓰이는 일이 없고,
 * 같은 키는 같은 자리이기 때문입니다.
 */
export const NEW_BLOG_SLOTS: (EditorialSlot & { category: string })[] = [
  { key: "consult-mon", channel: "naver_consulting", format: "informational", weekday: 1, hour: 10, label: "지원사업·사업계획서", category: "지원사업·사업계획서" },
  { key: "consult-wed", channel: "naver_consulting", format: "informational", weekday: 3, hour: 10, label: "서류 발급·시스템", category: "서류 발급·시스템" },
  { key: "consult-thu", channel: "naver_consulting", format: "informational", weekday: 4, hour: 10, label: "정책자금·기업인증", category: "정책자금" },
  { key: "consult-fri", channel: "naver_consulting", format: "informational", weekday: 5, hour: 10, label: "공고 소식·지원사업", category: "공고 소식" },
  { key: "design-tue", channel: "naver_design", format: "portfolio", weekday: 2, hour: 9, label: "포트폴리오", category: "포트폴리오" },
  { key: "design-wed", channel: "naver_design", format: "design_insight", weekday: 3, hour: 9, label: "업체 찾는 키워드", category: "업체 찾는 키워드" },
  { key: "design-thu", channel: "naver_design", format: "design_insight", weekday: 4, hour: 9, label: "만드는 법·양식", category: "만드는 법·양식" },
];

function isoWeek(date: string) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + 4 - (value.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(value.getUTCFullYear(), 0, 1));
  return Math.ceil((((value.getTime() - yearStart.getTime()) / 86_400_000) + 1) / 7);
}

/**
 * 편성표에 그날 글이 없을 때 쓸 카테고리.
 *
 * 목요일은 정책자금과 기업인증을 번갈아, 금요일은 1~3월에만 공고 소식이고
 * 나머지 달은 지원사업 글입니다. 공고가 1~3월에 몰리기 때문입니다.
 */
export function defaultCategoryFor(slot: { key: string; category?: string }, date: string) {
  if (slot.key === "consult-thu") return isoWeek(date) % 2 === 0 ? "정책자금" : "기업인증";
  if (slot.key === "consult-fri") return Number(date.slice(5, 7)) <= 3 ? "공고 소식" : "지원사업·사업계획서";
  return slot.category || "";
}

/** 새 기준으로 쓸 글 한 편의 주문. 작업 항목 metadata.writingPlan 에 남겨 수정 때도 같은 기준을 씁니다. */
export type WritingPlan = {
  version: typeof WRITING_VERSION;
  ruleKey: WritingRuleKey;
  category: string;
  keyword: string | null;
  title: string | null;
  /** 편성표 칸 id. 편성 없이 카테고리만 정해 쓴 날은 null. */
  topicId: string | null;
  materials: string[];
  /** 편성 단계에서 정한 검색 의도. 없으면 카테고리 순서만으로 씁니다. */
  intent?: SearchIntent | null;
};

export function writingPlanFrom(input: {
  channel: string;
  category: string;
  keyword?: string | null;
  title?: string | null;
  topicId?: string | null;
  materials?: string[];
  intent?: SearchIntent | null;
}): WritingPlan {
  return {
    version: WRITING_VERSION,
    ruleKey: writingRuleFor(input),
    category: input.category,
    keyword: input.keyword || null,
    title: input.title || null,
    topicId: input.topicId || null,
    materials: input.materials || [],
    ...(input.intent ? { intent: input.intent } : {}),
  };
}

export function isWritingPlan(value: unknown): value is WritingPlan {
  if (!value || typeof value !== "object") return false;
  const plan = value as Partial<WritingPlan>;
  return plan.version === WRITING_VERSION
    && typeof plan.ruleKey === "string" && plan.ruleKey in WRITING_RULES
    && typeof plan.category === "string";
}

/** 주제를 뽑을 때 붙이는 지시. 편성 칸이 있으면 그 주제 안에서, 없으면 카테고리 안에서 고릅니다. */
export function writingPlanningRules(plan: WritingPlan) {
  const rule: WritingRule = WRITING_RULES[plan.ruleKey];
  return `
[편성표 주문 — 새 글쓰기 기준]
- 카테고리: ${plan.category} (글 순서: ${rule.order.join(" → ")})
${plan.keyword ? `- 검색어: ${plan.keyword}. 후보 5개 모두 이 검색어로 찾는 사람이 궁금해하는 질문 하나씩에 답한다.` : "- 이 카테고리에서 사람들이 실제로 검색하는 질문 하나를 골라 답한다."}
${plan.title ? `- 편성표 가제: ${plan.title}. 후보 하나는 이 가제 그대로 잡는다.` : ""}
- 이 카테고리를 벗어난 주제는 후보로 만들지 않는다.
- 지원사업을 여러 개 모은 종합 안내는 만들지 않는다.${plan.intent ? searchIntentPlanningPrompt(plan.intent) : ""}`;
}
