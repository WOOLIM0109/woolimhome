// 테스트가 이 파일을 그대로 실행합니다. @/ 별칭 대신 상대 경로를 씁니다.
import { normalizeKeyword, type SearchIntent } from "../content-ops/search-intent.ts";
import type { PlanTopic } from "./types.ts";

/**
 * 편성표에 맞춘 인터뷰 질문지 (2026-12-25).
 *
 * 예전 질문지는 분야마다 정해진 질문이라 곧 나갈 글과 이어지지 않았습니다.
 * 여기서는 곧 쓸 글의 「찾는 사람이 궁금한 것」을 대표에게 묻고, 답이 그 글로 가게 합니다.
 *
 * 답이 어느 글 것인지는 노하우 카드 제목 앞의 [검색어]로 이어집니다. 사람이 보고 고칠 수 있습니다.
 */

/** 한 번에 묻는 글 수. 글 하나에 3~4분이면 30~40분입니다. */
export const INTERVIEW_TOPIC_COUNT = 10;

export type InterviewTopic = {
  topicId: string;
  date: string;
  keyword: string;
  title: string;
  category: string;
  intent: SearchIntent | null;
};

export type PlanInterviewQuestion = {
  question: string;
  followUps: string[];
  topicId: string;
  date: string;
  keyword: string;
  title: string;
};

/** 내일부터 나갈 글 중 아직 묻지 않은 것을 날짜순으로 고릅니다. 같은 검색어는 한 번만 묻습니다. */
export function pickInterviewTopics(input: {
  topics: PlanTopic[];
  intents: Record<string, SearchIntent>;
  askedKeywords: string[];
  today: string;
  limit?: number;
}): InterviewTopic[] {
  const done = new Set(input.askedKeywords.map(normalizeKeyword));
  const picked: InterviewTopic[] = [];
  for (const topic of [...input.topics].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))) {
    if (!topic.keyword || topic.date <= input.today) continue;
    const key = normalizeKeyword(topic.keyword);
    if (!key || done.has(key)) continue;
    done.add(key);
    picked.push({
      topicId: topic.id, date: topic.date, keyword: topic.keyword,
      title: topic.title, category: topic.category, intent: input.intents[key] || null,
    });
    if (picked.length >= (input.limit ?? INTERVIEW_TOPIC_COUNT)) break;
  }
  return picked;
}

export function interviewQuestionPrompt(topics: InterviewTopic[]) {
  return `당신은 울림컴퍼니 대표를 인터뷰하는 기자입니다. 울림컴퍼니는 정부지원사업·정책자금 컨설팅과 PPT·회사소개서 디자인을 하는 회사입니다.

곧 나갈 블로그 글이 아래에 있습니다. 글마다 대표에게 물을 질문 하나와 이어서 물을 질문 두 개를 만듭니다.

지킬 것:
- 대표의 경험과 판단만이 답이 되는 것을 묻는다. 어떤 고객이 왔고, 무엇에서 막혔고, 어떻게 풀었는지.
- 공고문이나 기관 홈페이지에 나오는 것(금액, 신청 자격, 제출 서류 목록, 발급 순서)은 묻지 않는다.
- 첫 질문은 「찾는 사람의 질문」을 대표에게 그대로 여쭙는 것이다. 그 고객이 앞에 앉아 물으면 대표가 뭐라고 답할지 묻는다. 돌려 묻거나 이어서 물을 질문으로 미루지 않는다.
- 「찾는 사람의 질문」에 궁금한 것이 둘이면, 첫 질문에서 빠진 것을 이어서 물을 질문에 넣는다.
- 글 목록에 없는 숫자나 목록을 있는 것처럼 묻지 않는다("핵심 질문 5가지 중" 같은 말).
- 답을 들으면 「찾는 사람의 질문」에 답하는 글을 쓸 수 있어야 한다.
- 말로 바로 답할 수 있게 쉬운 말로 짧게 묻는다. 한 문장에 하나만 묻는다.
- 특정 고객사나 있었던 일을 아는 척하지 않는다.
- 이어서 물을 질문 중 하나는 겪은 일을 묻는다. "그런 고객이 있었다면 어떻게 하셨나요?"처럼 없으면 없다고 답할 수 있게 묻는다.
- 결과를 미리 정해 놓고 묻지 않는다. "마감 직전에 해결해 합격한 사례가 있나요?"처럼 극적인 상황이나 합격·성공을 질문에 넣지 않는다.

[글 목록]
${topics.map((topic, index) => `${index + 1}. 제목: ${topic.title}
   검색어: ${topic.keyword} / 분야: ${topic.category}${topic.intent ? `
   찾는 사람: ${topic.intent.searcher}
   찾는 사람의 질문: ${topic.intent.question}
   꼭 답할 것: ${topic.intent.mustAnswer.join(" / ")}${topic.intent.gap ? `
   다른 글이 놓친 것: ${topic.intent.gap}` : ""}` : ""}`).join("\n")}

JSON 하나만 답합니다.
{"questions":[{"number":1,"question":"","followUps":["",""]}]}`;
}

function text(value: unknown, limit = 200) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, limit) : "";
}

/** AI가 빠뜨린 글은 정해 둔 질문으로 채웁니다. 질문지에서 글이 조용히 빠지지 않게 합니다. */
export function parseInterviewQuestions(raw: string, topics: InterviewTopic[]): PlanInterviewQuestion[] {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  let rows: unknown[] = [];
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(raw.slice(start, end + 1)) as { questions?: unknown };
      if (Array.isArray(parsed.questions)) rows = parsed.questions;
    } catch { /* 아래에서 정해 둔 질문으로 채웁니다. */ }
  }
  const byNumber = new Map<number, Record<string, unknown>>();
  for (const row of rows) {
    if (row && typeof row === "object") byNumber.set(Number((row as { number?: unknown }).number), row as Record<string, unknown>);
  }
  return topics.map((topic, index) => {
    const row = byNumber.get(index + 1);
    const question = text(row?.question);
    const followUps = Array.isArray(row?.followUps) ? row.followUps.map((item) => text(item)).filter(Boolean).slice(0, 3) : [];
    return {
      question: question || `${topic.keyword} 일로 찾아온 고객이 가장 많이 막혀 있던 곳은 어디였나요?`,
      followUps: question ? followUps : ["그때 무엇부터 바꾸셨나요?", "기억나는 고객 이야기가 있나요?"],
      topicId: topic.topicId, date: topic.date, keyword: topic.keyword, title: topic.title,
    };
  });
}

const TAG = /^\[([^\]]{1,60})\]\s*/;

/** 카드 제목 앞에 붙는 검색어. 없으면 null. */
export function answeredKeyword(topic: string) {
  const match = TAG.exec(topic);
  return match ? normalizeKeyword(match[1]) : null;
}

export function withAnsweredKeyword(topic: string, keyword: string) {
  return `[${normalizeKeyword(keyword)}] ${topic.replace(TAG, "")}`;
}

export function withoutAnsweredKeyword(topic: string) {
  return topic.replace(TAG, "");
}

/** 이 글의 질문에 답한 카드를 앞에 두고, 남는 자리를 돌려쓰기로 고른 카드로 채웁니다. */
export function answersFirst<T extends { id: string }>(answers: T[], rotated: T[], limit: number) {
  const ids = new Set(answers.map((item) => item.id));
  return [...answers, ...rotated.filter((item) => !ids.has(item.id))].slice(0, limit);
}

export function interviewAnswerPrompt(ids: string[]) {
  return ids.length ? `
- 원천자료 ${ids.join(", ")} 은(는) 대표가 바로 이 글의 질문에 답한 것이다. 다른 원천자료보다 먼저 쓴다.
  찾는 사람의 질문에 답하는 자리에 대표의 판단과 경험으로 넣는다. 답에 없는 숫자나 결과를 붙이지 않는다.` : "";
}
