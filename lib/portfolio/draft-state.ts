// 시간 부족으로 양보한 회차는 오류 횟수와 따로 셉니다.
export const PORTFOLIO_DRAFT_MAX_CONTINUATIONS = 12;
// 실행 선점이 묵었는지와 이어쓰기 사슬이 오래 멈췄는지 같은 기준으로 봅니다.
export const PORTFOLIO_DRAFT_STALE_MS = 8 * 60 * 1000;

/** Waiting is terminal for automatic retries; only an explicit admin retry requeues it. */
export function portfolioDraftQueueState(runtime: { enabled: boolean; reason: string | null }) {
  return {
    status: runtime.enabled ? "queued" : "draft_waiting",
    last_error_code: runtime.enabled ? null : "GEMINI_DISABLED",
    error_message: runtime.enabled ? null : runtime.reason,
  };
}

export function portfolioDraftFailure(error: unknown) {
  const value = error as { code?: string; message?: string } | null;
  return {
    status: "draft_waiting" as const,
    next_retry_at: null,
    last_error_code: value?.code || "PORTFOLIO_DRAFT_ERROR",
    error_message: value?.message || "포트폴리오 본문 생성 오류",
  };
}
