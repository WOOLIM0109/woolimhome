import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { detectBot } from "@/lib/bot-detection";
import { attributeBotPath, resolveImagePath } from "@/lib/bot-path-attribution";

/**
 * script-src 의 'unsafe-inline' 은 일부러 남겨 둔 것입니다.
 *
 * 이것 때문에 페이지에 끼어든 스크립트도 실행될 수 있어, 이 정책이 정작
 * 막아야 할 것을 막지 못합니다. 그래서 요청마다 표를 발급하는 nonce 방식으로
 * 바꿔 보았는데, 그 표는 요청이 있어야 만들어집니다. 미리 만들어 두는
 * 페이지에는 붙일 자리가 없어서, 공개 페이지 서른네 곳이 다섯 곳으로 줄고
 * 나머지는 전부 매 요청 서버에서 그려야 했습니다. 속도와 비용을 그만큼
 * 내주는 셈이라 되돌렸습니다.
 *
 * 지금 본문에 들어오는 HTML 은 서버에서 sanitize-html 로 한 번 걸러집니다.
 * 이 정책을 조이는 것은 그 위에 한 겹 더 두는 일이라, 공개 페이지를 전부
 * 동적으로 바꿀 만큼 급하지는 않다고 보았습니다.
 *
 * 나중에 공개 페이지가 어차피 동적으로 바뀐다면 그때 다시 볼 일입니다.
 */
const scriptSource = process.env.NODE_ENV === "development"
  ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
  : "script-src 'self' 'unsafe-inline'";

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  scriptSource,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
  "frame-src 'self' https://www.google.com",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "upgrade-insecure-requests",
].join("; ");

function securedResponse() {
  const response = NextResponse.next();
  response.headers.set("Content-Security-Policy", CONTENT_SECURITY_POLICY);
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  return response;
}

function maskedIp(request: NextRequest) {
  const raw = request.headers.get("cf-connecting-ip")
    || request.headers.get("x-real-ip")
    || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || "";
  if (!raw) return null;
  if (raw.includes(".")) {
    const parts = raw.split(".");
    return parts.length === 4 ? `${parts[0]}.${parts[1]}.${parts[2]}.0` : null;
  }
  if (raw.includes(":")) return `${raw.split(":").slice(0, 4).join(":")}::`;
  return null;
}

export function middleware(request: NextRequest, event: NextFetchEvent) {
  const response = securedResponse();
  const pathname = request.nextUrl.pathname;
  if (pathname.startsWith("/admin") || pathname.startsWith("/api") || pathname.startsWith("/auth")) {
    return response;
  }

  const bot = detectBot(request.headers.get("user-agent"));
  if (!bot) return response;

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) return response;

  /**
   * 이미지는 2026-12-07 부터 기록합니다. 그때까지는 matcher 가 이미지 요청을
   * 통째로 빼고 있어서, 「이미지봇 0건」이 **안 왔다는 뜻이 아니라 안 적었다는
   * 뜻**이었습니다.
   */
  const recordedPath = resolveImagePath(pathname, request.nextUrl.searchParams.get("url"));
  const { pageKind, entitySlug } = attributeBotPath(recordedPath);
  const country = request.headers.get("x-vercel-ip-country")
    || request.headers.get("cf-ipcountry")
    || null;
  const userAgent = request.headers.get("user-agent") || "";

  event.waitUntil(
    fetch(`${supabaseUrl}/rest/v1/bot_traffic_logs`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        Prefer: "return=minimal",
      },
      body: JSON.stringify({
        bot_name: bot.name,
        bot_category: bot.category,
        bot_operator: bot.operator || null,
        page_kind: pageKind,
        entity_slug: entitySlug,
        user_agent: userAgent,
        requested_path: recordedPath,
        ip_address: maskedIp(request),
        country,
      }),
    }).catch((error) => {
      console.error("[Bot traffic] logging failed", error);
    }),
  );

  return response;
}

export const config = {
  matcher: [
    // 페이지. css·js·글꼴과 빌드 산출물(_next/static)은 내용이 아니라 뺍니다.
    "/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|woff2?)$).*)",
    /**
     * 이미지. 봇이 그림을 가져간 것도 보려고 2026-12-07 에 더했습니다.
     *
     * 이 둘만 더합니다 — `/images/*`(우리가 올리는 그림)과 next/image 최적화
     * 경로. `_next/static` 은 그대로 뺍니다. 거기 있는 것은 빌드가 만든
     * 해시 파일이라 「어느 그림을 봤나」와 상관이 없습니다.
     *
     * 비용 — 이제 **사람이 그림을 받을 때도** 이 함수가 한 번 돕니다(엣지 호출).
     * 봇이 아니면 곧바로 빠져나오고, 이 사이트는 30일 봇 방문이 3,858건
     * 수준이라 늘어나는 양이 문제가 되지 않는다고 보았습니다.
     */
    "/images/:path*",
    "/_next/image",
  ],
};
