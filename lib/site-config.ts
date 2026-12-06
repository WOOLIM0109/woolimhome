import { site } from "@/data/site";

/**
 * 운영 도메인은 www 쪽입니다. apex(`woolimcompany.kr`)로 들어온 요청은
 * 서버에서 www로 308 이동시키므로, canonical·sitemap·robots·llms.txt가
 * apex를 가리키면 전부 "이동당하는 주소"를 내보내게 됩니다. 그래서 기준값을
 * www로 둡니다. 환경변수 NEXT_PUBLIC_SITE_URL이 비거나 잘못된 값일 때
 * 떨어지는 자리라, 여기까지 www여야 어느 경로로도 apex가 새어나가지 않습니다.
 */
const OFFICIAL_SITE_URL = "https://www.woolimcompany.kr";

/**
 * 네이버 서치어드바이저 소유 확인값. 2026-12-07 확인 기준으로 울림은 **미등록**입니다.
 *
 * 확인 방법과 근거 — 네이버는 소유 확인에 ① `<meta name="naver-site-verification">`
 * ② 루트에 올린 `naver{토큰}.html` 파일 둘 중 하나를 **계속 유지**해야 합니다.
 * 운영 HTML 에 해당 메타가 없고(`curl` 로 확인), `public/` 에도 그런 파일이 없으므로
 * 등록 상태일 수 없습니다. (크롤러 `Yeti` 는 30일 157건 찾아옵니다 — 네이버가 사이트를
 * 아는 것과 서치어드바이저에 등록된 것은 별개입니다.)
 *
 * 토큰은 서치어드바이저에서 사이트를 추가할 때 그 자리에서 발급됩니다. 미리 알 수 없어
 * 코드에 적어 둘 수 없으므로, 받은 값을 Vercel 환경변수에 넣으면 바로 실리도록
 * 자리만 만들어 둡니다. 값이 비면 메타를 아예 내보내지 않습니다 — 빈 값으로 내보내면
 * 네이버가 "확인 실패"로 읽습니다.
 *
 * 구글은 이미 등록돼 있고 값이 `app/layout.tsx` 에 직접 박혀 있습니다. 같은 자리에
 * 두면 헷갈리므로, 새로 넣는 쪽은 환경변수로 받습니다.
 */
const NAVER_VERIFICATION_RAW = process.env.NEXT_PUBLIC_NAVER_SITE_VERIFICATION;

/**
 * 토큰 모양만 거릅니다 — 네이버 토큰은 영문 소문자·숫자 40자 안팎입니다.
 * 공백이나 따옴표가 섞인 채 환경변수에 들어가는 실수가 흔해서, 그대로 실어
 * 조용히 실패하는 것보다 안 싣는 쪽이 낫습니다.
 */
export const NAVER_SITE_VERIFICATION: string | null = (() => {
  const value = NAVER_VERIFICATION_RAW?.trim();
  if (!value) return null;
  return /^[a-f0-9]{20,80}$/i.test(value) ? value : null;
})();

export const SITE_URL = normalizeSiteUrl(site.url);
export const SITE_URL_OBJECT = new URL(`${SITE_URL}/`);
export const DEFAULT_OG_IMAGE = toAbsoluteUrl("/images/woolim-logo-cropped.png");

function normalizeSiteUrl(input?: string | null): string {
  const fallback = OFFICIAL_SITE_URL;
  const candidate = input?.trim();
  if (!candidate) return fallback;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return fallback;
    }
    if (parsed.hostname.endsWith(".vercel.app")) {
      return fallback;
    }
    parsed.pathname = "/";
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString().replace(/\/$/, "");
  } catch {
    return fallback;
  }
}

export function toAbsoluteUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return new URL(normalized, SITE_URL_OBJECT).toString();
}

export function buildCanonical(path: string): string {
  return toAbsoluteUrl(path);
}

export function trimMetaDescription(value: string, maxChars = 160): string {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxChars) return normalized;
  const rough = normalized.slice(0, maxChars);
  const lastSpace = rough.lastIndexOf(" ");
  return rough.slice(0, lastSpace > 90 ? lastSpace : maxChars).trim();
}

export const robotsIndex = {
  index: true,
  follow: true,
  googleBot: {
    index: true,
    follow: true,
    "max-video-preview": -1,
    "max-image-preview": "large",
    "max-snippet": -1,
  },
} as const;
