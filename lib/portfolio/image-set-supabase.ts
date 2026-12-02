import type { SupabaseClient } from "@supabase/supabase-js";
import type { PortfolioImageSetSnapshot, PortfolioImageSetStore, VerifiedPortfolioImageSet } from "./image-set.ts";
import { portfolioDraftRequiresManualRetry } from "./draft-eligibility.ts";

export const PORTFOLIO_IMAGE_SET_CHANGED = "PORTFOLIO_IMAGE_SET_CHANGED";
const changedReason = "이미지가 새 묶음으로 바뀌어 이전 글 작업이 무효가 되었습니다. ‘글만 다시 쓰기’를 눌러 주세요.";

/** Images have already been committed. Fail visibly and let the same activation
 * retry this bookkeeping; never report an atomic image rollback on this error.
 * Snapshot jobs before reading the current set. Otherwise a new activation and
 * manual retry between these reads could be judged against an old set. Job CAS
 * preserves claims or manual retries that happen after the job snapshot. */
export async function markInvalidatedPortfolioImageSetDraftJobs(admin: SupabaseClient, workItemId: string) {
  const { data: jobs, error: jobsError } = await admin.from("content_jobs")
    .select("id,payload,updated_at,next_retry_at,last_error_code,error_message")
    .eq("work_item_id", workItemId).eq("job_type", "draft").eq("status", "queued");
  if (jobsError) throw new Error("IMAGE_SET_DRAFT_INVALIDATION_FAILED");
  const { data: item, error: itemError } = await admin.from("content_work_items")
    .select("metadata,status").eq("id", workItemId).eq("format", "portfolio").maybeSingle();
  if (itemError || !item) throw new Error("IMAGE_SET_DRAFT_INVALIDATION_FAILED");
  if (item.status === "published") return;
  const invalidated: { job: { id: string; payload: unknown; next_retry_at?: string | null;
    last_error_code?: string | null; error_message?: string | null }; updatedAt: string }[] = [];
  for (const job of jobs || []) {
    if (!portfolioDraftRequiresManualRetry(item.metadata, job.payload)) continue;
    let query = admin.from("content_jobs").update({
      status: "draft_waiting", next_retry_at: null,
      last_error_code: PORTFOLIO_IMAGE_SET_CHANGED, error_message: changedReason, updated_at: new Date().toISOString(),
    }).eq("id", job.id).eq("work_item_id", workItemId).eq("job_type", "draft")
      .eq("status", "queued").eq("updated_at", job.updated_at);
    query = job.payload == null ? query.is("payload", null) : query.eq("payload", JSON.stringify(job.payload));
    const { data: changed, error } = await query.select("id,updated_at").maybeSingle();
    if (error) throw new Error("IMAGE_SET_DRAFT_INVALIDATION_FAILED");
    if (changed) {
      if (typeof changed.updated_at !== "string") throw new Error("IMAGE_SET_DRAFT_INVALIDATION_FAILED");
      invalidated.push({ job, updatedAt: changed.updated_at });
    }
  }
  if (!invalidated.length) return;
  // A restore can make an older, already authorized payload current again
  // without changing the job itself. Reconcile our own writes against the
  // final pointer, preserving every later job claim, retry, or error update.
  const { data: current, error: currentError } = await admin.from("content_work_items")
    .select("metadata,status").eq("id", workItemId).eq("format", "portfolio").maybeSingle();
  if (currentError || !current) throw new Error("IMAGE_SET_DRAFT_INVALIDATION_FAILED");
  if (current.status === "published") return;
  for (const { job, updatedAt } of invalidated) {
    if (portfolioDraftRequiresManualRetry(current.metadata, job.payload)) continue;
    let query = admin.from("content_jobs").update({
      status: "queued", next_retry_at: job.next_retry_at ?? null,
      last_error_code: job.last_error_code ?? null, error_message: job.error_message ?? null,
      updated_at: new Date().toISOString(),
    }).eq("id", job.id).eq("work_item_id", workItemId).eq("job_type", "draft")
      .eq("status", "draft_waiting").eq("last_error_code", PORTFOLIO_IMAGE_SET_CHANGED).eq("updated_at", updatedAt);
    query = job.payload == null ? query.is("payload", null) : query.eq("payload", JSON.stringify(job.payload));
    const { error } = await query;
    if (error) throw new Error("IMAGE_SET_DRAFT_INVALIDATION_FAILED");
  }
}

/** Dependency injection only: importing this adapter reads no environment,
 * creates no client and starts no network request. Do not invoke against
 * production before the migration and import/approval boundary are deployed. */
export function createSupabasePortfolioImageSetStore(admin: SupabaseClient): PortfolioImageSetStore {
  return {
    markInvalidatedDraftJobs: (workItemId) => markInvalidatedPortfolioImageSetDraftJobs(admin, workItemId),
    async readWorkItem(id) {
      const { data, error } = await admin.from("content_work_items").select("*").eq("id", id).maybeSingle();
      if (error) throw new Error("IMAGE_SET_READ_FAILED");
      return data as PortfolioImageSetSnapshot | null;
    },
    async readImageSet(workItemId, setId) {
      const { data, error } = await admin.from("portfolio_image_sets").select("manifest")
        .eq("id", setId).eq("work_item_id", workItemId).maybeSingle();
      if (error) throw new Error("IMAGE_SET_HISTORY_READ_FAILED");
      return data?.manifest as VerifiedPortfolioImageSet | null;
    },
    async commit(input) {
      const { data, error } = await admin.rpc("activate_portfolio_image_set", {
        p_work_item_id: input.workItemId, p_expected_updated_at: input.expectedUpdatedAt,
        p_expected_active_set_id: input.expectedActiveSetId, p_expected_metadata: input.expectedMetadata,
        p_next_metadata: input.nextMetadata, p_manifest: input.set, p_operation: input.operation,
        p_actor: input.activatedBy, p_activated_at: input.activatedAt,
      });
      if (error) {
        const code = error.message.match(/IMAGE_SET_[A-Z_]+/)?.[0];
        throw new Error(code || "IMAGE_SET_COMMIT_FAILED");
      }
      if (!data || data.workItemId !== input.workItemId || data.activeSetId !== input.set.setId
        || typeof data.updatedAt !== "string") throw new Error("IMAGE_SET_COMMIT_RECEIPT_INVALID");
      return { workItemId: data.workItemId, activeSetId: data.activeSetId, updatedAt: data.updatedAt };
    },
  };
}
