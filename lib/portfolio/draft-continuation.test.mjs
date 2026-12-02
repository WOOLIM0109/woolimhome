import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { timingSafeEqual } from "node:crypto";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const compile = path => ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const helperCode = compile("./draft-continuation.ts");
const routeCode = compile("../../app/api/internal/portfolio-draft/continue/route.ts");
const authCode = compile("../cron-auth.ts");
const CANDIDATE = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const START = Date.parse("2026-12-02T06:00:00.000Z");
const checkpoint = (extra = {}) => ({ candidateId: CANDIDATE, workItemId: "work-target", checkpointed: true,
  status: "draft_waiting", stage: "design_completed", ...extra });

function harness({ results = [checkpoint()], worker, fetcher,
  requestHeaders = {},
  env = { NODE_ENV: "production", VERCEL_URL: "current-deployment.vercel.app", CRON_SECRET: "test-private-secret" },
} = {}) {
  let now = START;
  const calls = [];
  const requests = [];
  const callbacks = [];
  const logs = [];
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const globals = { Date: Clock, Error, Buffer, URL, AbortSignal, process: { env },
    console: { error: (...args) => logs.push(args.join(" ")) } };
  const helper = { exports: {}, ...globals, require(name) {
    if (name === "next/headers") return { headers: async () => new Headers(requestHeaders) };
    assert.equal(name, "./job-runner");
    return { processNextPortfolioDraft: async (id, options) => {
      calls.push({ candidateId: id, deadlineAt: options.deadlineAt });
      return worker ? worker(id, options) : results.shift() ?? null;
    } };
  }, fetch: async (url, options) => {
    requests.push({ url: String(url), options });
    return fetcher ? fetcher(url, options) : new Response(null, { status: 202 });
  } };
  vm.runInNewContext(helperCode, helper);
  const auth = { exports: {}, ...globals, require(name) {
    if (name === "node:crypto") return { timingSafeEqual };
    assert.equal(name, "next/server");
    return { NextResponse: Response };
  } };
  vm.runInNewContext(authCode, auth);
  const route = { exports: {}, ...globals, require(name) {
    if (name === "next/server") return { NextResponse: Response, after: callback => callbacks.push(callback) };
    if (name === "@/lib/cron-auth") return auth.exports;
    assert.equal(name, "@/lib/portfolio/draft-continuation");
    return helper.exports;
  } };
  vm.runInNewContext(routeCode, route);
  return {
    calls, requests, callbacks, logs, env,
    run: (id = CANDIDATE, deadlineAt = now + 270_000) => helper.exports.runPortfolioDraftWithContinuation(id, { deadlineAt }),
    advance: ms => { now += ms; },
    post: (body = { candidateId: CANDIDATE }, authorization = `Bearer ${env.CRON_SECRET}`) => route.exports.POST(new Request(
      "https://caller-controlled.invalid/api/internal/portfolio-draft/continue", {
        method: "POST", headers: authorization == null ? {} : { authorization, Origin: "https://untrusted.invalid", Host: "untrusted.invalid" },
        body: typeof body === "string" ? body : JSON.stringify(body),
      })),
  };
}

test("one checkpoint dispatches its exact candidate and waits only for the next invocation's 202 headers", async () => {
  const saved = checkpoint({ candidateId: OTHER });
  const h = harness({ results: [saved], fetcher: async () => ({ status: 202,
    json() { assert.fail("continuation must not read or await execution results"); },
  }) });
  assert.equal(await h.run(), saved);
  assert.equal(h.calls.length, 1);
  assert.equal(h.requests.length, 1);
  const { url, options } = h.requests[0];
  assert.equal(url, "https://current-deployment.vercel.app/api/internal/portfolio-draft/continue");
  assert.equal(options.method, "POST");
  assert.equal(options.headers.Authorization, "Bearer test-private-secret");
  assert.deepEqual(JSON.parse(options.body), { candidateId: OTHER });
  assert.equal(options.redirect, "error");
  assert.equal(options.cache, "no-store");
  assert.equal(options.signal.aborted, false);
  assert.equal(h.logs.length, 0);
});

test("completed, failed, unclaimed and continuation-cap results never create another invocation", async () => {
  for (const result of [null, { stage: "draft_completed", status: "review_required" },
    { stage: "design_completed", claimLost: true },
    { status: "draft_waiting", reason: "GEMINI_BUDGET_EXCEEDED" },
    { status: "draft_waiting", reason: "GEMINI_DISABLED" },
    checkpoint({ stage: "draft_waiting", reason: "PORTFOLIO_DRAFT_CONTINUATION_LIMIT" }),
  ]) {
    const h = harness({ results: [result] });
    assert.equal(await h.run(), result);
    assert.equal(h.calls.length, 1);
    assert.equal(h.requests.length, 0);
  }
  const denial = new Error("worker budget gate denied");
  const h = harness({ worker: async () => { throw denial; } });
  await assert.rejects(h.run(), error => error === denial);
  assert.equal(h.requests.length, 0);
});

test("lost acknowledgements keep the saved checkpoint available for cron without leaking diagnostics", async () => {
  for (const failure of ["network", 200, 301, 401, 403, 500]) {
    const saved = checkpoint();
    const h = harness({ results: [saved], fetcher: async () => {
      if (failure === "network") throw new Error("private network message with test-private-secret and customer path");
      return { status: failure };
    } });
    assert.equal(await h.run(), saved);
    assert.equal(h.calls.length, 1);
    assert.equal(h.requests.length, 1);
    assert.equal(h.logs.length, 1);
    assert.match(h.logs[0], /queued.*cron/);
    assert.doesNotMatch(h.logs[0], /test-private-secret|customer|current-deployment|private network/);
  }
});

test("dispatch uses server-configured origins and optional deployment protection credentials only", async () => {
  const h = harness({ env: { NODE_ENV: "production", VERCEL_URL: "preview-self.vercel.app",
    NEXT_PUBLIC_SITE_URL: "https://production.example.test", CRON_SECRET: "fixture-secret",
    VERCEL_AUTOMATION_BYPASS_SECRET: "fixture-bypass" }, requestHeaders: {
    "x-vercel-oidc-token": "runtime-oidc-fixture", cookie: "private-cookie", authorization: "Bearer caller-secret",
  } });
  assert.equal((await h.post()).status, 202);
  assert.equal(h.calls.length, 0);
  await h.callbacks.shift()();
  assert.equal(h.requests[0].url, "https://preview-self.vercel.app/api/internal/portfolio-draft/continue");
  assert.equal(h.requests[0].options.headers["x-vercel-protection-bypass"], "fixture-bypass");
  assert.equal(h.requests[0].options.headers["x-vercel-trusted-oidc-idp-token"], "runtime-oidc-fixture");
  assert.equal(h.requests[0].options.headers.Authorization, "Bearer fixture-secret");
  assert.equal(Object.hasOwn(h.requests[0].options.headers, "Cookie"), false);
  const fallback = harness({ env: { NODE_ENV: "production", NEXT_PUBLIC_SITE_URL: "https://configured.example.test/", CRON_SECRET: "fixture" },
    requestHeaders: { "x-vercel-oidc-token": "never-forward-to-fallback" } });
  await fallback.run();
  assert.equal(fallback.requests[0].url, "https://configured.example.test/api/internal/portfolio-draft/continue");
  assert.equal(Object.hasOwn(fallback.requests[0].options.headers, "x-vercel-trusted-oidc-idp-token"), false);
});

test("invalid or missing origins, missing secrets and elapsed deadlines fail closed without losing a checkpoint", async () => {
  for (const env of [
    { CRON_SECRET: "fixture" },
    { VERCEL_URL: "deployment.vercel.app" },
    { NEXT_PUBLIC_SITE_URL: "http://remote.example.test", CRON_SECRET: "fixture" },
    { NEXT_PUBLIC_SITE_URL: "https://user:pass@example.test", CRON_SECRET: "fixture" },
    { NEXT_PUBLIC_SITE_URL: "https://example.test/path", CRON_SECRET: "fixture" },
    { NEXT_PUBLIC_SITE_URL: "https://example.test?target=bad", CRON_SECRET: "fixture" },
    { NEXT_PUBLIC_SITE_URL: "https://example.test#secret", CRON_SECRET: "fixture" },
    { NEXT_PUBLIC_SITE_URL: "http://localhost:3000", CRON_SECRET: "fixture" },
  ]) {
    const saved = checkpoint();
    const h = harness({ results: [saved], env: { NODE_ENV: "production", ...env } });
    assert.equal(await h.run(), saved);
    assert.equal(h.requests.length, 0);
    assert.equal(h.logs.length, 1);
  }
  const h = harness();
  await h.run(CANDIDATE, START);
  assert.equal(h.requests.length, 0);
});

test("explicit development loopback configuration is supported without inferring a caller origin", async () => {
  for (const origin of ["http://localhost:3000", "http://127.0.0.1:3000", "http://[::1]:3000"]) {
    const h = harness({ env: { NODE_ENV: "development", NEXT_PUBLIC_SITE_URL: origin, CRON_SECRET: "fixture" } });
    await h.run();
    assert.equal(h.requests[0].url, `${origin}/api/internal/portfolio-draft/continue`);
  }
});

test("the internal route rejects missing or incorrect secrets before parsing or scheduling work", async () => {
  for (const authorization of [null, "", "fixture", "Basic fixture", "Bearer wrong", "Bearer test-private-secreu"]) {
    const h = harness();
    const response = await h.post("malformed json", authorization);
    assert.equal(response.status, 401);
    assert.equal(h.callbacks.length, 0);
    assert.equal(h.calls.length, 0);
  }
  const missing = harness({ env: {} });
  assert.equal((await missing.post()).status, 401);
  assert.equal(missing.callbacks.length, 0);
});

test("the internal request accepts only one UUID candidate binding and no callback URL or credentials", async () => {
  for (const body of ["{", null, [], {}, { candidateId: "not-a-uuid" }, { candidateId: 9 },
    { candidateId: CANDIDATE, url: "https://attacker.invalid" }, { candidateId: CANDIDATE, deadlineAt: START },
    { candidateId: CANDIDATE, secret: "override" }, { candidateId: CANDIDATE, extra: null }]) {
    const h = harness();
    const response = await h.post(body);
    assert.equal(response.status, 400);
    assert.equal(h.callbacks.length, 0);
    assert.equal(h.calls.length, 0);
  }
});

test("the internal route returns 202 before running one attempt with a fresh finalization reserve", async () => {
  const h = harness({ results: [{ status: "review_required", stage: "draft_completed" }] });
  const response = await h.post();
  assert.equal(response.status, 202);
  assert.deepEqual(await response.json(), { accepted: true });
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.equal(h.calls.length, 0);
  assert.equal(h.callbacks.length, 1);
  h.advance(2_000);
  await h.callbacks.shift()();
  assert.deepEqual(h.calls, [{ candidateId: CANDIDATE, deadlineAt: START + 270_000 }]);
  assert.equal(h.requests.length, 0);
});

test("successive checkpoint acknowledgements create fresh attempts until completion or the existing cap", async () => {
  for (const terminal of [
    { candidateId: CANDIDATE, status: "review_required", stage: "draft_completed" },
    checkpoint({ stage: "draft_waiting", reason: "PORTFOLIO_DRAFT_CONTINUATION_LIMIT" }),
  ]) {
    const results = [checkpoint(), checkpoint(), terminal];
    let h;
    h = harness({ results, fetcher: async (_url, options) => h.post(JSON.parse(options.body), options.headers.Authorization) });
    await h.run();
    assert.equal(h.calls.length, 1);
    assert.equal(h.callbacks.length, 1);
    await h.callbacks.shift()();
    assert.equal(h.calls.length, 2);
    assert.equal(h.callbacks.length, 1);
    await h.callbacks.shift()();
    assert.equal(h.calls.length, 3);
    assert.equal(h.callbacks.length, 0);
    assert.equal(h.requests.length, 2);
  }
});

test("a budget denial in the next attempt stops further dispatch", async () => {
  let runs = 0;
  let h;
  h = harness({ worker: async () => {
    runs += 1;
    return runs === 1 ? checkpoint() : { status: "draft_waiting", reason: "GEMINI_BUDGET_EXCEEDED" };
  }, fetcher: async (_url, options) => h.post(JSON.parse(options.body), options.headers.Authorization) });
  await h.run();
  await h.callbacks.shift()();
  assert.equal(runs, 2);
  assert.equal(h.requests.length, 1);
  assert.equal(h.callbacks.length, 0);
});
