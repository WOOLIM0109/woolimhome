// 테스트가 이 파일을 그대로 실행합니다. @/ 별칭 대신 상대 경로를 씁니다.
import { contactSectionHtml, writingRuleFor, type WritingRuleKey } from "./category-writing.ts";
import type { SearchIntent } from "./search-intent.ts";
import { type CaseMaterial, caseNotePrompt } from "./case-note.ts";

/**
 * 포트폴리오 글의 새 기준 (2026-12-23).
 *
 * 12/21 대표 지적: 디자인 블로그에 포트폴리오 「사례형」 글이 안 보이고, 제목이
 * 분류 라벨처럼 붙어 있다. 그때 「포트폴리오는 사례 이야기로 쓴다」고 정했는데
 * 글쓰기 기준을 만들면서 빠뜨렸습니다.
 *
 * 그런데 우리 포트폴리오 글은 「사업제안서」 1위, 「피치덱」 3위였습니다(12/21 순위 조사).
 * 의뢰로 이어지는 검색어에서 이미 먹히는 글이라, 검색어를 정해 그 질문에 답하는
 * 사례로 씁니다.
 */

/** 문서 종류 → 12/21에 검증한 검색어. 위에서부터 먼저 맞는 것을 씁니다. */
export const PORTFOLIO_KEYWORD_RULES: [RegExp, string][] = [
  [/피치\s*덱|pitch/i, "피치덱"],
  [/\bIR\b|IR\s*자료|투자\s*(유치|설명)|IR덱/i, "IR자료"],
  [/입점/, "입점제안서"],
  [/입찰|조달|공공\s*제안/, "입찰제안서"],
  [/사업\s*제안/, "사업제안서"],
  [/카탈로그/, "카탈로그제작"],
  [/브로슈어|리플렛|리플릿/, "브로슈어제작"],
  [/회사\s*소개|기업\s*소개|company\s*profile/i, "회사소개서제작"],
  [/사업\s*계획/, "사업계획서PPT"],
  [/보고서|백서|연차/, "보고서디자인"],
  [/제안/, "제안서디자인"],
];

/** 어느 것에도 맞지 않을 때. 디자인 블로그에서 가장 넓게 찾는 말입니다. */
export const PORTFOLIO_DEFAULT_KEYWORD = "PPT디자인";

export const PORTFOLIO_KEYWORDS = [...new Set([...PORTFOLIO_KEYWORD_RULES.map(([, keyword]) => keyword), PORTFOLIO_DEFAULT_KEYWORD])];

/** 문서 종류를 먼저 보고, 모르면 장표에서 읽은 제목을 봅니다. */
export function portfolioKeywordFor(documentType: string | null | undefined, publicTitles: string[] = []) {
  for (const text of [documentType || "", publicTitles.slice(0, 6).join(" ")]) {
    const match = PORTFOLIO_KEYWORD_RULES.find(([pattern]) => pattern.test(text));
    if (match) return match[1];
  }
  return PORTFOLIO_DEFAULT_KEYWORD;
}

export type PortfolioWriting = {
  keyword: string;
  ruleKey: WritingRuleKey;
  intent: SearchIntent | null;
  /** 직원이 적은 메모와 후기 이미지에서 읽은 내용. 없으면 이미지에서 보이는 것만으로 씁니다. */
  material?: CaseMaterial | null;
};

export function portfolioWritingFrom(keyword: string, intent: SearchIntent | null, material: CaseMaterial | null = null): PortfolioWriting {
  return { keyword, ruleKey: writingRuleFor({ channel: "naver_design", category: "포트폴리오", keyword }), intent, material };
}

/** 예전의 「2,800~3,500자, H2 5개, FAQ 4개」 대신 들어가는 지시. */
export function portfolioWritingPrompt(writing: PortfolioWriting) {
  const intent = writing.intent;
  return `
[새 글쓰기 기준 — 사례 이야기로 쓴다]
- 검색어: 「${writing.keyword}」. 사람들이 이 말로 맡길 곳을 찾는다. 제목 앞쪽에 넣고, 맞춤법대로 띄어 쓴다.
- 제목은 분류 라벨이 아니라 사례 이야기다. 「검색어 + 이 문서가 풀어야 했던 것 + 어떻게 풀었나」가 한 줄에 보이게 쓴다.
  나쁜 예: 「바이오 IR 피치덱 디자인」 / 좋은 예: 「IR자료, 투자자가 첫 세 장에서 기술을 이해하게 만든 바이오 기업 사례」
${intent ? `- 이 검색어로 찾는 사람이 궁금한 것: ${intent.question}
  첫 문단 두세 문장 안에서 이 사례로 그 질문에 답한다.
- 글이 꼭 답할 것 (사례 안에서 보여 준다):
${intent.mustAnswer.map((item) => `  · ${item}`).join("\n")}
${intent.skip.length ? `- 쓰지 않을 것: ${intent.skip.join(", ")}` : ""}` : "- 첫 문단 두세 문장 안에서 이 검색어로 찾는 사람이 가장 궁금해할 것에 이 사례로 답한다."}
- 글 순서 (각 단계는 h2 하나, 소제목은 독자의 말로):
  1. 어떤 문서였나: 누구에게 무엇을 말해야 하는 자료였는지
  2. 이런 문서가 흔히 막히는 곳: 이 종류의 문서에서 일반적으로 어려운 점. 의뢰인이 실제로 한 말처럼 쓰지 않는다
  3. 어떻게 풀었나: 이미지에서 확인되는 장표 구성·도식·읽는 순서로 설명한다
  4. 맡기기 전에 준비하면 좋은 것: 이 종류의 문서를 맡길 때 미리 정해 두면 좋은 것
- 분량은 위 순서를 다 채우면 끝이다. 글자 수를 채우려고 같은 말을 되풀이하지 않는다.
- FAQ는 순서에서 다루지 못한, 의뢰 고객이 실제로 묻는 질문이 있을 때만 0~3개 쓴다.
- 금액이 정해지지 않은 울림 서비스 가격은 숫자로 쓰지 않는다.
- 글 끝에 상담 안내·카카오톡 문구를 쓰지 않는다. 시스템이 정해진 문구를 붙인다.${caseNotePrompt(writing.material)}`;
}

export function portfolioContactSection(writing: PortfolioWriting, workItemId?: string | null) {
  return contactSectionHtml(writing.ruleKey, workItemId ? { channel: "design", key: `item-${workItemId}` } : undefined);
}
