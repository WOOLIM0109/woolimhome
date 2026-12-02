import { portfolioDraftRequiresManualRetry } from "./draft-eligibility.ts";
import { PORTFOLIO_DRAFT_STALE_MS } from "./draft-state.ts";

export function portfolioDisplayState(item: {
  status: string;
  review_note?: string | null;
  metadata?: object | null;
  portfolio_jobs?: readonly unknown[];
}, now = Date.now()) {
  const metadata = (item.metadata || {}) as Record<string, unknown>;
  const reason = item.review_note || "";
  const missing = reason.match(/MISSING_FONTS:.*?(?:fonts:|글꼴[:：])\s*(.+)/i)?.[1]?.replace(/\.\s*$/, "");
  const fonts = Array.isArray(metadata.missingFonts) ? metadata.missingFonts.map(String).join(", ") : missing;
  const imageSet = metadata.portfolioImageSet && typeof metadata.portfolioImageSet === "object"
    ? metadata.portfolioImageSet as Record<string, unknown> : null;
  const drafts = (item.portfolio_jobs || []).filter((job): job is Record<string, unknown> => (
    job !== null && typeof job === "object" && !Array.isArray(job)
    && (job as Record<string, unknown>).job_type === "draft"
  ));
  const runningDraft = drafts.find((job) => job.status === "running");
  const queuedDraft = drafts.find((job) => job.status === "queued");
  if (item.status === "published" || item.status === "approved" || item.status === "scheduled") return null;
  if (runningDraft) {
    if (runningDraft.checkpointed === true) {
      return { label: "이어서 쓰는 중", detail: "저장된 단계부터 본문 작성을 이어갑니다." };
    }
    return { label: "본문 작성 중", detail: "본문을 작성하고 있습니다. 진행 상태를 자동으로 확인합니다." };
  }
  const manualDraft = drafts.find((job) => (
    ["queued", "draft_waiting"].includes(String(job.status))
    && portfolioDraftRequiresManualRetry(metadata, job.payload)
  ));
  if (manualDraft) {
    return { label: "본문 다시 만들기 필요", detail: manualDraft.last_error_code === "PORTFOLIO_IMAGE_SET_CHANGED"
      ? "이미지가 새 묶음으로 바뀌어 이전 글 작업이 무효가 되었습니다. ‘글만 다시 쓰기’를 눌러 주세요."
      : "확정된 이미지로 본문을 작성하려면 ‘글만 다시 쓰기’를 눌러 주세요." };
  }
  const terminalDraft = drafts.find((job) => (
    job.status === "draft_waiting" && typeof job.last_error_code === "string" && job.last_error_code.length > 0
  ));
  if (terminalDraft) {
    const interrupted = ["AI_STEP_TIMEOUT", "PORTFOLIO_DRAFT_CONTINUATION_LIMIT", "GEMINI_DISABLED", "GEMINI_BUDGET_EXCEEDED"]
      .includes(String(terminalDraft.last_error_code));
    return { label: interrupted ? "본문 작성 중단" : "본문 작성 실패",
      detail: `${reason || `본문 작성을 마치지 못했습니다. (${terminalDraft.last_error_code})`} ‘글만 다시 쓰기’를 눌러 다시 시도해 주세요.` };
  }
  if (item.status === "review_required") return { label: "검수 필요", detail: null };
  if (!queuedDraft && item.status === "draft_waiting" && metadata.generated == null && typeof imageSet?.activeSetId === "string") {
    return { label: "본문 작성 대기", detail: "이미지가 확정되었습니다. ‘글만 다시 쓰기’를 누르면 본문을 작성합니다." };
  }
  if (/유료 글꼴 미보유:/.test(reason)) return { label: "제외", detail: reason };
  if (fonts || /MISSING_FONTS/.test(reason)) return { label: "글꼴 대기", detail: fonts || reason };
  if (/retry limit|RETRY_LIMIT|MAX_ATTEMPTS/i.test(reason + String(metadata.portfolioTerminalErrorCode || ""))) return { label: "변환 실패(재시도 한도)", detail: reason };
  if (queuedDraft || item.status === "draft_waiting" || ["design_completed", "draft_failed", "draft_waiting", "draft_retry_wait"].includes(String(metadata.portfolioStage))) {
    if (queuedDraft?.checkpointed === true) {
      const updatedAt = typeof queuedDraft.updated_at === "string" ? Date.parse(queuedDraft.updated_at) : NaN;
      if (Number.isFinite(updatedAt) && updatedAt <= now && now - updatedAt < PORTFOLIO_DRAFT_STALE_MS) {
        return { label: "이어서 쓰는 중", detail: "저장된 단계부터 본문 작성을 이어갑니다." };
      }
      return { label: "이어쓰기 대기", detail: "작성한 내용은 중간 저장되어 있으며, 다음 자동 실행을 기다리고 있습니다." };
    }
    const generated = metadata.generated && typeof metadata.generated === "object"
      ? metadata.generated as Record<string, unknown>
      : null;
    const hasBody = typeof generated?.bodyHtml === "string" && generated.bodyHtml.trim().length > 0;
    if (Array.isArray(item.portfolio_jobs) && item.portfolio_jobs.length === 0 && !hasBody) {
      return { label: "본문 다시 만들기 필요", detail: "본문을 작성할 작업이 없어 자동으로 이어지지 않습니다. ‘글만 다시 쓰기’ 또는 ‘이미지와 글 전부 다시 만들기’를 눌러 주세요." };
    }
    return { label: "본문 작성 대기", detail: reason || "대기열에서 순서대로 작성합니다." };
  }
  if (item.status === "on_hold") return { label: "검수 필요", detail: reason };
  return null;
}
