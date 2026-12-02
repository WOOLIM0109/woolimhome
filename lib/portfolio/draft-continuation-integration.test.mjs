import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { timingSafeEqual } from "node:crypto";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { harness as workerHarness } from "./draft-recreate.test.mjs";
import { PortfolioCheckpointYield } from "./checkpoint.ts";
import { PORTFOLIO_DRAFT_MAX_CONTINUATIONS } from "./draft-state.ts";
import { portfolioDisplayState } from "./display-state.ts";

const CANDIDATE = "11111111-1111-4111-8111-111111111111";
const clone = (value) => structuredClone(value);
const compile = (file) => ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const helperCode = compile("./draft-continuation.ts");
const routeCode = compile("../../app/api/internal/portfolio-draft/continue/route.ts");
const authCode = compile("../cron-auth.ts");
const finished = () => ({
  draft: { title: "이어서 완성한 원고", summary: "저장한 내용을 유지한 요약", bodyHtml: "<p>이어서 완성한 본문</p>", faq: [], tags: [] },
  validation: { issues: [] },
});
const createWorker = (options = {}) => workerHarness({
  runDraft: true, metadata: { candidateId: CANDIDATE }, ...options,
});
const draftJob = (h) => h.rows.content_jobs.find((row) => row.job_type === "draft");

// Use the real worker, continuation helper, internal route and shared cron
// authentication. Only transport, after() scheduling and DB/provider adapters
// are replaced; acknowledgements never wait for the next writer.
function chainHarness(worker, { dispatchFails = false } = {}) {
  const callbacks = [], requests = [], executions = [], logs = [];
  const env = { NODE_ENV: "production", VERCEL_URL: "same-deployment.vercel.app", CRON_SECRET: "integration-secret" };
  const globals = { Date, Error, Buffer, URL, AbortSignal, process: { env },
    console: { error: (...args) => logs.push(args.join(" ")) } };
  let route;
  const helper = { exports: {}, ...globals,
    require(name) {
      if (name === "next/headers") return { headers: async () => new Headers() };
      assert.equal(name, "./job-runner");
      return { processNextPortfolioDraft: async (candidateId, options) => {
        assert.equal(candidateId, CANDIDATE);
        executions.push({ candidateId, deadlineAt: options.deadlineAt });
        return worker(candidateId, options);
      } };
    },
    fetch: async (url, options) => {
      requests.push({ url: String(url), candidateId: JSON.parse(options.body).candidateId });
      if (dispatchFails) throw new Error("fixture transport interruption");
      return route.exports.POST(new Request(url, { method: options.method, headers: options.headers, body: options.body }));
    },
  };
  vm.runInNewContext(helperCode, helper);
  const auth = { exports: {}, ...globals, require(name) {
    if (name === "node:crypto") return { timingSafeEqual };
    assert.equal(name, "next/server");
    return { NextResponse: Response };
  } };
  vm.runInNewContext(authCode, auth);
  route = { exports: {}, ...globals, require(name) {
    if (name === "next/server") return { NextResponse: Response, after: (callback) => callbacks.push(callback) };
    if (name === "@/lib/cron-auth") return auth.exports;
    assert.equal(name, "@/lib/portfolio/draft-continuation");
    return helper.exports;
  } };
  vm.runInNewContext(routeCode, route);
  return { callbacks, requests, executions, logs,
    run: () => helper.exports.runPortfolioDraftWithContinuation(CANDIDATE, { deadlineAt: Date.now() + 270_000 }),
  };
}

test("a real checkpoint dispatches a fresh invocation that resumes saved writer progress without a reset", async () => {
  const saved = { generated: { bodyHtml: "<p>첫 시도에서 중간 저장한 본문</p>" }, revision: 1 };
  const seen = [];
  const h = createWorker({ writer: async (input) => {
    seen.push(input.progress == null ? null : clone(input.progress));
    if (seen.length === 1) {
      await input.onProgress(saved);
      throw new PortfolioCheckpointYield();
    }
    return finished();
  } });
  await h.retry({ enqueueOnly: true });
  const chain = chainHarness(() => h.runNextDraft());
  const yielded = await chain.run();
  assert.equal(yielded.checkpointed, true);
  assert.equal(yielded.stage, "design_completed");
  assert.equal(draftJob(h).status, "queued");
  assert.deepEqual(draftJob(h).result.portfolioDraftProgress, saved);
  assert.equal(chain.callbacks.length, 1);
  assert.equal(h.calls.generation, 1, "the 202 acknowledgement must not execute its after() callback inline");
  await chain.callbacks.shift()();
  assert.deepEqual(seen, [null, saved]);
  assert.equal(h.calls.generation, 2);
  assert.equal(h.calls.budget, 2, "each fresh attempt passes through the budget gate");
  assert.equal(chain.executions.length, 2);
  assert.equal(chain.requests.length, 1);
  assert.equal(chain.callbacks.length, 0);
  assert.equal(draftJob(h).status, "completed");
  assert.equal(draftJob(h).attempts, 0);
  assert.equal(h.item.metadata.generated.bodyHtml, finished().draft.bodyHtml);
  assert.equal(h.item.metadata.portfolioStage, "draft_completed");
  assert.equal(h.writes.filter((write) => write.operation === "insert" && write.values.job_type === "draft").length, 1);
});

test("twelve actual yields retain progress, stop the chain and expose the existing manual-retry limit", async () => {
  const seen = [];
  const h = createWorker({ writer: async (input) => {
    seen.push(input.progress?.savedAttempt || 0);
    await input.onProgress({ savedAttempt: seen.length });
    throw new PortfolioCheckpointYield();
  } });
  await h.retry({ enqueueOnly: true });
  const chain = chainHarness(() => h.runNextDraft());
  await chain.run();
  while (chain.callbacks.length) {
    assert.ok(chain.executions.length < PORTFOLIO_DRAFT_MAX_CONTINUATIONS, "the existing continuation cap must bound the chain");
    await chain.callbacks.shift()();
  }
  const job = draftJob(h);
  assert.equal(h.calls.generation, PORTFOLIO_DRAFT_MAX_CONTINUATIONS);
  assert.equal(h.calls.budget, PORTFOLIO_DRAFT_MAX_CONTINUATIONS);
  assert.equal(chain.requests.length, PORTFOLIO_DRAFT_MAX_CONTINUATIONS - 1);
  assert.deepEqual(seen, Array.from({ length: PORTFOLIO_DRAFT_MAX_CONTINUATIONS }, (_, index) => index));
  assert.equal(job.status, "draft_waiting");
  assert.equal(job.last_error_code, "PORTFOLIO_DRAFT_CONTINUATION_LIMIT");
  assert.equal(job.result.portfolioDraftContinuations, PORTFOLIO_DRAFT_MAX_CONTINUATIONS);
  assert.equal(job.result.portfolioDraftProgress.savedAttempt, PORTFOLIO_DRAFT_MAX_CONTINUATIONS);
  assert.equal(job.attempts, 0);
  const state = portfolioDisplayState({ ...h.item, portfolio_jobs: [job] });
  assert.equal(state.label, "본문 작성 중단");
  assert.match(state.detail, /글만 다시 쓰기/);
});

test("a cron racing the next chain invocation wins only one claim and calls the writer once", async () => {
  let race = false, competingClaims = 0, release;
  const bothAtClaim = new Promise((resolve) => { release = resolve; });
  const progress = { savedAttempt: 1 };
  let writerCalls = 0;
  const h = createWorker({ writer: async (input) => {
    writerCalls += 1;
    if (writerCalls === 1) {
      await input.onProgress(progress);
      throw new PortfolioCheckpointYield();
    }
    assert.deepEqual(input.progress, progress);
    return finished();
  }, beforeQuery: async (query) => {
    if (!race || query.table !== "content_jobs" || query.operation !== "update" || query.values.status !== "running") return;
    competingClaims += 1;
    if (competingClaims === 2) release();
    await bothAtClaim;
  } });
  await h.retry({ enqueueOnly: true });
  const chain = chainHarness(() => h.runNextDraft());
  await chain.run();
  assert.equal(chain.callbacks.length, 1);
  race = true;
  await Promise.all([chain.callbacks.shift()(), h.runCronDraft()]);
  assert.equal(competingClaims, 2);
  assert.equal(writerCalls, 2, "one initial yield plus exactly one paid continuation");
  assert.equal(h.calls.budget, 2);
  assert.equal(draftJob(h).status, "completed");
  assert.equal(chain.requests.length, 1);
  assert.equal(chain.callbacks.length, 0);
});

test("a fresh invocation denied by the real budget gate stops dispatch and preserves its earlier checkpoint", async () => {
  const saved = { savedAttempt: 1, body: "보존할 중간 본문" };
  const first = createWorker({ writer: async (input) => {
    await input.onProgress(saved);
    throw new PortfolioCheckpointYield();
  } });
  await first.retry({ enqueueOnly: true });
  let active = first;
  const chain = chainHarness(() => active.runNextDraft());
  await chain.run();
  const denial = Object.assign(new Error("fixture budget exhausted"), { code: "GEMINI_BUDGET_EXCEEDED" });
  const next = createWorker({ budgetError: denial });
  // A fresh invocation reads the database written by the preceding invocation.
  Object.assign(next.item, clone(first.item));
  for (const [table, rows] of Object.entries(first.rows)) {
    next.rows[table] = table === "content_work_items" ? [next.item] : clone(rows);
  }
  active = next;
  await chain.callbacks.shift()();
  const job = draftJob(next);
  assert.equal(next.calls.budget, 1);
  assert.equal(next.calls.generation, 0);
  assert.equal(job.status, "draft_waiting");
  assert.equal(job.last_error_code, denial.code);
  assert.deepEqual(job.result.portfolioDraftProgress, saved);
  assert.equal(job.result.portfolioDraftContinuations, 1);
  assert.equal(chain.requests.length, 1);
  assert.equal(chain.callbacks.length, 0);
});

test("a failed self-call leaves the real checkpoint queued and the existing cron resumes it", async () => {
  const saved = { savedAttempt: 1, body: "사슬이 끊겨도 남아 있는 본문" };
  let calls = 0;
  const h = createWorker({ writer: async (input) => {
    calls += 1;
    if (calls === 1) {
      await input.onProgress(saved);
      throw new PortfolioCheckpointYield();
    }
    assert.deepEqual(input.progress, saved);
    return finished();
  } });
  await h.retry({ enqueueOnly: true });
  const chain = chainHarness(() => h.runNextDraft(), { dispatchFails: true });
  await chain.run();
  assert.equal(draftJob(h).status, "queued");
  assert.deepEqual(draftJob(h).result.portfolioDraftProgress, saved);
  assert.equal(chain.requests.length, 1);
  assert.equal(chain.callbacks.length, 0);
  assert.equal(chain.logs.length, 1);
  const rescued = await h.runCronDraft();
  assert.equal(rescued.stage, "draft_completed");
  assert.equal(calls, 2);
  assert.equal(h.calls.budget, 2);
  assert.equal(draftJob(h).status, "completed");
  assert.equal(h.item.metadata.generated.bodyHtml, finished().draft.bodyHtml);
});
