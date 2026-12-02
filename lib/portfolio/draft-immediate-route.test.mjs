import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { portfolioDisplayState } from "./display-state.ts";
import { PORTFOLIO_DRAFT_STALE_MS } from "./draft-state.ts";

function compileRoute(relativePath) {
  const source = readFileSync(new URL(relativePath, import.meta.url), "utf8");
  const imports = ts.createSourceFile("route.ts", source, ts.ScriptTarget.Latest, true).statements
    .filter(ts.isImportDeclaration).map(statement => statement.moduleSpecifier.text);
  return {
    imports,
    compiled: ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
  };
}

const adminRoute = compileRoute("../../app/api/admin/content/[id]/route.ts");
const listRoute = compileRoute("../../app/api/admin/content/route.ts");
const clone = value => JSON.parse(JSON.stringify(value));
const START = Date.parse("2026-12-02T00:00:00.000Z");

class GeminiAutomationBlocked extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
class PortfolioRebuildConflict extends Error {}

function harness({ result = { workItemId: "work-target", candidateId: "candidate-target", status: "queued", stage: "design_completed" },
  retryError, enabled = true, authenticated = true, authMs = 0, parseMs = 0, enqueueMs = 0,
  executionResult = { status: "review_required", stage: "draft_completed" } } = {}) {
  let now = START;
  const callbacks = [];
  const retries = [];
  const executions = [];
  const dependencies = Object.fromEntries(adminRoute.imports.map(name => [name, {}]));
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  Object.assign(dependencies, {
    "next/server": { NextResponse: Response, after(callback) { callbacks.push(callback); } },
    "@/lib/content-ops/data": { authenticatedAdmin: async () => {
      now += authMs;
      return authenticated ? { email: "admin@example.test" } : null;
    } },
    "@/lib/gemini/protection": { geminiRuntimeStatus: () => ({ enabled, reason: enabled ? null : "Gemini is locked" }) },
    "@/lib/gemini/automation": { GeminiAutomationBlocked },
    "@/lib/portfolio/job-runner": {
      PortfolioRebuildConflict,
      async retryPortfolioDraft(id, options) {
        retries.push({ id, options: clone(options) });
        now += enqueueMs;
        if (retryError) throw retryError;
        return result;
      },
    },
    "@/lib/portfolio/draft-continuation": {
      async runPortfolioDraftWithContinuation(candidateId, options) {
        executions.push({ candidateId, options: clone(options), startedAt: now });
        return executionResult;
      },
    },
  });
  const context = { exports: {}, Date: Clock, Error, Request, Response, URL,
    require(name) { assert.ok(Object.hasOwn(dependencies, name), name); return dependencies[name]; } };
  vm.runInNewContext(adminRoute.compiled, context);
  return {
    callbacks, retries, executions,
    async patch() {
      const request = new Request("https://example.test/api/admin/content/work-target", {
        method: "PATCH", body: JSON.stringify({ action: "retry_portfolio_draft" }),
      });
      const parse = request.json.bind(request);
      request.json = async () => { now += parseMs; return parse(); };
      return context.exports.PATCH(request, { params: Promise.resolve({ id: "work-target" }) });
    },
  };
}

test("manual writing responds 202 before the after callback and executes only its exact candidate", async () => {
  const h = harness({ enqueueMs: 12_000 });
  const response = await h.patch();
  assert.equal(response.status, 202);
  const body = await response.json();
  assert.equal(body.execution, "started");
  assert.equal(body.candidateId, "candidate-target");
  assert.deepEqual(h.retries, [{ id: "work-target", options: { enqueueOnly: true } }]);
  assert.equal(h.executions.length, 0, "the HTTP response must be available before writing starts");
  assert.equal(h.callbacks.length, 1);
  await h.callbacks[0]();
  assert.equal(h.executions.length, 1);
  assert.equal(h.executions[0].candidateId, "candidate-target");
  assert.ok(h.executions[0].options.deadlineAt <= START + 270_000);
  assert.ok(h.executions[0].options.deadlineAt > h.executions[0].startedAt + 145_000);
});

test("the manual deadline includes authentication, parsing and enqueue time within the platform budget", async () => {
  const h = harness({ authMs: 5_000, parseMs: 2_000, enqueueMs: 12_000 });
  assert.equal((await h.patch()).status, 202);
  await h.callbacks[0]();
  assert.ok(h.executions[0].options.deadlineAt <= START + 270_000,
    "keep 30 seconds for final writes from request entry, including preflight time");
});

test("an already-running or non-queued draft never schedules another writer", async () => {
  for (const result of [
    { workItemId: "work-target", candidateId: "candidate-target", status: "creating", alreadyRunning: true },
    { workItemId: "work-target", candidateId: "candidate-target", status: "draft_waiting" },
  ]) {
    const h = harness({ result });
    const response = await h.patch();
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), result);
    assert.equal(h.callbacks.length, 0);
    assert.equal(h.executions.length, 0);
  }
});

test("missing drafts, runtime locks, denied budgets and optimistic conflicts return 409 without scheduling AI", async () => {
  for (const scenario of [
    { result: null },
    { enabled: false, code: "GEMINI_DISABLED" },
    { retryError: new GeminiAutomationBlocked("GEMINI_BUDGET_EXCEEDED", "daily calls exhausted"), code: "GEMINI_BUDGET_EXCEEDED" },
    { retryError: new PortfolioRebuildConflict("work item changed") },
  ]) {
    const h = harness(scenario);
    const response = await h.patch();
    assert.equal(response.status, 409);
    const body = await response.json();
    assert.ok(body.error);
    if (scenario.code) assert.equal(body.code, scenario.code);
    if (scenario.enabled === false) assert.equal(h.retries.length, 0);
    assert.equal(h.callbacks.length, 0);
    assert.equal(h.executions.length, 0);
  }
});

test("unauthenticated requests and rejected published drafts never schedule writing", async () => {
  const unauthenticated = harness({ authenticated: false });
  assert.equal((await unauthenticated.patch()).status, 401);
  assert.equal(unauthenticated.retries.length, 0);
  assert.equal(unauthenticated.callbacks.length, 0);
  const published = harness({ retryError: new Error("이미 발행된 작업은 본문을 다시 생성할 수 없습니다.") });
  const response = await published.patch();
  assert.equal(response.status, 500);
  assert.match((await response.json()).error, /이미 발행된/);
  assert.equal(published.callbacks.length, 0);
  assert.equal(published.executions.length, 0);
});

function sanitizeJobs(value) {
  const dependencies = Object.fromEntries(listRoute.imports.map(name => [name, {}]));
  const context = { exports: {}, Date, Error,
    require(name) { assert.ok(Object.hasOwn(dependencies, name), name); return dependencies[name]; } };
  vm.runInNewContext(listRoute.compiled, context);
  return clone(context.sanitizePortfolioJobs(value));
}

test("the admin list exposes only retry binding and checkpoint flags from private job payloads", () => {
  const result = sanitizeJobs([{ id: "draft-1", job_type: "draft", status: "queued", updated_at: "2026-12-02T00:00:00Z",
    payload: { recoverStoredMockup: true, portfolioImageSetId: "confirmed-set", portfolioGenerationId: "private-generation",
      sourceFileName: "private-customer-file.pptx", token: "secret", nested: { internal: true } },
    draftContinuations: 2, result: { portfolioDraftProgress: { generated: { bodyHtml: "private draft" } } },
  }]);
  assert.equal(result.length, 1);
  assert.deepEqual(result[0].payload, { recoverStoredMockup: true, portfolioImageSetId: "confirmed-set" });
  assert.equal(result[0].checkpointed, true);
  assert.equal(Object.hasOwn(result[0], "result"), false);
  assert.equal(Object.hasOwn(result[0], "draftContinuations"), false);
  assert.doesNotMatch(JSON.stringify(result), /private|secret|nested|portfolioGenerationId/);
});

test("the list sanitizer keeps the latest valid job per type and normalizes retry values", () => {
  const result = sanitizeJobs([
    { id: "old", job_type: "draft", status: "queued", updated_at: "2026-12-01T00:00:00Z", payload: { recoverStoredMockup: true, portfolioImageSetId: "old" }, draftContinuations: 3 },
    { id: "latest", job_type: "draft", status: "running", updated_at: "2026-12-02T00:00:00Z", payload: { recoverStoredMockup: "true", portfolioImageSetId: 9 }, draftContinuations: "2" },
    { id: "bad-type", job_type: "download", status: "queued", updated_at: "2026-12-03T00:00:00Z" },
    { id: "bad-status", job_type: "draft", status: "arbitrary", updated_at: "2026-12-03T00:00:00Z" },
    { id: "bad-date", job_type: "draft", status: "queued", updated_at: "not a date" },
  ]);
  assert.equal(result.length, 1);
  assert.equal(result[0].id, "latest");
  assert.deepEqual(result[0].payload, { recoverStoredMockup: false, portfolioImageSetId: null });
  assert.equal(result[0].checkpointed, false);
  assert.equal(result[0].updated_at, "2026-12-02T00:00:00.000Z");
});

test("checkpoint detection requires a positive integer and image-set IDs remain bounded", () => {
  for (const draftContinuations of [undefined, null, -1, 0, 1.5, "1", true, NaN, Infinity]) {
    const [job] = sanitizeJobs([{ id: "draft", job_type: "draft", status: "queued", updated_at: "2026-12-02T00:00:00Z",
      payload: { portfolioImageSetId: "a".repeat(200) }, draftContinuations }]);
    assert.equal(job.checkpointed, false);
    assert.equal(job.payload.portfolioImageSetId.length, 64);
  }
});

function progressHarness({ authenticated = true, item = {
  id: "work-target", status: "creating", review_note: null,
  metadata: { portfolioStage: "design_completed", portfolioImageSet: { activeSetId: "set-current" } },
  content_jobs: [{ job_type: "draft", status: "running", payload: {} }],
}, error = null } = {}) {
  const reads = [];
  const dependencies = Object.fromEntries(adminRoute.imports.map(name => [name, {}]));
  Object.assign(dependencies, {
    "next/server": { NextResponse: Response },
    "@/lib/portfolio/display-state": { portfolioDisplayState },
    "@/lib/content-ops/data": {
      authenticatedAdmin: async () => authenticated ? { email: "admin@example.test" } : null,
      contentAdmin: () => ({ from(table) {
        const read = { table, filters: [] };
        reads.push(read);
        const query = {
          select(columns) { read.columns = columns; return query; },
          eq(column, value) { read.filters.push({ column, value }); return query; },
          async maybeSingle() { return { data: clone(item), error }; },
        };
        return query;
      } }),
    },
  });
  const context = { exports: {}, Date, Error, Request, Response, URL,
    require(name) { assert.ok(Object.hasOwn(dependencies, name), name); return dependencies[name]; } };
  vm.runInNewContext(adminRoute.compiled, context);
  return {
    reads,
    get: () => context.exports.GET(new Request("https://example.test/api/admin/content/work-target"),
      { params: Promise.resolve({ id: "work-target" }) }),
  };
}

test("progress reads are authenticated, exact-id and private without returning metadata or job payloads", async () => {
  const h = progressHarness({ item: {
    id: "work-target", status: "creating", review_note: null,
    metadata: { privateSource: "customer-private.pptx", generated: { bodyHtml: "private generated body" } },
    content_jobs: [{ job_type: "draft", status: "running", payload: { secret: "private-token" }, last_error_code: null }],
  } });
  const response = await h.get();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  const body = await response.json();
  assert.deepEqual(body, { id: "work-target", status: "creating", jobStatus: "running", execution: "running",
    displayState: { label: "본문 작성 중", detail: "본문을 작성하고 있습니다. 진행 상태를 자동으로 확인합니다." } });
  assert.doesNotMatch(JSON.stringify(body), /private|metadata|payload|bodyHtml|last_error_code/);
  assert.deepEqual(h.reads[0].filters, [{ column: "id", value: "work-target" }]);
  assert.equal(h.reads[0].table, "content_work_items");
  assert.match(h.reads[0].columns, /draftContinuations:result->portfolioDraftContinuations/);
});

test("progress keeps finished, failed and checkpointed jobs visible after they leave the review filter", async () => {
  for (const scenario of [
    { status: "review_required", jobStatus: "completed", label: "검수 필요", execution: "completed" },
    { status: "draft_waiting", jobStatus: "draft_waiting", code: "GEMINI_PROVIDER_ERROR", label: "본문 작성 실패", execution: "interrupted" },
    { status: "draft_waiting", jobStatus: "draft_waiting", code: "AI_STEP_TIMEOUT", label: "본문 작성 중단", execution: "interrupted" },
    { status: "creating", jobStatus: "queued", draftContinuations: 1, label: "이어서 쓰는 중", execution: "continuing" },
  ]) {
    const h = progressHarness({ item: { id: "work-target", status: scenario.status, review_note: null,
      metadata: { portfolioStage: scenario.execution === "completed" ? "draft_completed" : "design_completed",
        ...(scenario.execution === "completed" ? { generated: { bodyHtml: "<p>Saved body</p>" } } : {}),
        portfolioImageSet: { activeSetId: "set-current" } },
      content_jobs: [{ job_type: "draft", status: scenario.jobStatus, last_error_code: scenario.code,
        draftContinuations: scenario.draftContinuations,
        updated_at: new Date().toISOString(),
        payload: { recoverStoredMockup: true, portfolioImageSetId: "set-current" } }],
    } });
    const response = await h.get();
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.status, scenario.status);
    assert.equal(body.jobStatus, scenario.jobStatus);
    assert.equal(body.execution, scenario.execution);
    assert.equal(body.displayState.label, scenario.label);
    assert.equal(Object.hasOwn(body, "metadata"), false);
  }
});

test("progress reports manual retry requirements and ignores unrelated mockup jobs", async () => {
  const h = progressHarness({ item: { id: "work-target", status: "draft_waiting", review_note: null,
    metadata: { portfolioImageSet: { activeSetId: "set-current" } },
    content_jobs: [
      { job_type: "mockup", status: "running", payload: {} },
      { job_type: "draft", status: "queued", payload: { recoverStoredMockup: true, portfolioImageSetId: "old-set" } },
    ],
  } });
  const body = await (await h.get()).json();
  assert.equal(body.jobStatus, "queued");
  assert.equal(body.execution, "needs_retry");
  assert.equal(body.displayState.label, "본문 다시 만들기 필요");
  assert.match(body.displayState.detail, /글만 다시 쓰기/);
});

test("an old checkpoint reports waiting while a running continuation reports writing", async () => {
  const item = { id: "work-target", status: "draft_waiting", review_note: null,
    metadata: { portfolioImageSet: { activeSetId: "set-current" } },
    content_jobs: [{ job_type: "draft", status: "queued", draftContinuations: 1,
      updated_at: new Date(Date.now() - PORTFOLIO_DRAFT_STALE_MS).toISOString(),
      payload: { recoverStoredMockup: true, portfolioImageSetId: "set-current" } }],
  };
  const waiting = await (await progressHarness({ item }).get()).json();
  assert.equal(waiting.execution, "queued");
  assert.equal(waiting.displayState.label, "이어쓰기 대기");
  item.content_jobs[0].status = "running";
  const running = await (await progressHarness({ item }).get()).json();
  assert.equal(running.execution, "running");
  assert.equal(running.displayState.label, "이어서 쓰는 중");
});

test("progress returns nullable job status, 401, 404 and 500 without caching errors", async () => {
  const noJobs = progressHarness({ item: { id: "work-target", status: "published", metadata: {}, content_jobs: [] } });
  assert.deepEqual(await (await noJobs.get()).json(), { id: "work-target", status: "published", jobStatus: null, execution: "idle", displayState: null });
  for (const scenario of [
    { authenticated: false, expected: 401 },
    { item: null, expected: 404 },
    { error: { message: "private db diagnostics" }, expected: 500 },
  ]) {
    const h = progressHarness(scenario);
    const response = await h.get();
    assert.equal(response.status, scenario.expected);
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    assert.doesNotMatch(JSON.stringify(await response.json()), /private db diagnostics/);
    if (!scenario.authenticated && scenario.authenticated !== undefined) assert.equal(h.reads.length, 0);
  }
});

test("a completed draft job remains saving until both its body and completed work-item stage are saved", async () => {
  for (const metadata of [
    { portfolioStage: "design_completed" },
    { portfolioStage: "draft_completed" },
    { portfolioStage: "design_completed", generated: { bodyHtml: "<p>Old body</p>" } },
    { portfolioStage: "draft_completed", generated: { bodyHtml: "   " } },
  ]) {
    const h = progressHarness({ item: { id: "work-target", status: "creating", metadata,
      content_jobs: [{ job_type: "draft", status: "completed" }],
    } });
    const body = await (await h.get()).json();
    assert.equal(body.jobStatus, "completed");
    assert.equal(body.execution, "saving");
    assert.deepEqual(body.displayState, { label: "본문 저장 중", detail: "본문 결과를 저장하고 있습니다." });
    assert.equal(Object.hasOwn(body, "metadata"), false);
  }
});

test("post-generation save failures never report completed and keep private worker errors internal", async () => {
  for (const scenario of [
    { portfolioStage: "draft_side_effect_failed", error_message: null },
    { portfolioStage: "draft_completed", error_message: "private database side effect diagnostics" },
  ]) {
    const h = progressHarness({ item: { id: "work-target", status: "review_required", review_note: "본문 저장을 다시 확인해 주세요.",
      metadata: { portfolioStage: scenario.portfolioStage, generated: { bodyHtml: "<p>Generated body</p>" } },
      content_jobs: [{ job_type: "draft", status: "completed", error_message: scenario.error_message }],
    } });
    const body = await (await h.get()).json();
    assert.equal(body.execution, "failed");
    assert.equal(body.displayState.label, "본문 작성 실패");
    assert.equal(body.displayState.detail, "본문 결과 저장에 실패했습니다. 본문 저장을 다시 확인해 주세요. ‘글만 다시 쓰기’를 눌러 다시 시도해 주세요.");
    assert.doesNotMatch(JSON.stringify(body), /private|error_message|Generated body/);
  }
});
