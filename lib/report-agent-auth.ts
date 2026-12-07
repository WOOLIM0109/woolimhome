import { createHash, timingSafeEqual } from "node:crypto";

/** 주간 보고서 전용 자격. 관리자 세션과 별개이며, 읽기 경로에만 쓴다. */
export function authorizeReportAgent(request: Request, configured = process.env.GEO_REPORT_TOKEN) {
  const value = request.headers.get("authorization");
  if (!configured || configured.length < 32) return false;
  if (!value || !/^Bearer [A-Za-z0-9._~+/-]+=*$/.test(value)) return false;
  const supplied = value.slice(7);
  return timingSafeEqual(
    createHash("sha256").update(supplied).digest(),
    createHash("sha256").update(configured).digest(),
  );
}

export const REPORT_RESPONSE_HEADERS = {
  "Cache-Control": "private, no-store",
  Vary: "Authorization, Cookie",
  "X-Content-Type-Options": "nosniff",
};
