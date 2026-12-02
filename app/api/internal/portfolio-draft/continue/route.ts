import { after, NextResponse } from "next/server";
import { authorizeCron } from "@/lib/cron-auth";
import { runPortfolioDraftWithContinuation } from "@/lib/portfolio/draft-continuation";

export const maxDuration = 300;
export const runtime = "nodejs";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  const startedAt = Date.now();
  const denied = authorizeCron(request);
  if (denied) return denied;
  let body: unknown;
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "Invalid request" }, { status: 400 }); }
  if (!body || typeof body !== "object" || Array.isArray(body)
    || Object.keys(body).length !== 1 || !("candidateId" in body)
    || typeof body.candidateId !== "string" || !UUID.test(body.candidateId)) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  const candidateId = body.candidateId;
  after(async () => {
    try {
      await runPortfolioDraftWithContinuation(candidateId, { deadlineAt: startedAt + (maxDuration - 30) * 1_000 });
    } catch {
      // The worker owns all claims, checkpoints, budget gates and failure state.
      // Queued checkpoints remain recoverable by cron if dispatch is interrupted.
      console.error("[portfolio-draft-continuation] Attempt stopped; cron recovery remains enabled.");
    }
  });
  return NextResponse.json({ accepted: true }, { status: 202, headers: { "Cache-Control": "private, no-store" } });
}
