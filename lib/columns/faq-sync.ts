import type { ColumnFaq } from "./types.ts";

const ENTITIES: Record<string, string> = { "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": " ", "&amp;": "&" };

function plainText(html: string) {
  return html
    .replace(/<br\s*\/?>|<\/(?:p|li)>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&(?:lt|gt|quot|#39|nbsp|amp);/g, (entity) => ENTITIES[entity])
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * 본문의 「자주 묻는 질문」을 검색엔진과 AI 가 읽는 질문·답 목록으로 옮깁니다.
 *
 * 이 목록은 글을 만들 때 한 번만 저장되고 화면에서 고쳐도 그대로였습니다.
 * 본문은 새 공고로 고쳤는데 AI 는 옛 답을 읽게 됩니다. 그래서 저장할 때 다시 뽑습니다.
 * 질문·답을 하나도 못 찾으면 null 을 돌려주고, 부르는 쪽은 있던 목록을 둡니다.
 */
export function faqsFromContent(html: string): ColumnFaq[] | null {
  const section = html.match(/<section[^>]*class="[^"]*\bcolumn-faq\b[^"]*"[^>]*>([\s\S]*?)<\/section>/i)?.[1];
  if (!section) return null;
  const faqs = [...section.matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>([\s\S]*?)(?=<h3[\s>]|$)/gi)]
    .map(([, question, answer]) => ({ question: plainText(question), answer: plainText(answer) }))
    .filter((faq) => faq.question && faq.answer);
  return faqs.length ? faqs : null;
}
