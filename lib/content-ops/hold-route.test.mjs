import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { appendStatusChange } from "./status-history.ts";

const source = readFileSync(new URL("../../app/api/admin/content/[id]/route.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const errorMessage = "보류 사유를 적어 주세요. 나중에 왜 멈췄는지 알 수 있어야 합니다.";
const initialHistory = [{ status: "review_required", at: "2026-11-22T00:00:00.000Z", by: "automation" }];

function fixture(overrides = {}, { readError = null } = {}) {
  let item = structuredClone({
    id: "held-item",
    title: "검토할 포트폴리오",
    format: "portfolio",
    status: "review_required",
    review_note: null,
    updated_at: "2026-11-22T00:00:00.000Z",
    metadata: { statusHistory: initialHistory, generated: { bodyHtml: "<p>기존 원고</p>" } },
    ...overrides,
  });
  const updates = [];
  const db = {
    from(table) {
      assert.equal(table, "content_work_items");
      let patch;
      const query = {
        select() { return query; },
        eq() { return query; },
        update(value) { patch = JSON.parse(JSON.stringify(value)); return query; },
        async single() {
          if (!patch) return { data: readError ? null : structuredClone(item), error: readError };
          updates.push(patch);
          item = { ...item, ...patch };
          return { data: structuredClone(item), error: null };
        },
        maybeSingle() { return query.single(); },
      };
      return query;
    },
  };
  const dependencies = {
    "next/server": { NextResponse: Response },
    "@/lib/content-ops/data": { authenticatedAdmin: async () => ({ email: "admin@example.test" }), contentAdmin: () => db },
    "@/lib/content-ops/status-history": { appendStatusChange },
    "@/lib/portfolio/production-image-projection": { hasProductionPortfolioImageSelection: () => true },
    "@/lib/portfolio/production-publication": { readVerifiedProductionPublicationIssues: async () => [] },
    "@/lib/content-ops/editorial-policy": { editorialPublicationIssues: () => [] },
  };
  // Unrelated action modules stay inert; only the real PATCH and history logic run.
  const parsed = ts.createSourceFile("route.ts", source, ts.ScriptTarget.Latest, true);
  for (const statement of parsed.statements) {
    if (ts.isImportDeclaration(statement)) dependencies[statement.moduleSpecifier.text] ??= {};
  }
  const exports = {};
  vm.runInNewContext(compiled, {
    exports, Date, Error, Request, Response, URL,
    require(name) {
      assert.ok(Object.hasOwn(dependencies, name), `Unexpected import: ${name}`);
      return dependencies[name];
    },
  });
  return {
    updates,
    get item() { return item; },
    patch(body) {
      return exports.PATCH(new Request("https://example.test/api/admin/content/held-item", {
        method: "PATCH", body: JSON.stringify(body),
      }), { params: Promise.resolve({ id: item.id }) });
    },
  };
}

test("manual hold rejects missing, empty, whitespace, and non-string reasons without writing", async () => {
  for (const note of [undefined, "", " \t\n　", null, 42]) {
    const h = fixture();
    const response = await h.patch({ status: "on_hold", review_note: note });
    assert.equal(response.status, 400, `note: ${JSON.stringify(note)}`);
    assert.deepEqual(await response.json(), { error: errorMessage });
    assert.equal(h.updates.length, 0);
    assert.equal(h.item.status, "review_required");
    assert.deepEqual(h.item.metadata.statusHistory, initialHistory);
  }
});

test("manual hold does not treat a whitespace saved note or empty validation issues as a reason", async () => {
  const h = fixture({ review_note: " \t　", metadata: { validation: { issues: [] } } });
  const response = await h.patch({ status: "on_hold", review_note: "" });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: errorMessage });
  assert.equal(h.updates.length, 0);
});

test("a supplied reason allows hold while preserving metadata and appending status history", async () => {
  const h = fixture();
  const response = await h.patch({ status: "on_hold", review_note: "재검" });
  assert.equal(response.status, 200);
  assert.equal(h.item.status, "on_hold");
  assert.equal(h.item.review_note, "재검");
  assert.deepEqual(h.item.metadata.generated, { bodyHtml: "<p>기존 원고</p>" });
  assert.deepEqual(h.item.metadata.statusHistory[0], initialHistory[0]);
  assert.equal(h.item.metadata.statusHistory.length, 2);
  assert.equal(h.item.metadata.statusHistory[1].status, "on_hold");
  assert.equal(h.item.metadata.statusHistory[1].by, "admin@example.test");
});

test("the API accepts a nonblank single character without adding the UI length rule", async () => {
  const h = fixture();
  const response = await h.patch({ status: "on_hold", review_note: "보" });
  assert.equal(response.status, 200);
  assert.equal(h.item.review_note, "보");
});

test("an existing reason permits blank or omitted input without erasing the stored reason", async () => {
  for (const note of [undefined, "", " \n\t"]) {
    const h = fixture({ review_note: "기존 이미지 재검토" });
    const response = await h.patch({ status: "on_hold", review_note: note });
    assert.equal(response.status, 200);
    assert.equal(h.item.status, "on_hold");
    assert.equal(h.item.review_note, "기존 이미지 재검토");
  }
});

test("validation issues permit an empty reason and remain visible in saved metadata", async () => {
  const metadata = { validation: { issues: ["표지 이미지 재검토"], checkedAt: "2026-11-22" }, statusHistory: initialHistory };
  const h = fixture({ metadata });
  const response = await h.patch({ status: "on_hold", review_note: "" });
  assert.equal(response.status, 200);
  assert.equal(h.item.status, "on_hold");
  assert.deepEqual(h.item.metadata.validation, metadata.validation);
  assert.deepEqual(h.item.metadata.statusHistory[0], initialHistory[0]);
});

test("clear_hold releases a legacy reasonless hold and retains its existing history", async () => {
  const metadata = {
    statusHistory: [...initialHistory, { status: "on_hold", at: "2026-11-22T01:00:00.000Z", by: "admin" }],
    mockupOnlyRestoreState: { status: "on_hold" },
  };
  const h = fixture({ status: "on_hold", metadata });
  const response = await h.patch({ action: "clear_hold" });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).holdCleared, true);
  assert.equal(h.item.status, "review_required");
  assert.equal(h.item.review_note, null);
  assert.equal(h.item.metadata.mockupOnlyRestoreState, null);
  assert.deepEqual(h.item.metadata.statusHistory.slice(0, 2), metadata.statusHistory);
  assert.equal(h.item.metadata.statusHistory.at(-1).status, "review_required");
});

test("approval remains possible without a reason for both review items and legacy holds", async () => {
  for (const status of ["review_required", "on_hold"]) {
    const h = fixture({ status });
    const response = await h.patch({ status: "approved", review_note: "" });
    assert.equal(response.status, 200);
    assert.equal(h.item.status, "approved");
    assert.equal(h.item.metadata.statusHistory.at(-1).status, "approved");
  }
});

test("a failed hold-reason lookup returns the read error without writing", async () => {
  const h = fixture({}, { readError: { message: "reason lookup failed" } });
  const response = await h.patch({ status: "on_hold", review_note: "" });
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: "reason lookup failed" });
  assert.equal(h.updates.length, 0);
});
