/**
 * 인트라넷 실적 원본 표에서 공개 건만 읽어 옵니다.
 *
 * 결과는 인트라넷에서 한 번만 입력하고, 홈페이지는 읽기만 합니다. 회사 이름은
 * 인트라넷이 이미 「W사」로 바꿔서 보내므로 여기서 가릴 것이 없습니다.
 *
 * 창구가 멈춰도 홈페이지는 그대로 서야 합니다. 그래서 이 파일은 던지지 않고
 * `available: false` 로 돌려주며, 쪽은 지금까지 쓰던 글을 그대로 보여 줍니다.
 */

const DEFAULT_BASE = "https://hub.woolimcompany.kr";
const TIMEOUT_MS = 5000;

export type ProgramResultItem = {
  year: number;
  category: string;
  programName: string;
  result: string;
  amountText?: string;
  industry?: string;
  region?: string;
};

export type ProgramResultCompany = {
  label: string;
  total: number;
  moreCount: number;
  items: ProgramResultItem[];
  industry?: string;
  region?: string;
};

export type ProgramResultsPayload = {
  companies: ProgramResultCompany[];
  others: ProgramResultItem[];
  counts: { public: number; companies: number; anonymous: number; withoutInitial: number };
  funding: { rows: number; totalManwon: number; text: string };
  rowsPerCompany?: number;
  updatedAt: string | null;
};

export type ProgramResultsResult = {
  payload: ProgramResultsPayload | null;
  available: boolean;
};

function endpoint(): string {
  const base = process.env.WORKS_PUBLIC_API_BASE || DEFAULT_BASE;
  return `${base.replace(/\/+$/, "")}/api/public/program-results`;
}

/** 창구가 죽어 있어도 홈페이지는 선다. 그래서 절대 던지지 않습니다. */
export async function getProgramResults(): Promise<ProgramResultsResult> {
  try {
    const response = await fetch(endpoint(), {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      next: { revalidate: 1800 },
    });
    if (!response.ok) {
      console.error("실적 원본 표를 읽지 못했습니다", response.status);
      return { payload: null, available: false };
    }
    const payload = (await response.json()) as ProgramResultsPayload;
    if (!payload || !Array.isArray(payload.companies)) {
      return { payload: null, available: false };
    }
    return { payload, available: true };
  } catch (error) {
    console.error("실적 원본 표를 읽지 못했습니다", error);
    return { payload: null, available: false };
  }
}

/**
 * 쪽마다 보여 줄 종류만 골라 다시 묶습니다.
 *
 * 창구는 회사의 공개 건을 전부 보냅니다. 지원사업 쪽과 입찰·입점 쪽이 같은
 * 회사를 나눠 가지므로, 「추가 N건」 숫자는 고르고 난 뒤에 세어야 맞습니다.
 */
export function selectByCategory(
  payload: ProgramResultsPayload | null,
  categories: readonly string[],
  rowsPerCompany = 3,
): {
  companies: ProgramResultCompany[];
  others: ProgramResultItem[];
  total: number;
  years: { from: number; to: number } | null;
} {
  if (!payload) return { companies: [], others: [], total: 0, years: null };
  const wanted = new Set(categories);

  const companies = payload.companies
    .map((company) => {
      const items = company.items.filter((item) => wanted.has(item.category));
      if (!items.length) return null;
      return {
        ...company,
        total: items.length,
        moreCount: Math.max(0, items.length - rowsPerCompany),
        items,
      };
    })
    .filter((company): company is ProgramResultCompany => company !== null)
    .sort((a, b) => b.total - a.total || a.label.localeCompare(b.label));

  const others = payload.others.filter((item) => wanted.has(item.category));
  const total = companies.reduce((sum, company) => sum + company.total, 0) + others.length;

  // 몇 해에 걸친 실적인지 적어 두면 숫자가 어디서 왔는지 읽힙니다.
  const years = [...companies.flatMap((company) => company.items), ...others]
    .map((item) => Number(item.year))
    .filter((year) => Number.isFinite(year));
  const span = years.length ? { from: Math.min(...years), to: Math.max(...years) } : null;

  return { companies, others, total, years: span };
}

/** 「2023~2026년 · 28개 기업 · 39건」 */
export function ledgerCaption(
  years: { from: number; to: number } | null,
  companyCount: number,
  total: number,
): string {
  const period = years ? (years.from === years.to ? `${years.to}년` : `${years.from}~${years.to}년`) : "";
  return [period, companyCount ? `${companyCount}개 기업` : "", `${total}건`].filter(Boolean).join(" · ");
}

/** 「21억+」처럼 큰 숫자 한 덩어리. 정확한 금액은 목록 아래에 적습니다. */
export function fundingHeadline(totalManwon: number): string {
  const eok = Math.floor(totalManwon / 10000);
  if (eok >= 1) return `${eok}억+`;
  const cheon = Math.floor(totalManwon / 1000) * 1000;
  return cheon > 0 ? `${cheon.toLocaleString("ko-KR")}만+` : "0원";
}
