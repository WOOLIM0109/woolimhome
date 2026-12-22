import { friendlyStyleIssues } from "./editorial-style.ts";

type PublicationDraft = {
  bodyHtml?: unknown;
  faq?: unknown;
  sourceUrls?: unknown;
  /** 2 면 2026-12-22 확정한 새 글쓰기 기준으로 쓴 글입니다. */
  writingVersion?: unknown;
};

export function editorialPublicationIssues(
  format: string,
  generated: PublicationDraft | null | undefined,
) {
  if (!generated || typeof generated.bodyHtml !== "string" || !generated.bodyHtml.trim()) {
    return ["검수할 본문이 없습니다."];
  }
  const faq = Array.isArray(generated.faq)
    ? generated.faq.filter((item): item is { question?: string; answer?: string } => (
      Boolean(item) && typeof item === "object"
    ))
    : [];
  // 포트폴리오 본문도 같은 규칙을 적용합니다.
  /*
   * 새 기준 글은 FAQ 개수·볼드·질문·느낌표·숫자 목록의 최소 기준이 없습니다.
   * 분량과 형식을 채우려고 같은 말을 되풀이하던 것을 없애려는 것입니다.
   * 상투어, 100자 넘는 문장, FAQ 답변 길이는 그대로 봅니다.
   */
  if (generated.writingVersion === 2) {
    const relaxed = friendlyStyleIssues(generated.bodyHtml, faq, { minimumEmphasis: false });
    if (faq.length > 4) relaxed.push("FAQ는 4개 이하로 구성하세요.");
    return [...new Set(relaxed)];
  }
  const issues = friendlyStyleIssues(generated.bodyHtml, faq, { requireLiveliness: true });
  if (faq.length < 3 || faq.length > 4) {
    issues.push("FAQ는 3~4개로 구성하세요.");
  }
  /*
   * 출처 개수로 발행을 막지 않습니다.
   *
   * 예전에는 2개 미만이면 보류였습니다. 그 한 줄 때문에 멀쩡히 써 둔 글이
   * 계속 걸렸습니다. 출처가 몇 개인지는 화면에 그대로 보여 주고, 그 글을
   * 낼지 말지는 사람이 봅니다. 기계가 개수만 세어 막을 일이 아닙니다.
   *
   * 사실 자체의 근거는 조사 단계에서 이미 봅니다(lib/research/official.ts).
   * 출처를 못 댄 내용은 거기서 본문에 들어오지 못합니다.
   */
  return [...new Set(issues)];
}
