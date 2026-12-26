import { sanitizeInlineHtml } from "../security/html.ts";

type Faq = { question: string; answer: string } & Record<string, unknown>;

/**
 * 직접 수정에서 넘어온 FAQ 를 지금 FAQ 에 옮겨 담습니다.
 *
 * 2026-12-26 까지는 제목과 본문만 고칠 수 있어, 승인한 글의 FAQ 가 틀려도
 * 관리자에서 바로잡을 길이 없었습니다.
 *
 * 문항을 더하거나 빼지는 않습니다. 개수가 다르거나 빈 칸이 있으면 null 입니다.
 */
export function applyManualFaq(current: unknown, input: unknown): Faq[] | null {
  if (!Array.isArray(current) || !Array.isArray(input) || current.length !== input.length) return null;
  const next = input.map((item, index) => {
    const question = typeof item?.question === "string" ? sanitizeInlineHtml(item.question).trim() : "";
    const answer = typeof item?.answer === "string" ? sanitizeInlineHtml(item.answer).trim() : "";
    return question && answer ? { ...(current[index] as Faq), question, answer } : null;
  });
  return next.every((item) => item !== null) ? next as Faq[] : null;
}
