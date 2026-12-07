/**
 * 봇이 다녀간 경로를 "어떤 종류의 페이지인가"로 묶습니다.
 *
 * 주의 — 여기 적는 첫 칸(`/` 다음 첫 조각)은 **지금 서비스되는 주소**여야 합니다.
 * `next.config.ts`의 `redirects()`가 `/projects/*` → `/portfolio/*`,
 * `/cases/*` → `/success/*` 로 308 영구 이동을 걸어 두었으므로, 봇이 실제로
 * 받아 가는 주소는 `portfolio`·`success` 쪽입니다. 예전에는 이 함수가
 * `projects`·`cases` 만 알고 있어서 `/portfolio/*`·`/success/*` 방문이 전부
 * `other` 로 떨어졌습니다(2026-11-24 실측: 30일 4,371건 중 1,461건, 33%).
 *
 * 옛 주소도 그대로 남겨 둡니다. 이동당하기 전에 기록된 방문과, 외부에 아직
 * 남아 있는 옛 링크를 타고 오는 봇이 같은 종류로 묶여야 하기 때문입니다.
 */
export type BotPageKind =
  | "home"
  | "company"
  | "service"
  | "portfolio"
  | "success"
  | "column"
  | "news"
  | "contact"
  /**
   * 봇이 **이미지 파일을 가져간 기록**. 글을 읽은 것이 아니므로 페이지 종류와
   * 같은 칸에 두면 안 됩니다. 관리자 API 가 이 종류를 집계에서 떼어 내,
   * AI·인용·페이지 건수가 이미지 인출로 부풀지 않게 합니다.
   */
  | "asset"
  | "other";

export interface BotPathAttribution {
  pageKind: BotPageKind;
  entitySlug: string | null;
}

/** 첫 조각 → 페이지 종류. 옛 주소(`projects`·`cases`)는 이동 목적지와 같은 종류로 묶습니다. */
const HEAD_TO_KIND: Record<string, BotPageKind> = {
  about: "company",
  services: "service",
  portfolio: "portfolio",
  projects: "portfolio",
  success: "success",
  cases: "success",
  columns: "column",
  news: "news",
  contact: "contact",
};

/** 뒤에 개별 대상(슬러그)이 붙는 종류. 나머지는 슬러그를 읽지 않습니다. */
const KINDS_WITH_SLUG = new Set<BotPageKind>([
  "service",
  "portfolio",
  "success",
  "column",
  "news",
]);

/**
 * 이미지로 보는 것 — **확장자로만** 판정합니다.
 *
 * 폴더 이름으로 판정하면 안 됩니다. `public/portfolio/` 와 `/portfolio` 페이지가
 * 같은 주소 앞자리를 쓰고 있어서(`public/portfolio/mockup-templates` 등),
 * 「`/portfolio` 로 시작하면 이미지」로 두면 **포트폴리오 페이지 방문이 이미지로
 * 떨어집니다.** 확장자는 그 둘을 틀리지 않게 가릅니다.
 */
const IMAGE_PATH_RE = /\.(?:avif|gif|ico|jpe?g|png|svg|webp)$/i;

/** next/image 최적화 경로. `?url=` 을 못 읽었을 때도 이미지로는 묶여야 합니다. */
const IMAGE_OPTIMIZER_PATH = "/_next/image";

/**
 * next/image 로 띄운 이미지를 **원래 파일 경로**로 되돌립니다.
 *
 * 봇은 `/_next/image?url=%2Fimages%2Fprojects%2Fx%2Fthumbnail.webp&w=640&q=75`
 * 를 가져갑니다. 경로만 적으면 **모든 이미지가 `/_next/image` 한 줄로 뭉쳐**
 * 어느 그림을 가져갔는지 알 수 없습니다. `w`·`q` 는 버립니다 — 같은 그림을
 * 크기만 달리 가져간 것이 서로 다른 줄로 흩어지면 세는 뜻이 없습니다.
 *
 * `urlParam` 은 요청에 실려 온 값이라 믿지 않습니다. 우리 사이트 안의
 * 절대경로일 때만 쓰고, 아니면 `/_next/image` 를 그대로 둡니다. 특히
 * `//other.example/x.png`(다른 사이트)와 역빗금은 받지 않습니다.
 */
export function resolveImagePath(pathname: string, urlParam: string | null) {
  if (pathname !== IMAGE_OPTIMIZER_PATH) return pathname;
  if (!urlParam || !urlParam.startsWith("/") || urlParam.startsWith("//")) return pathname;
  if (urlParam.includes("\\")) return pathname;
  try {
    // 밖에서 온 값에 ?·# 가 붙어 와도 경로만 남긴다.
    return new URL(urlParam, "https://placeholder.invalid").pathname;
  } catch {
    return pathname;
  }
}

export function isAssetPath(pathname: string) {
  if (!pathname) return false;
  return pathname === IMAGE_OPTIMIZER_PATH || IMAGE_PATH_RE.test(pathname);
}

function segment(parts: string[], index: number) {
  const raw = parts[index];
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function attributeBotPath(pathname: string): BotPathAttribution {
  if (!pathname || pathname === "/") return { pageKind: "home", entitySlug: null };
  /**
   * 이미지를 가장 먼저 가릅니다. 뒤의 첫-조각 판정에 맡기면
   * `/images/...` 가 `other` 로, `/portfolio/x.png` 가 `portfolio` 페이지로
   * 떨어져 **글을 읽은 건수와 섞입니다.**
   *
   * 슬러그는 **파일이 담긴 폴더 이름**을 씁니다. 포트폴리오 이미지가
   * `/images/projects/<작업id>/thumbnail.webp` 라서, 이렇게 두면 어느 작업의
   * 이미지를 가져갔는지가 그대로 보입니다.
   */
  if (isAssetPath(pathname)) {
    const parts = pathname.replace(/^\/+|\/+$/g, "").split("/");
    // 되돌리지 못한 `/_next/image` 는 어느 그림인지 알 수 없다. 폴더 이름("_next")을
    // 슬러그로 적으면 집계에 없는 작업 이름이 생기므로 null 로 둔다.
    const folder =
      pathname === IMAGE_OPTIMIZER_PATH || parts.length < 2
        ? null
        : segment(parts, parts.length - 2);
    return { pageKind: "asset", entitySlug: folder };
  }
  const parts = pathname.replace(/^\/+|\/+$/g, "").split("/");
  const head = parts[0];
  if (!head) return { pageKind: "home", entitySlug: null };

  const kind = HEAD_TO_KIND[head];
  if (!kind) return { pageKind: "other", entitySlug: segment(parts, 1) };
  return {
    pageKind: kind,
    entitySlug: KINDS_WITH_SLUG.has(kind) ? segment(parts, 1) : null,
  };
}
