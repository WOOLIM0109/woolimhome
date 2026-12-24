// 테스트와 화면이 함께 씁니다. 서버 전용 코드를 넣지 않습니다.

/** 폼의 「어떻게 알고 오셨나요?」. 상담요청서 폼(woolim-request-form)에도 같은 목록이 있습니다. */
export const HEARD_OPTIONS = [
  "네이버 블로그", "네이버 검색", "구글 검색", "AI 추천(챗GPT 등)",
  "인스타그램·스레드", "지인 소개", "예전에 맡긴 적 있음", "기타",
] as const;

export const ROUTES = {
  request_form: "상담요청서", homepage: "홈페이지 문의", kakao: "카카오톡", phone: "전화", other: "기타",
} as const;
export type InquiryRoute = keyof typeof ROUTES;

export type InquiryInput = {
  route: InquiryRoute;
  heard: string | null;
  source_key: string | null;
  category: string | null;
  referrer_host: string | null;
  landing_path: string | null;
};

export type Inquiry = InquiryInput & {
  id: string;
  received_at: string;
  created_by: string | null;
  /** 표시로 찾은 글 제목. 못 찾으면 null. */
  title: string | null;
};

const REQUEST_FORM_URL = "https://woolim-site.woolimcompany.kr/";
const HOMEPAGE_CONTACT_URL = "https://www.woolimcompany.kr/contact";

/** 글 끝에 붙는 상담 주소. 디자인은 상담요청서, 컨설팅은 홈페이지 문의로 갑니다. */
export function inquiryUrl(channel: "consulting" | "design", sourceKey: string) {
  return `${channel === "design" ? REQUEST_FORM_URL : HOMEPAGE_CONTACT_URL}?from=${encodeURIComponent(sourceKey)}`;
}

function text(value: unknown, limit: number) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, limit) || null : null;
}

export function cleanSourceKey(value: unknown) {
  return typeof value === "string" && /^[a-z0-9-]{1,80}$/.test(value) ? value : null;
}

/** 밖에서 온 값은 여기서 거릅니다. 목록에 없는 답은 버리고, 주소의 물음표 뒤는 남기지 않습니다. */
export function cleanInquiry(value: unknown, route: InquiryRoute): InquiryInput {
  const raw = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const host = text(raw.referrerHost, 120);
  const path = text(raw.landingPath, 200)?.split(/[?#]/)[0] || null;
  return {
    route,
    heard: HEARD_OPTIONS.find((option) => option === raw.heard) || null,
    source_key: cleanSourceKey(raw.from),
    category: text(raw.category, 60),
    referrer_host: host && /^[a-z0-9.-]+$/i.test(host) ? host.toLowerCase() : null,
    landing_path: path?.startsWith("/") ? path : null,
  };
}

/** 구글 폼에는 칸이 없어 문의 내용 끝에 한 줄 붙입니다. 적힌 것이 없으면 붙이지 않습니다. */
export function inquirySourceLine(input: InquiryInput) {
  const parts = [
    input.heard,
    input.source_key && `블로그 글 ${input.source_key}`,
    input.referrer_host && `${input.referrer_host}에서 들어옴`,
  ].filter(Boolean);
  return parts.length ? `\n\n[온 곳] ${parts.join(" / ")}` : "";
}

/** 고객이 고른 답이 먼저이고, 없으면 링크 표시와 들어온 사이트로 짐작합니다. */
export function inquiryOrigin(input: Pick<InquiryInput, "heard" | "source_key" | "referrer_host">) {
  if (input.heard) return input.heard;
  if (input.source_key || /(^|\.)blog\.naver\.com$/.test(input.referrer_host || "")) return "네이버 블로그";
  if (/(^|\.)naver\.com$/.test(input.referrer_host || "")) return "네이버 검색";
  if (/(^|\.)google\./.test(input.referrer_host || "")) return "구글 검색";
  if (/chatgpt|openai|perplexity|gemini|claude/.test(input.referrer_host || "")) return "AI 추천(챗GPT 등)";
  return "모름";
}

export function countInquiries(items: Inquiry[]) {
  const tally = (pick: (item: Inquiry) => string | null) => {
    const counts = new Map<string, number>();
    for (const item of items) {
      const key = pick(item);
      if (key) counts.set(key, (counts.get(key) || 0) + 1);
    }
    return [...counts].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);
  };
  return {
    origins: tally(inquiryOrigin),
    posts: tally((item) => (item.source_key ? item.title || item.source_key : null)),
  };
}
