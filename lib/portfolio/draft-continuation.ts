import { processNextPortfolioDraft } from "./job-runner";
import { headers } from "next/headers";

export const PORTFOLIO_DRAFT_CONTINUATION_PATH = "/api/internal/portfolio-draft/continue";

function continuationUrl() {
  // Pin self-calls to server configuration. Never derive a secret-bearing URL
  // from a request's Origin, Host, forwarded headers or an uploaded document.
  const deployment = process.env.VERCEL_URL;
  const configured = deployment
    ? (deployment.includes("://") ? deployment : `https://${deployment}`)
    : process.env.NEXT_PUBLIC_SITE_URL;
  if (!configured) throw new Error("CONTINUATION_ORIGIN_MISSING");
  const url = new URL(configured);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash
    || (url.protocol !== "https:" && !(url.protocol === "http:" && local && process.env.NODE_ENV !== "production"))) {
    throw new Error("CONTINUATION_ORIGIN_INVALID");
  }
  return new URL(PORTFOLIO_DRAFT_CONTINUATION_PATH, url.origin);
}

/** One claimed attempt per invocation. The chain speeds up saved checkpoints;
 * cron recovers queued checkpoints if dispatch or the next after() never starts. */
export async function runPortfolioDraftWithContinuation(candidateId: string | undefined, options: { deadlineAt: number }) {
  const result = await processNextPortfolioDraft(candidateId, options);
  if (!result || !("checkpointed" in result) || result.checkpointed !== true || result.stage === "draft_waiting") return result;
  try {
    const secret = process.env.CRON_SECRET;
    if (!secret || !result.candidateId) throw new Error("CONTINUATION_AUTH_MISSING");
    const remainingMs = options.deadlineAt - Date.now();
    if (remainingMs <= 0) throw new Error("CONTINUATION_DEADLINE_REACHED");
    // Vercel injects the runtime OIDC token into this invocation's request.
    // Trusted Sources authenticates a self-call to the same deployment without
    // relying on user cookies or an automation-bypass secret being configured.
    const oidcToken = process.env.VERCEL_URL ? (await headers()).get("x-vercel-oidc-token") : null;
    const response = await fetch(continuationUrl(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${secret}`,
        ...(oidcToken ? { "x-vercel-trusted-oidc-idp-token": oidcToken } : {}),
        ...(process.env.VERCEL_AUTOMATION_BYPASS_SECRET
          ? { "x-vercel-protection-bypass": process.env.VERCEL_AUTOMATION_BYPASS_SECRET } : {}),
      },
      body: JSON.stringify({ candidateId: result.candidateId }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(Math.max(1, Math.min(10_000, remainingMs))),
    });
    // Headers acknowledge a fresh invocation; never wait for its after() work.
    if (response.status !== 202) throw new Error("CONTINUATION_NOT_ACCEPTED");
  } catch {
    // Progress is already persisted. Do not turn a dispatch failure into a
    // failed draft or log private URLs, credentials, provider or network text.
    console.error("[portfolio-draft-continuation] Dispatch failed; saved checkpoint remains queued for cron recovery.");
  }
  return result;
}
