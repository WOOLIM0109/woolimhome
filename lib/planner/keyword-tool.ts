import { createHmac } from "node:crypto";

/**
 * 네이버 검색광고 키워드도구.
 *
 * 검색량은 공식 API로만 읽습니다. 화면을 긁지 않습니다.
 * 열쇠 세 개(NAVER_SEARCHAD_API_KEY, _SECRET, _CUSTOMER_ID)가 없으면 조회하지 않고 이유를 알려 줍니다.
 */
const HOST = "https://api.searchad.naver.com";
const PATH = "/keywordstool";
/** 한 번에 물을 수 있는 검색어 수. */
export const HINTS_PER_CALL = 5;

export type ToolRow = { keyword: string; monthlySearch: number };

export function keywordToolReady(environment: Record<string, string | undefined> = process.env) {
  return Boolean(environment.NAVER_SEARCHAD_API_KEY && environment.NAVER_SEARCHAD_SECRET && environment.NAVER_SEARCHAD_CUSTOMER_ID);
}

export function signRequest(timestamp: string, secret: string) {
  return createHmac("sha256", secret).update(`${timestamp}.GET.${PATH}`).digest("base64");
}

/** 네이버는 10회 미만을 "< 10" 으로 줍니다. 몇 회인지 모르므로 0으로 둡니다. */
function count(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(number) : 0;
}

export function parseToolRows(value: unknown): ToolRow[] {
  const list = (value as { keywordList?: unknown } | null)?.keywordList;
  if (!Array.isArray(list)) return [];
  return list.flatMap((row) => {
    const item = row as Record<string, unknown>;
    return typeof item?.relKeyword === "string"
      ? [{ keyword: item.relKeyword, monthlySearch: count(item.monthlyPcQcCnt) + count(item.monthlyMobileQcCnt) }]
      : [];
  });
}

/** 검색어를 다섯 개씩 물어, 물은 것과 같이 찾는 것을 한꺼번에 받습니다. */
export async function fetchKeywordTool(keywords: string[]): Promise<ToolRow[]> {
  const { NAVER_SEARCHAD_API_KEY: key, NAVER_SEARCHAD_SECRET: secret, NAVER_SEARCHAD_CUSTOMER_ID: customer } = process.env;
  if (!key || !secret || !customer) throw new Error("네이버 검색광고 열쇠가 아직 없습니다.");
  const found = new Map<string, ToolRow>();
  // 같이 찾는 말도 함께 오므로, 이미 답을 받은 검색어는 다시 묻지 않습니다.
  const left = [...new Set(keywords.map((keyword) => keyword.replace(/\s/g, "").toUpperCase()))];
  for (let first = true; left.length; first = false) {
    // 짧은 시간에 몰아 물으면 네이버가 막습니다. 천천히 묻습니다.
    if (!first) await new Promise((resolve) => setTimeout(resolve, 700));
    const hints = left.splice(0, HINTS_PER_CALL).join(",");
    const timestamp = String(Date.now());
    const response = await fetch(`${HOST}${PATH}?hintKeywords=${encodeURIComponent(hints)}&showDetail=1`, {
      headers: { "X-Timestamp": timestamp, "X-API-KEY": key, "X-Customer": customer, "X-Signature": signRequest(timestamp, secret) },
      cache: "no-store", signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`네이버 키워드도구가 답하지 않았습니다 (${response.status}).`);
    for (const row of parseToolRows(await response.json())) found.set(row.keyword.toUpperCase(), row);
    for (let index = left.length - 1; index >= 0; index -= 1) if (found.has(left[index])) left.splice(index, 1);
  }
  return [...found.values()];
}
