// 테스트가 이 파일을 그대로 실행합니다. @/ 별칭 대신 상대 경로를 씁니다.
import { WRITING_RULES, WRITING_VERSION } from "../content-ops/category-writing.ts";
import {
  normalizeKeyword,
  sanitizeSearchIntent,
  searchIntentWritingPrompt,
  type SearchIntent,
} from "../content-ops/search-intent.ts";
import { friendlyStyleIssues } from "../content-ops/editorial-style.ts";
import { SCREENING_RULE } from "../content-ops/screening-claims.ts";
import type { ColumnBrand } from "./brands.ts";
import type { ColumnTopicPlan } from "./topic-plan.ts";

/**
 * 칼럼에 쓰는 새 글쓰기 기준 (2026-12-27).
 *
 * 블로그는 12월 22일에 바꿨는데 칼럼은 예전 틀(3,500자, 소제목 3개, FAQ 3~4개)이
 * 남아 있었습니다. 이제 칼럼도 찾는 사람의 질문을 먼저 정하고 그 답으로 씁니다.
 *
 * 대표의 말을 살리는 규칙(인용문, 승인 원천자료), 표, 도식은 칼럼만의 것이라 그대로 둡니다.
 * 켜고 끄는 것은 블로그와 같은 스위치를 따릅니다(content_writing_settings).
 */
export type ColumnWriting = {
  version: typeof WRITING_VERSION;
  name: string;
  order: string[];
  keyword: string | null;
  /** 주제를 정하지 못한 날은 null. 글 순서만으로 씁니다. */
  intent: SearchIntent | null;
};

type Order = { name: string; order: string[] };

const MANAGEMENT: Order = {
  name: "경영 판단",
  order: ["질문에 대한 답", "흔히 잘못 판단하는 곳", "판단 기준", "바로 해 볼 일"],
};

/** 결과물이 정해지지 않은 디자인 주제는 「만드는 법」 순서로 씁니다. */
const DESIGN_ORDER: Record<string, Order> = {
  "회사소개서·브로슈어": WRITING_RULES.companyProfile,
  "제안서·기획서": WRITING_RULES.proposal,
  "IR·투자 자료": WRITING_RULES.ir,
  "리플렛·전단·팸플릿": WRITING_RULES.catalog,
};

/** 블로그와 겹치는 주제군은 블로그 순서를 그대로 씁니다. 여기 없는 주제군은 「경영 판단」입니다. */
const ORDER_BY_FAMILY: Record<string, Order> = {
  "정부지원사업·R&D": WRITING_RULES.grant,
  "사업계획서·IR": WRITING_RULES.grant,
  "정책자금·융자·투자유치": WRITING_RULES.fund,
  "기업인증·제품인증·해외인증": WRITING_RULES.cert,
  "조달·입찰·공공시장": {
    name: "조달·입찰",
    order: ["참여할 수 있는지", "등록과 준비 순서", "자주 막히는 곳", "제출 전 체크리스트"],
  },
  "창업·법인설립": {
    name: "창업·법인설립",
    order: ["질문에 대한 답", "상황별로 고를 것", "준비 순서와 서류", "자주 하는 실수"],
  },
  "컨설팅 사례·대표자 인터뷰": {
    name: "사례",
    order: ["어떤 상황이었는지", "무엇을 먼저 봤는지", "어떻게 풀었는지", "우리 회사에 적용할 기준"],
  },
};

/**
 * 이보다 짧으면 한 번 더 채웁니다. 분량을 맞추려는 것이 아니라, 첫 시험 칼럼(998자)처럼
 * 꼭 답할 것을 한두 문장으로 지나간 글을 잡으려는 것입니다. 채운 뒤에도 짧으면 그대로 둡니다.
 */
export const COLUMN_THIN_BODY_CHARS = 1800;

/** 이보다 짧으면 글이 끊겼거나 비어 온 것으로 봅니다. 분량 목표가 아닙니다. */
export const COLUMN_BROKEN_BODY_CHARS = 800;

export function columnWritingFrom(plan: ColumnTopicPlan | null, brand: ColumnBrand = "consulting"): ColumnWriting {
  const { name, order } = (brand === "design"
    ? DESIGN_ORDER[plan?.topicFamily || ""] || WRITING_RULES.howTo
    : ORDER_BY_FAMILY[plan?.topicFamily || ""] || MANAGEMENT) as Order;
  return {
    version: WRITING_VERSION,
    name,
    order: [...order],
    keyword: (typeof plan?.searchKeyword === "string" && plan.searchKeyword.trim().slice(0, 60)) || null,
    intent: plan ? sanitizeSearchIntent({
      searcher: plan.audience,
      question: plan.question,
      mustAnswer: plan.mustAnswer,
      skip: plan.skip,
      gap: plan.angle,
      titleIdea: plan.workingTitle,
    }, { source: "ai", updatedBy: null }) : null,
  };
}

export type ColumnKeyword = { category: string; keyword: string; monthlySearch: number };

/** 검색어 표에 있는 말을 고른 후보를 앞에 둡니다. 하나도 없으면 그대로 씁니다. */
export function plansWithKnownKeyword<T extends { searchKeyword?: string }>(plans: T[], keywords: ColumnKeyword[]) {
  const known = new Set(keywords.map((item) => normalizeKeyword(item.keyword)));
  const matched = plans.filter((plan) => (
    typeof plan.searchKeyword === "string" && known.has(normalizeKeyword(plan.searchKeyword))
  ));
  return matched.length ? matched : plans;
}

function keywordTable(keywords: ColumnKeyword[]) {
  const groups = new Map<string, string[]>();
  for (const item of keywords) {
    groups.set(item.category, [...(groups.get(item.category) || []), `${item.keyword} ${item.monthlySearch}`]);
  }
  return [...groups].map(([category, items]) => `- ${category}: ${items.join(", ")}`).join("\n");
}

/** 주제를 고를 때 새로 정할 것. 검색어, 질문, 꼭 답할 것을 글보다 먼저 정합니다. */
export function columnIntentPlanningRules(keywords: ColumnKeyword[]) {
  return `
[검색어가 먼저 — 주제보다 앞서 정한다]
1. searchKeyword: 아래 표에서 말 하나를 고른다. 표의 말은 모두 울림이 실제로 하는 일이다. 띄어쓰기 없이 그대로 적는다.
   지정 주제가 있으면 그 주제에 맞는 말을 고르고, 표에 없으면 사람들이 실제로 치는 짧은 말을 쓴다.
   우선 주제군 가운데 표에 맞는 말이 없는 주제군은 건너뛴다. 목록에 맞는 것이 없으면 다른 주제군이어도 된다.
2. question: 그 말만 검색창에 친 사람이 대부분 궁금해하는 것 한 문장. 묻는 사람의 말투로 쓴다.
   「사업계획서」를 친 사람은 쓰는 법이나 구성이 궁금하다. 사업 방향을 바꾸는 이야기는 틀린 질문이다.
   제목에서 검색어를 빼도 말이 되면 잘못 고른 것이다. 다시 고른다.
3. primaryTopic·angle·workingTitle 은 그 질문에 답하는 것으로 정한다.
- audience 에 업종·업력·매출 같은 조건을 지어내지 않는다. 그 말을 검색할 만한 넓은 사람으로 적는다.
- mustAnswer: 글이 꼭 답해야 할 것 3~4개.
- skip: 그 사람에게 필요 없는 곁가지 0~2개.
- workingTitle 은 검색어를 앞쪽에 두고 맞춤법대로 띄어 쓴다.
- 금액·날짜 같은 사실은 여기서 정하지 않는다. 심사 방식과 가점도 사실이다. 「PT 심사」, 「멘토링」, 「가점」이 있다고 전제한 질문을 만들지 않는다.
  심사가 궁금할 것 같으면 「어떻게 심사하나요」처럼 묻는다.

[검색어 표 — 월 검색량. 이번 달 블로그와 최근 칼럼이 쓴 말은 뺐다]
${keywords.length ? keywordTable(keywords) : "없음"}`;
}

/** 본문을 쓸 때 붙이는 새 기준. 예전 분량·형식 조건을 대신합니다. */
export function columnWritingPrompt(writing: ColumnWriting) {
  return `${writing.intent ? searchIntentWritingPrompt(writing.intent) : ""}

[새 글쓰기 기준 — 「${writing.name}」 순서로 쓴다]
${writing.keyword
    ? `- 검색어 「${writing.keyword}」를 제목 앞쪽에 넣는다. 띄어쓰기는 맞춤법대로 살린다(예: 사업계획서작성법 → 사업계획서 작성법).`
    : "- 사람들이 실제로 검색하는 말을 제목 앞쪽에 넣는다."}
- 첫 문단 두세 문장 안에 질문에 대한 답을 먼저 쓴다. 배경 설명으로 시작하지 않는다.
- 글은 아래 순서를 따른다. 각 단계는 h2 소제목 하나다. 소제목 문구는 독자의 말로 바꿔 쓴다. 단계 이름과 번호는 소제목에 넣지 않는다.
${writing.order.map((step, index) => `  ${index + 1}. ${step}`).join("\n")}
- 꼭 답할 것마다 읽는 사람이 그대로 따라 할 수 있게 쓴다. 어디에서 무엇을 보는지, 어떤 순서로 하는지, 어떻게 쓰면 되는지까지 적는다.
  하나마다 구체적인 예시나 고친 예를 하나씩 붙인다. 한두 문장으로 지나가지 않는다.
  따라 할 순서가 있으면 문단에 몰아 쓰지 말고 ol 로 한 단계씩 나눈다. 단계마다 무엇을 누르거나 준비하는지 적는다.
- 법에 「할 수 있다」로 적힌 불이익을 「된다」로 단정하지 않는다. 신고 기한과 취소·제재 기준을 섞지 않는다.
- 분량은 위 순서를 다 채우면 끝이다. 글자 수를 채우려고 같은 말을 되풀이하지 않는다.
- 사업을 처음 하는 사람도 아는 말로 쓴다. 외국어 경영 용어(피벗팅, 런웨이, 가치 제안 등)는 제목과 본문에 쓰지 않는다.
  영문 약자는 한글 이름을 먼저 쓰고 괄호 안에 약자를 적는다(예: 한국산업기술진흥협회(KOITA)).
  제도 이름처럼 꼭 써야 하는 말은 처음 나올 때 바로 옆에서 풀어 쓴다.
- 자료에 없는 비율·기간·금액을 기준처럼 쓰지 않는다. 「80%」, 「최소 6개월」 같은 숫자를 예로도 만들지 않는다.
- 질문에 답하는 데 필요 없는 예산 규모와 제도 소식은 공식 자료에 있어도 쓰지 않는다. 출처 개수를 채우려고 넣지도 않는다.
- [울림 정책 소식지 자료]가 있으면 자격, 업력, 한도, 금리, 기간은 그 값으로 쓴다. 조사 결과와 다르면 소식지 자료가 맞다.
${SCREENING_RULE}
- 대표의 말은 바로 그 문단의 내용을 말한 것일 때만 인용한다. 앞뒤 문장은 인용의 뜻을 그대로 이어 간다. 반박하거나 다른 결론을 붙이지 않는다.
  질문에 맞는 원천자료가 없으면 contentKind 를 informational 로 하고 인용하지 않는다. 이 규칙이 다른 인용 규칙보다 먼저다.
- 실제 사례가 없으면 지어내지 않는다. 예를 들 때는 「이해를 돕기 위한 예시」라고 밝히고 「~라면 ~합니다」처럼 가정으로 쓴다.
  예시를 「통과한 사례가 있습니다」, 「지적받는 경우가 있습니다」처럼 있었던 일로 쓰지 않는다.
- 인용할 때는 바로 앞 문장에서 「울림컴퍼니 대표는 이렇게 말합니다」처럼 누구의 말인지 밝힌다.
- 대출과 지원사업은 다른 것이다. 지원사업을 두고 한 대표의 말을 대출 글에 쓰지 않고, 그 반대도 마찬가지다.
- excerpt 는 질문에 대한 답을 한두 문장으로 쓴다. 비워 두지 않는다.
- FAQ는 본문에서 다루지 못한, 사람들이 실제로 묻는 질문이 있을 때만 0~3개 쓴다. 질문은 실제 기업 고객의 말로 쓴다.
- FAQ 답은 본문과 같은 사업의 조건으로 쓴다. 이름이 비슷한 다른 사업의 자격·금액·시기를 섞지 않는다.
- 통합공고에 없거나 끝난 사업을 신청할 길처럼 안내하지 않는다.
- 납세증명서처럼 유효기간이 짧은 서류는 미리 떼라고 하지 않는다. 접수 직전에 발급하라고 쓴다.
- 금액이 정해지지 않은 울림 서비스 가격은 숫자로 쓰지 않는다.
${writing.intent ? `- 꼭 답할 것은 처음부터 이렇게 쓴다.
${columnDeepeningGuide(writing)}
` : ""}- 글 끝에 상담 안내나 회사 소개를 쓰지 않는다. 화면 아래에 상담 안내가 따로 있다.`;
}

/** 얕은 글을 다시 쓸 때, 꼭 답할 것마다 무엇을 채울지. */
export function columnDeepeningGuide(writing: ColumnWriting) {
  const answers = writing.intent?.mustAnswer || [];
  return `${answers.map((item, index) => `${index + 1}) ${item}`).join("\n")}
하나마다 이 세 가지를 모두 담으세요.
- 어디에서 무엇을 어떤 순서로 하는지 (순서가 있으면 ol 로 한 단계씩)
- 「이해를 돕기 위한 예시」로 밝힌 구체적인 상황 하나와 그때 할 일
- 사람들이 자주 틀리는 점과 그 까닭
자료에 없는 것은 비워 두고, 있는 것만 자세히 풉니다.`;
}

/** 쉬운 말이 따로 있는 말. 걸리면 그 부분만 다시 씁니다. 괄호 안에 함께 적은 것은 둡니다. */
const HARD_WORDS: [RegExp, string, string][] = [
  [/(?<!\()피[벗봇](?:팅)?/g, "피벗팅", "사업 방향 바꾸기"],
  [/(?<!\()런웨이/g, "런웨이", "지금 돈으로 버틸 수 있는 기간"],
  [/(?<!\()가치 ?제안/g, "가치 제안", "고객이 돈을 내는 이유"],
  [/(?<!\()페인 ?포인트/g, "페인포인트", "고객이 불편해하는 점"],
  [/(?<!\()마일스톤/g, "마일스톤", "단계별 목표"],
  [/(?<!\()인사이트/g, "인사이트", "알게 된 점"],
  [/(?<!\()니즈/g, "니즈", "필요한 것"],
  [/(?<!\()리스크/g, "리스크", "위험"],
];

export function hardWordIssues(html: string, keyword?: string | null) {
  const text = html.replace(/<blockquote[\s>][\s\S]*?<\/blockquote>/gi, " ").replace(/<[^>]+>/g, " ");
  const found = HARD_WORDS.filter(([pattern, word]) => !keyword?.includes(word) && text.match(pattern));
  return found.length
    ? [`어려운 말이 있습니다. 쉬운 말로 바꿔 주세요. (${found.map(([, word, plain]) => `${word} → ${plain}`).join(", ")})`]
    : [];
}

/** 정보형 글에서 인용문을 뺍니다. 맞는 대표 말씀이 없을 때 쓰는 유형이라, 있으면 잘못 끼워 넣은 것입니다. */
export function withoutQuotes(html: string) {
  // 「대표는 이렇게 말합니다.」만 덩그러니 남지 않게, 바로 앞 소개 문단도 함께 뺍니다.
  return html
    .replace(/<p>(?:(?!<\/p>)[\s\S])*대표(?:(?!<\/p>)[\s\S])*(?:말합니다|말했습니다|강조합니다|설명합니다|조언합니다)[.:]?\s*<\/p>\s*(?=<blockquote[\s>])/gi, "")
    .replace(/<blockquote[\s>][\s\S]*?<\/blockquote>/gi, "");
}

/** 목록과 검색 결과에 나갈 요약. 비어 왔으면 첫 문단에서 가져옵니다. */
export function columnExcerpt(excerpt: string | null | undefined, bodyHtml: string) {
  if (excerpt?.trim()) return excerpt.trim();
  const first = (bodyHtml.match(/<p[\s>][\s\S]*?<\/p>/i)?.[0] || "").replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
  let summary = "";
  for (const sentence of first.split(/(?<=[.!?])\s+/)) {
    if (summary && summary.length + sentence.length > 160) break;
    summary = `${summary} ${sentence}`.trim();
  }
  return summary.slice(0, 200);
}

/** 깨진 글자, 있었던 일처럼 쓴 예시, 누구 말인지 없는 인용. 걸리면 그 부분만 다시 씁니다. */
export function wordingIssues(html: string) {
  const issues: string[] = [];
  const text = html.replace(/<svg[\s>][\s\S]*?<\/svg>/gi, " ").replace(/<br\b[^>]*>/gi, " ").replace(/<\/?strong>/gi, "")
    .replace(/<[^>]+>/g, "\n").replace(/[ \t]+/g, " ");
  const stray = text.match(/[가-힣] (?!(?:vs|or|and|of|cm|mm|km|kg|ml|pdf|ppt|hwp|jpg|png|app|web|ai) )[a-z]{1,4} [가-힣]+/);
  if (stray) issues.push(`글자가 깨진 곳이 있습니다. 문맥에 맞는 우리말로 고쳐 주세요. (${stray[0]})`);
  const fake = text.split(/\n|(?<=[.!?]) /).find((line) => /예시/.test(line) && /(?:사례|경우|적)[이가]? ?(?:있습니다|있었습니다|많습니다)/.test(line));
  if (fake) issues.push(`예시를 실제 있었던 일처럼 썼습니다. 「~라면 ~합니다」로 바꿔 주세요. (${fake.trim().slice(0, 60)})`);
  for (const match of html.matchAll(/<blockquote[\s>][\s\S]*?<\/blockquote>/gi)) {
    const around = `${html.slice(0, match.index).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(-120)} ${match[0]}`;
    if (!around.includes("대표")) {
      issues.push("인용문이 누구의 말인지 없습니다. 바로 앞 문장에서 울림컴퍼니 대표의 말이라고 밝혀 주세요. 인용문은 바꾸지 마세요.");
      break;
    }
  }
  return issues;
}

/** 새 기준 글의 검사. 분량·소제목·볼드의 최소 기준은 없고, 많은 쪽과 끊긴 글만 봅니다. */
export function columnWritingIssues(input: {
  chars: number;
  proseHtml: string;
  bodyHtml: string;
  faqs: { question: string; answer: string }[];
  keyword?: string | null;
}) {
  const styleIssues = friendlyStyleIssues(input.proseHtml, input.faqs, { minimumEmphasis: false });
  styleIssues.push(...hardWordIssues(`${input.proseHtml} ${input.faqs.map((faq) => `${faq.question} ${faq.answer}`).join(" ")}`, input.keyword));
  styleIssues.push(...wordingIssues(input.bodyHtml));
  if (input.faqs.length > 4) styleIssues.push("FAQ는 4개 이하로 줄여 주세요.");
  return {
    structureIssues: input.chars < COLUMN_BROKEN_BODY_CHARS
      ? [`본문이 끊긴 것 같습니다(${input.chars}자).`]
      : [],
    styleIssues,
  };
}

function quotesOf(html: string) {
  return (html.match(/<blockquote[\s>][\s\S]*?<\/blockquote>/gi) || []).join("\n");
}

/** 앞뒤 확인이 대표의 말(인용문)을 바꾸지 못하게 합니다. 바꾸려 하면 사람에게 넘깁니다. */
export function keepsQuotes(before: string, after: string) {
  return quotesOf(before) === quotesOf(after);
}
