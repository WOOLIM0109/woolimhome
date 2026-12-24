// 테스트가 이 파일을 그대로 실행합니다.
import type { BlogChannel, PlannerKeyword } from "./types.ts";
import type { ToolRow } from "./keyword-tool.ts";

/** 이보다 적게 찾는 검색어는 새로 권하지 않습니다. */
export const MIN_SEARCHES = 100;
const POOL = 150;
export const MAX_CANDIDATES = 20;

export type KeywordCandidate = {
  channel: BlogChannel; keyword: string; category: string; monthlySearch: number; reason: string;
};

/** 편성표에서 쓰는 분류. 여기 없는 분류로 넣으면 편성 칸에 놓을 수 없습니다. */
export const KEYWORD_CATEGORIES: Record<BlogChannel, string[]> = {
  naver_consulting: ["지원사업·사업계획서", "서류 발급·시스템", "정책자금", "기업인증", "공고 소식"],
  naver_design: ["업체 찾는 키워드", "만드는 법·양식"],
};

const same = (keyword: string) => keyword.replace(/\s/g, "").toUpperCase();

/** 우리가 쓰는 검색어의 이번 검색량. 네이버가 답하지 않은 것은 뺍니다(0으로 적지 않습니다). */
export function matchVolumes(keywords: PlannerKeyword[], rows: ToolRow[]) {
  const volumes = new Map(rows.map((row) => [same(row.keyword), row.monthlySearch]));
  return keywords.flatMap((item) => {
    const volume = volumes.get(same(item.keyword));
    return volume === undefined ? [] : [{ ...item, monthlySearch: volume }];
  });
}

export function candidatePool(rows: ToolRow[], known: string[]) {
  const skip = new Set(known.map(same));
  return rows.filter((row) => row.monthlySearch >= MIN_SEARCHES && row.keyword.length <= 60 && !skip.has(same(row.keyword)))
    .sort((a, b) => b.monthlySearch - a.monthlySearch).slice(0, POOL);
}

export function candidatePrompt(pool: ToolRow[]) {
  return `당신은 울림컴퍼니 블로그의 검색어 담당자입니다.
울림컴퍼니가 하는 일: 정부지원사업·정책자금·기업인증 컨설팅, 사업계획서, PPT·회사소개서·IR·제안서·카탈로그 디자인.
하지 않는 일: 로고·CI/BI·패키지 디자인, 개인 대출, 세무 신고 대행, 부동산, 학원 강의.

아래는 사람들이 네이버에서 찾는 말과 한 달 검색 횟수입니다. 블로그 글로 다루면 고객이 될 사람이 읽을 것만 최대 ${MAX_CANDIDATES}개 고르세요.
- 목록에 있는 말만 그대로 적습니다. 새로 만들지 않습니다.
- 다른 회사 이름, 개인이 찾는 생활 정보, 울림이 하지 않는 일은 고르지 않습니다.
- 분류는 아래에서 하나를 고릅니다.
  컨설팅(naver_consulting): ${KEYWORD_CATEGORIES.naver_consulting.join(" / ")}
  디자인(naver_design): ${KEYWORD_CATEGORIES.naver_design.join(" / ")}
- reason 은 왜 울림의 고객이 될 사람이 찾는 말인지 한 문장으로 씁니다.

[목록]
${pool.map((row) => `${row.keyword} ${row.monthlySearch}`).join("\n")}

JSON 하나만 답합니다.
{"keywords":[{"keyword":"","channel":"","category":"","reason":""}]}`;
}

/** 목록에 없던 말, 없는 분류는 버립니다. 검색량은 AI 답이 아니라 네이버 값을 씁니다. */
export function parseCandidates(raw: string, pool: ToolRow[]): KeywordCandidate[] {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return [];
  let rows: unknown;
  try {
    rows = (JSON.parse(raw.slice(start, end + 1)) as { keywords?: unknown }).keywords;
  } catch {
    return [];
  }
  if (!Array.isArray(rows)) return [];
  const known = new Map(pool.map((row) => [same(row.keyword), row]));
  const result: KeywordCandidate[] = [];
  for (const row of rows as Record<string, unknown>[]) {
    const source = typeof row?.keyword === "string" ? known.get(same(row.keyword)) : undefined;
    const channel = row?.channel === "naver_design" || row?.channel === "naver_consulting" ? row.channel : null;
    if (!source || !channel || typeof row.category !== "string" || !KEYWORD_CATEGORIES[channel].includes(row.category)) continue;
    known.delete(same(source.keyword));
    result.push({
      channel, keyword: source.keyword, category: row.category, monthlySearch: source.monthlySearch,
      reason: typeof row.reason === "string" ? row.reason.trim().slice(0, 200) : "",
    });
  }
  return result.slice(0, MAX_CANDIDATES);
}
