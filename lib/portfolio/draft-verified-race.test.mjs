import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import * as checkpoint from "./checkpoint.ts";
import * as draftBudget from "./draft-budget.ts";
import * as draftState from "./draft-state.ts";
import * as draftEligibility from "./draft-eligibility.ts";
import { canonicalHash } from "./production-session.ts";

const compiled = ts.transpileModule(readFileSync(new URL("./job-runner.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const NOW = "2026-12-01T00:00:00.000Z";
const clone = (value) => JSON.parse(JSON.stringify(value));

// These tests exercise authorization and competing writes. Receipt validation
// and the full image-only activation-to-draft flow are covered separately.
function harness({ payload, existingJob = true, beforeClaim, duringDraft, beforeWorkSave } = {}) {
  const assets = Array.from({ length: 5 }, (_, index) => ({
    kind: index === 0 ? "thumbnail" : "body_image", bucket: "portfolio-rendered",
    path: `${index}.png`, url: `/confirmed-${index}.png`, caption: `목업 ${index}`,
    slideIndexes: [index],
  }));
  const item = { id: "work-a", format: "portfolio", status: "draft_waiting", updated_at: NOW,
    metadata: { candidateId: "candidate-a", portfolioImageSet: { activeSetId: "set-a" },
      portfolioAssets: assets, portfolioMockup: { imageSetId: "set-a" } },
  };
  const job = { id: "draft-a", work_item_id: item.id, candidate_id: "candidate-a", job_type: "draft",
    status: payload ? "queued" : "on_hold", attempts: 1, max_attempts: 3, updated_at: NOW,
    created_at: NOW, result: { keep: "held result" }, payload: payload || { keep: "old payload" },
  };
  const rows = { content_work_items: [item], content_jobs: existingJob ? [job] : [],
    portfolio_candidates: [{ id: "candidate-a", metadata: {}, updated_at: NOW }],
  };
  const calls = { proof: 0, draft: 0, budget: 0 };
  const writes = [];
  class Query {
    constructor(table) { this.table = table; this.filters = []; }
    select() { return this; }
    update(values) { this.values = values; return this; }
    insert(values) { this.inserted = values; return this; }
    eq(key, value) { this.filters.push((row) => row[key] === value); return this; }
    neq(key, value) { this.filters.push((row) => row[key] !== value); return this; }
    in(key, values) { this.filters.push((row) => values.includes(row[key])); return this; }
    lt(key, value) { this.filters.push((row) => row[key] != null && row[key] < value); return this; }
    contains(key, values) {
      this.filters.push((row) => Object.entries(values).every(([name, value]) =>
        JSON.stringify(row[key]?.[name]) === JSON.stringify(value)));
      return this;
    }
    or() { return this; }
    order() { return this; }
    limit() { return this; }
    single() { this.singleRow = true; return this; }
    maybeSingle() { this.singleRow = true; return this; }
    then(resolve, reject) {
      return (async () => {
        if (this.table === "content_work_items" && this.values?.status === "creating") beforeClaim?.(item);
        if (this.table === "content_work_items" && this.values?.metadata?.portfolioStage === "draft_completed") beforeWorkSave?.(item, job);
        let matched = rows[this.table].filter((row) => this.filters.every((filter) => filter(row)));
        if (this.values) {
          matched.forEach((row) => Object.assign(row, clone(this.values)));
          writes.push({ table: this.table, values: clone(this.values), matched: matched.length });
        }
        if (this.inserted) {
          matched = [clone(this.inserted)];
          rows[this.table].push(...matched);
          writes.push({ table: this.table, inserted: true, matched: 1 });
        }
        return { data: clone(this.singleRow ? matched[0] || null : matched), error: null };
      })().then(resolve, reject);
    }
  }
  const modules = {
    "node:crypto": { createHash },
    "@/lib/content-ops/data": { contentAdmin: () => ({ from: (table) => new Query(table) }) },
    "./restart-control": { assertPortfolioRestartApproved: async () => {} },
    "./draft-state": draftState, "./draft-budget": draftBudget, "./checkpoint": checkpoint,
    "./draft-eligibility.ts": draftEligibility,
    "./production-session.ts": { canonicalHash },
    "@/lib/content-ops/portfolio-rules": { PORTFOLIO_RULE_VERSION: "test-rule" },
    "./production-image-projection.ts": { assertLegacyPortfolioImageWriteAllowed: () => assert.fail("verified images must use their proof path") },
    "./production-publication.ts": { readVerifiedProductionImageProof: async () => {
      calls.proof += 1;
      return { set: { setId: "set-a", sourceHash: "verified-source", assets } };
    } },
    "@/lib/gemini/protection": { geminiRuntimeStatus: () => ({ enabled: true }) },
    "@/lib/gemini/automation": { runBudgetedGeminiAutomation: async (_options, work) => {
      calls.budget += 1;
      return work();
    } },
    "./draft": { createPortfolioDraft: async () => {
      calls.draft += 1;
      duringDraft?.(item);
      return { draft: { title: "원고", summary: "요약", bodyHtml: "<p>작성한 본문</p>" }, validation: { issues: [] } };
    } },
    "../content-ops/style-revision-rules": { createStyleRevisionStamp: () => ({}) },
  };
  const context = { exports: {}, require: (id) => modules[id] || {}, Date, Error, console };
  vm.runInNewContext(compiled, context);
  return { item, job, rows, calls, writes,
    retry: () => context.exports.retryPortfolioDraft(item.id),
    run: () => context.exports.processNextPortfolioDraft("candidate-a"),
  };
}

test("queued jobs require a manual request tied to the current confirmed set before any proof or AI call", async () => {
  for (const payload of [{}, { recoverStoredMockup: true }, { portfolioImageSetId: "set-a" },
    { recoverStoredMockup: true, portfolioImageSetId: "older-set" }]) {
    const h = harness({ payload });
    const before = clone(h.rows);
    assert.equal(await h.run(), null);
    assert.deepEqual(h.rows, before);
    assert.deepEqual(h.calls, { proof: 0, draft: 0, budget: 0 });
    assert.equal(h.writes.some((write) => write.matched > 0), false);
  }
  const h = harness({ payload: { recoverStoredMockup: true, portfolioImageSetId: "set-a" } });
  assert.equal((await h.run()).stage, "draft_completed");
  assert.equal(h.calls.draft, 1);
  assert.equal(h.calls.budget, 1);
  assert.equal(h.item.status, "review_required");
});

test("retry loses its work-item claim to publication or a newer image set before resetting or inserting jobs", async () => {
  for (const existingJob of [false, true]) {
    for (const change of ["publication", "images"]) {
      let competingItem;
      const h = harness({ existingJob, beforeClaim(item) {
        if (change === "publication") item.status = "published";
        else {
          item.metadata.portfolioImageSet.activeSetId = "newer-set";
          item.metadata.portfolioAssets[0].url = "/newer-thumbnail.png";
          item.updated_at = "2026-12-01T00:00:01.000Z";
        }
        competingItem = clone(item);
      } });
      const jobsBefore = clone(h.rows.content_jobs);
      await assert.rejects(h.retry(), (error) => error.name === "PortfolioRebuildConflict");
      assert.deepEqual(h.item, competingItem);
      assert.deepEqual(h.rows.content_jobs, jobsBefore);
      assert.equal(h.writes.some((write) => write.matched > 0), false);
      assert.equal(h.calls.proof, 1);
      assert.equal(h.calls.budget, 0);
      assert.equal(h.calls.draft, 0);
    }
  }
});

test("a draft cannot commit generated text after publication or an image selection change during AI work", async () => {
  for (const change of ["publication", "images"]) {
    let competingItem;
    const h = harness({ payload: { recoverStoredMockup: true, portfolioImageSetId: "set-a" },
      duringDraft(item) {
        if (change === "publication") item.status = "published";
        else item.metadata.portfolioImageSet.activeSetId = "newer-set";
        item.updated_at = "2026-12-01T00:00:01.000Z";
        competingItem = clone(item);
      },
    });
    assert.equal((await h.run()).claimLost, true);
    assert.deepEqual(h.item, competingItem);
    assert.equal(Object.hasOwn(h.item.metadata, "generated"), false);
    assert.equal(h.job.status, "running");
    assert.equal(h.writes.some((write) => write.table === "content_work_items" && write.matched > 0), false);
  }
});

test("a completed draft losing the final work-item save records failure only on its own completed job", async () => {
  for (const replaceJob of [false, true]) {
    let competingItem;
    let competingJob;
    const h = harness({ payload: { recoverStoredMockup: true, portfolioImageSetId: "set-a" },
      beforeWorkSave(item, job) {
        assert.equal(job.status, "completed", "the race must occur after job completion");
        item.status = "published";
        item.updated_at = "2026-12-02T01:00:00.000Z";
        item.metadata.portfolioImageSet.activeSetId = "newer-set";
        competingItem = clone(item);
        if (replaceJob) {
          Object.assign(job, { status: "queued", completed_at: null,
            error_message: "new execution owns this row", last_error_code: null });
          competingJob = clone(job);
        }
      },
    });
    assert.equal((await h.run()).claimLost, true);
    assert.deepEqual(h.item, competingItem);
    assert.equal(Object.hasOwn(h.item.metadata, "generated"), false);
    assert.equal(h.writes.some(write => write.table === "content_work_items" && write.matched > 0), false);
    assert.equal(h.calls.draft, 1);
    if (replaceJob) assert.deepEqual(h.job, competingJob, "a newer job must not receive the old execution's error");
    else {
      assert.equal(h.job.status, "completed");
      assert.equal(h.job.last_error_code, "PORTFOLIO_DRAFT_CLAIM_LOST");
      assert.match(h.job.error_message, /다른 변경.*본문 결과 저장.*중단/);
    }
    const marker = h.writes.find(write => write.values?.last_error_code === "PORTFOLIO_DRAFT_CLAIM_LOST");
    assert.ok(marker);
    assert.equal(marker.matched, replaceJob ? 0 : 1);
  }
});
