import { loadWritingMode } from "./writing-mode";
import { loadCaseMaterial } from "@/lib/planner/case-notes";
import { loadSearchIntent } from "@/lib/planner/search-intents";
import { itemNoteRef } from "./case-note";
import { portfolioKeywordFor, portfolioWritingFrom, type PortfolioWriting } from "./portfolio-writing-rules";

export {
  PORTFOLIO_KEYWORDS,
  portfolioContactSection,
  portfolioKeywordFor,
  portfolioWritingFrom,
  portfolioWritingPrompt,
  type PortfolioWriting,
} from "./portfolio-writing-rules";

/**
 * 이 포트폴리오 글을 새 기준으로 쓸지 정합니다.
 *
 * 대표가 「새 기준으로 바꾸기」를 누르기 전에는 null 입니다. 예전 방식 그대로 씁니다.
 * 스위치나 의도를 못 읽어도 글쓰기는 멈추지 않습니다. 의도 없이 검색어만으로 쓰거나
 * 예전 방식으로 씁니다.
 */
export async function portfolioWritingFor(
  documentType: string | null | undefined,
  publicTitles: string[] = [],
  workItemId: string | null = null,
): Promise<PortfolioWriting | null> {
  const { mode } = await loadWritingMode().catch(() => ({ mode: "old" as const }));
  if (mode !== "new") return null;
  const keyword = portfolioKeywordFor(documentType, publicTitles);
  const intent = await loadSearchIntent(keyword).catch(() => null);
  const material = workItemId ? await loadCaseMaterial(itemNoteRef(workItemId)) : null;
  return portfolioWritingFrom(keyword, intent, material);
}
