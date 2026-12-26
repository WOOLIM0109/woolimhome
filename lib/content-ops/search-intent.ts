// 테스트가 이 파일을 그대로 실행합니다. @/ 별칭 대신 상대 경로를 씁니다.
import topPosts from "./naver-top-posts.json" with { type: "json" };

/**
 * 검색 의도: 이 검색어로 찾는 사람이 실제로 궁금한 것.
 *
 * 글은 이것에 답하려고 씁니다. 카테고리 글 순서는 틀일 뿐이고, 여기 적힌
 * 「꼭 답할 것」이 먼저입니다. 편성 단계에서 미리 정해 두고 직원이 보고
 * 고칠 수 있게 합니다. 글 쓰는 순간에 정하면 글 한 편에 쓸 시간(4분)을 넘깁니다.
 */
export type SearchIntent = {
  /** 누가, 어떤 상황에서 찾는지 한 문장. */
  searcher: string;
  /** 첫 문단에서 바로 답할 질문. */
  question: string;
  /** 글이 꼭 답해야 할 것 3~5개. */
  mustAnswer: string[];
  /** 이 검색어로 찾는 사람에게 필요 없는 것. 글에 넣지 않습니다. */
  skip: string[];
  /** 상위 글이 놓친 것. 우리 글이 더 나을 자리입니다. */
  gap: string;
  /** 의도에 맞춘 제목 안. 편성 제목을 바꿀지는 사람이 정합니다. */
  titleIdea: string;
  /** 참고한 네이버 상위 글 제목. */
  topTitles: string[];
  checkedAt: string;
  /** ai: AI가 정함, staff: 직원이 고침. 직원이 고친 것은 AI가 덮어쓰지 않습니다. */
  source: "ai" | "staff";
  updatedBy: string | null;
};

export const SEARCH_INTENT_LIMITS = { text: 200, items: 5, item: 120 } as const;

export function normalizeKeyword(value: string) {
  return value.replace(/\s/g, "").slice(0, 60);
}

type TopPost = { rank: number; title: string; blog: string; date: string };
const TOP_POSTS = topPosts as { collectedAt: string; keywords: Record<string, TopPost[]> };

/** 12/21에 모은 네이버 블로그 상위 5개 글. 없는 검색어는 빈 배열입니다. */
export function naverTopPosts(keyword: string) {
  return {
    collectedAt: TOP_POSTS.collectedAt,
    posts: TOP_POSTS.keywords[normalizeKeyword(keyword)] || [],
  };
}

function cleanText(value: unknown, limit: number = SEARCH_INTENT_LIMITS.text) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, limit) : "";
}

function cleanList(value: unknown, max: number = SEARCH_INTENT_LIMITS.items) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => cleanText(item, SEARCH_INTENT_LIMITS.item)).filter(Boolean).slice(0, max);
}

/** 사람이 고친 값이나 AI 답을 같은 모양으로 다듬습니다. 질문과 꼭 답할 것이 없으면 null. */
export function sanitizeSearchIntent(
  value: unknown,
  meta: { source: SearchIntent["source"]; updatedBy: string | null; checkedAt?: string; topTitles?: string[] },
): SearchIntent | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const question = cleanText(raw.question);
  const mustAnswer = cleanList(raw.mustAnswer);
  if (!question || !mustAnswer.length) return null;
  return {
    searcher: cleanText(raw.searcher),
    question,
    mustAnswer,
    skip: cleanList(raw.skip, 3),
    gap: cleanText(raw.gap),
    titleIdea: cleanText(raw.titleIdea, 80),
    topTitles: meta.topTitles ?? cleanList(raw.topTitles),
    checkedAt: meta.checkedAt || new Date().toISOString(),
    source: meta.source,
    updatedBy: meta.updatedBy,
  };
}

/** AI 답에서 JSON 하나를 꺼냅니다. 코드 블록이나 앞뒤 말이 붙어 와도 됩니다. */
export function parseSearchIntentReply(text: string) {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as unknown;
  } catch {
    return null;
  }
}

export function searchIntentRequestPrompt(input: {
  keyword: string;
  channel: string;
  category: string;
  title: string | null;
  today: string;
}) {
  const { collectedAt, posts } = naverTopPosts(input.keyword);
  const reader = input.channel === "naver_design"
    ? "디자인(PPT·회사소개서·IR·제안서·카탈로그)을 맡기거나 직접 만들려는 사람"
    : "정부지원사업·정책자금·기업 인증·서류 발급을 알아보는 대표와 실무자";
  return `당신은 울림컴퍼니 블로그의 검색 의도 담당자입니다. 오늘: ${input.today}

검색어: 「${input.keyword}」
블로그 카테고리: ${input.category}
읽는 사람: ${reader}
${input.title ? `편성표 가제: 「${input.title}」` : ""}

할 일: 이 검색어로 네이버·구글에서 찾는 사람이 실제로 알고 싶은 것을 정합니다.
1. 이 검색어를 직접 검색해 상위 글과 함께 뜨는 질문을 봅니다.
2. 사람들이 이 말을 칠 때의 상황(무엇을 하려다 막혔는지)을 한 문장으로 씁니다.
3. 첫 문단에서 바로 답할 질문 하나를 정합니다. 검색어를 친 사람의 말투로 씁니다.
4. 글이 꼭 답해야 할 것 3~5개를 고릅니다. 상위 글들이 공통으로 다루는 것 중 정말 필요한 것만 씁니다.
5. 이 검색어로 찾는 사람에게 필요 없는 것(곁가지)을 0~3개 씁니다.
6. 상위 글이 놓친 것 하나를 씁니다. 우리 글이 더 나을 자리입니다.
7. 검색어를 제목 앞쪽에 둔, 의도에 맞는 제목 하나를 제안합니다. 검색어는 맞춤법대로 띄어 씁니다.
지어내지 마세요. 금액·날짜 같은 사실은 여기서 쓰지 않습니다.
심사 방식(발표, 면접, 멘토링 등)과 가점도 사실입니다. 있다고 전제하지 말고 「어떻게 심사하나요」처럼 묻습니다.

${posts.length ? `[네이버 블로그 상위 글 제목 — ${collectedAt} 수집]\n${posts.map((post) => `${post.rank}. ${post.title}`).join("\n")}` : "[네이버 상위 글 자료 없음 — 직접 검색해 판단]"}

JSON 하나만 답합니다. 다른 말은 쓰지 않습니다.
{"searcher":"","question":"","mustAnswer":["","",""],"skip":[],"gap":"","titleIdea":""}`;
}

/** 글을 쓸 때 붙이는 지시. 카테고리 글 순서보다 먼저 옵니다. */
export function searchIntentWritingPrompt(intent: SearchIntent) {
  return `
[검색 의도 — 이 글은 이 질문에 답하려고 쓴다]
- 찾는 사람: ${intent.searcher || "(정하지 않음)"}
- 첫 문단 두세 문장 안에 답할 질문: ${intent.question}
- 꼭 답할 것 (빠짐없이 다룬다. 아래 글 순서보다 먼저다):
${intent.mustAnswer.map((item) => `  · ${item}`).join("\n")}
${intent.skip.length ? `- 쓰지 않을 것 (찾는 사람에게 필요 없다): ${intent.skip.join(", ")}` : ""}
${intent.gap ? `- 상위 글이 놓친 것 (우리 글이 더 나을 자리): ${intent.gap}` : ""}
- 카테고리 글 순서는 틀이다. 꼭 답할 것이 다 들어가도록 소제목을 맞춘다.
- 노하우·사례·소식지 숫자는 위 질문에 답하는 데 쓸 때만 넣는다.`;
}

/** 주제 후보를 고를 때 붙이는 지시. */
export function searchIntentPlanningPrompt(intent: SearchIntent) {
  return `
[검색 의도 — 후보는 모두 이 질문에 답한다]
- 질문: ${intent.question}
- 꼭 답할 것: ${intent.mustAnswer.join(" / ")}`;
}
