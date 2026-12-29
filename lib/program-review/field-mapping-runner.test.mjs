import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as mapping from "./field-mapping.ts";
import * as fieldVerdict from "./field-verdict.ts";

class Blocked extends Error { constructor() { super("blocked"); this.code = "GEMINI_BUDGET_EXCEEDED"; } }

class ProfilesError extends Error { constructor(code) { super("x"); this.code = code; } }
function load() {
  const compiled = ts.transpileModule(readFileSync(new URL("./field-mapping-runner.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  const dependencies = {
    "../supabase/admin": { createAdminClient() { assert.fail("tests pass their own admin"); } },
    "../gemini/client": { generateGeminiText() { assert.fail("tests must never call Gemini"); } },
    "../gemini/json": { parseGeminiJson: (text) => JSON.parse(text) },
    "../gemini/automation": {
      automationBudgetStatus() { assert.fail("tests pass their own budget"); },
      GEMINI_AUTOMATION_MODEL: "test-model", GeminiAutomationBlocked: Blocked,
      runBudgetedGeminiAutomation() { assert.fail("tests pass their own gate"); },
    },
    "./profiles-run": { loadMatchProfilesSnapshot() { assert.fail("tests pass their own profiles"); }, MatchProfilesError: ProfilesError },
    "./field-mapping": mapping,
    "./field-verdict": fieldVerdict,
  };
  vm.runInNewContext(compiled, {
    exports, require(name) { assert.ok(name in dependencies, `Unexpected import ${name}`); return dependencies[name]; },
    Error, Map, Set, Date, JSON, Math, Number, String, Array, Infinity, structuredClone,
    fetch() { assert.fail("no network"); },
  });
  return exports;
}
const runner = load();

const NOW = Date.parse("2026-12-28T01:00:00Z");
const DAY = 86400_000;

/** 표 두 개(요건·옮긴 분야)만 흉내 낸다. 받은 조회 조건을 기록해 둔다. */
function fakeAdmin({ programs = [], stored = [] } = {}) {
  const saved = [], filters = [];
  const rows = { openchat_field_mappings: stored.map((row) => ({ ...row })) };
  const admin = {
    saved, filters, rows,
    from(table) {
      const query = { table, conditions: [], from: 0, to: Infinity };
      const chain = {
        select(fields) { query.fields = fields; return chain; },
        eq(key, value) { query.conditions.push(["eq", key, value]); return chain; },
        gte(key, value) { query.conditions.push(["gte", key, value]); return chain; },
        order() { return chain; },
        range(from, to) { query.from = from; query.to = to; filters.push(query); return Promise.resolve(answer()); },
        upsert(input, options) {
          assert.equal(table, "openchat_field_mappings");
          assert.equal(options.onConflict, "subject_kind,subject_id");
          const list = rows.openchat_field_mappings;
          for (const row of Array.isArray(input) ? input : [input]) {
            const at = list.findIndex((r) => r.subject_kind === row.subject_kind && r.subject_id === row.subject_id);
            if (at >= 0 && options.ignoreDuplicates) continue;
            saved.push(row);
            if (at >= 0) list[at] = row; else list.push(row);
          }
          return Promise.resolve({ error: null });
        },
        update(row) {
          assert.equal(table, "openchat_field_mappings");
          const where = {};
          const update = {
            eq(key, value) { where[key] = value; return update; },
            or(expression) {
              const match = /^status\.eq\.failed,input_hash\.neq\.([0-9a-f]{64})$/.exec(expression);
              assert.ok(match, expression);
              const list = rows.openchat_field_mappings;
              const at = list.findIndex((r) => r.subject_kind === where.subject_kind && r.subject_id === where.subject_id
                && (r.status === "failed" || r.input_hash !== match[1]));
              if (at >= 0) { list[at] = row; saved.push(row); }
              return Promise.resolve({ error: null });
            },
          };
          return update;
        },
      };
      function answer() {
        if (table === "openchat_field_mappings") return { data: rows.openchat_field_mappings.slice(query.from, query.to + 1), error: null };
        assert.equal(table, "openchat_program_requirements");
        assert.match(query.fields, /requirements->support_fields/);
        assert.match(query.fields, /openchat_programs!inner/);
        return { data: programs.slice(query.from, query.to + 1), error: null };
      }
      return chain;
    },
  };
  return admin;
}

function program(id, { fields = [], industries = null, title = `공고 ${id}`, deadline = null, status = "review_required" } = {}) {
  return { program_id: id, support_fields: fields, industries_included: industries,
    openchat_programs: { title, deadline_at: deadline, created_at: new Date(NOW - DAY).toISOString(), status } };
}

/** 받은 지시문의 문구 번호마다 정해 둔 답을 돌려준다. */
function answering(pick = () => ({ industry: ["mfg.machinery"], support: [], roots: [] })) {
  const prompts = [];
  return {
    prompts,
    async ask(prompt) {
      prompts.push(prompt);
      const refs = [...prompt.matchAll(/^- \[(s\d+#\d+)\]/gm)].map((match) => match[1]);
      return { finishReason: "STOP", text: JSON.stringify({ results: refs.map((ref) => ({ ref, ...pick(ref, prompt) })) }) };
    },
  };
}

const gate = (calls) => async (_tokens, work) => { calls.push(_tokens); return work(); };
const budget = (remainingDailyCalls, enabled = true, monthly = {}) => async () => ({ enabled, remainingDailyCalls,
  remainingMonthlyCalls: monthly.calls ?? 400, remainingMonthlyCostUsd: monthly.cost ?? 15 });

test("회사부터, 공고는 마감이 가까운 것부터 옮기고 대상마다 한 줄로 저장한다", async () => {
  const admin = fakeAdmin({ programs: [
    program("p-late", { fields: ["로봇"], deadline: new Date(NOW + 20 * DAY).toISOString() }),
    program("p-soon", { fields: ["식품"], deadline: new Date(NOW + 2 * DAY).toISOString() }),
  ] });
  const ai = answering();
  const calls = [];
  const summary = await runner.runFieldMappingTask({ admin, now: () => NOW, ask: ai.ask, gate: gate(calls), budget: budget(40),
    profiles: async () => [{ targetKind: "customer", targetId: "c1:e1", industries: ["건축설계"], itemFields: ["인테리어"], itemNotFields: ["반도체"] }] });
  assert.equal(summary.calls, 1);
  assert.equal(summary.mapped, 3);
  assert.equal(summary.remaining, 0);
  // 한 번에 묶여 갔고, 회사 → 마감 가까운 공고 → 먼 공고 순서다
  const order = [...ai.prompts[0].matchAll(/^## (공고|회사) (s\d+)/gm)].map((match) => match[2]);
  assert.deepEqual(order, ["s0", "s1", "s2"]);
  assert.match(ai.prompts[0], /## 회사 s0[\s\S]*건축설계[\s\S]*## 공고 s1 — 제목: 공고 p-soon[\s\S]*## 공고 s2 — 제목: 공고 p-late/);
  const company = admin.saved.find((row) => row.subject_kind === "customer");
  assert.equal(company.subject_id, "c1:e1");
  assert.equal(company.status, "mapped");
  assert.deepEqual(company.mapping.phrases.map((p) => p.source), ["industries", "item_fields", "item_not_fields"]);
  assert.equal(company.tree_version, mapping.FIELD_TREE_VERSION);
  assert.match(company.input_hash, /^[0-9a-f]{64}$/);
  assert.ok(admin.saved.every((row) => row.mapped_at && row.model === "test-model"));
  // 60일 창은 DB 에서 거른다
  const programQuery = admin.filters.find((query) => query.table === "openchat_program_requirements");
  assert.deepEqual(programQuery.conditions[0], ["eq", "status", "extracted"]);
  assert.equal(programQuery.conditions[1][1], "openchat_programs.created_at");
});

test("같은 값으로 옮겨 둔 대상은 다시 부르지 않고, 마감이 지난 공고는 옮기지 않는다", async () => {
  const done = program("p-done", { fields: ["로봇"] });
  const hash = mapping.fieldMappingInputHash({ key: "x", kind: "program", title: "공고 p-done",
    phrases: [{ text: "로봇", source: "support_fields" }] });
  const admin = fakeAdmin({
    programs: [done, program("p-gone", { fields: ["식품"], deadline: new Date(NOW - DAY).toISOString() })],
    stored: [{ subject_kind: "program", subject_id: "p-done", input_hash: hash, status: "mapped", attempts: 1, updated_at: new Date(NOW - DAY).toISOString() }],
  });
  const ai = answering();
  const summary = await runner.runFieldMappingTask({ admin, now: () => NOW, ask: ai.ask, gate: gate([]), budget: budget(40), profiles: async () => [] });
  assert.equal(summary.subjects, 1);
  assert.equal(summary.pending, 0);
  assert.equal(ai.prompts.length, 0);
  assert.equal(admin.saved.length, 0);
});

test("문구가 없는 대상은 부르지 않고 '옮겼는데 비었다' 로 적는다", async () => {
  const admin = fakeAdmin({ programs: [program("p-empty", { fields: [], industries: null })] });
  const ai = answering();
  const summary = await runner.runFieldMappingTask({ admin, now: () => NOW, ask: ai.ask, gate: gate([]),
    budget: async () => assert.fail("부를 것이 없으면 예산도 보지 않는다"), profiles: async () => [] });
  assert.equal(summary.empty, 1);
  assert.equal(ai.prompts.length, 0);
  assert.equal(admin.saved[0].status, "mapped");
  assert.equal(admin.saved[0].mapping.phrases.length, 0);
  assert.equal(admin.saved[0].model, null);
});

test("다른 일 몫을 남긴다 — 그날 남은 횟수가 여유분 이하면 부르지 않고, 한 번에 정한 횟수까지만 부른다", async () => {
  const many = Array.from({ length: 130 }, (_, index) => program(`p${String(index).padStart(3, "0")}`, { fields: [`문구${index}`] }));
  const ai = answering();
  const skipped = await runner.runFieldMappingTask({ admin: fakeAdmin({ programs: many }), now: () => NOW, ask: ai.ask,
    gate: gate([]), budget: budget(runner.FIELD_MAPPING_DAILY_RESERVE), profiles: async () => [] });
  assert.equal(skipped.budgetSkipped, true);
  assert.equal(skipped.calls, 0);
  assert.equal(ai.prompts.length, 0);
  assert.equal(skipped.remaining, 130);

  const admin = fakeAdmin({ programs: many });
  const ran = await runner.runFieldMappingTask({ admin, now: () => NOW, ask: ai.ask, gate: gate([]), budget: budget(40), profiles: async () => [] });
  assert.equal(ran.calls, runner.FIELD_MAPPING_CALLS_PER_RUN);
  assert.equal(ran.mapped, 100);
  assert.equal(ran.remaining, 30);

  const off = await runner.runFieldMappingTask({ admin: fakeAdmin({ programs: many }), now: () => NOW, ask: ai.ask,
    gate: gate([]), budget: budget(40, false), profiles: async () => [] });
  assert.equal(off.budgetSkipped, true);
  assert.equal(off.calls, 0);
});

test("예산 관문이 막으면 그 자리에서 멈추고 실패로 적지 않는다", async () => {
  const admin = fakeAdmin({ programs: [program("p1", { fields: ["로봇"] })] });
  const summary = await runner.runFieldMappingTask({ admin, now: () => NOW, ask: answering().ask, budget: budget(40), profiles: async () => [],
    gate: async () => { throw new Blocked(); } });
  assert.equal(summary.budgetSkipped, true);
  assert.equal(summary.calls, 0);
  assert.equal(admin.saved.length, 0);
});

test("답이 끊기면 그 묶음을 실패로 적고, 하루 뒤 세 번까지만 다시 부른다", async () => {
  const admin = fakeAdmin({ programs: [program("p1", { fields: ["로봇", "식품"] })] });
  const cut = await runner.runFieldMappingTask({ admin, now: () => NOW, gate: gate([]), budget: budget(40), profiles: async () => [],
    ask: async () => ({ finishReason: "MAX_TOKENS", text: "{" }) });
  assert.equal(cut.failed, 1);
  const row = () => admin.rows.openchat_field_mappings[0];
  assert.equal(row().status, "failed");
  assert.equal(row().error, "FIELD_MAPPING_MAX_TOKENS");
  assert.equal(row().mapping, null);
  assert.equal(row().attempts, 1);

  // 같은 날 다시 돌면 부르지 않는다
  const sameDay = await runner.runFieldMappingTask({ admin, now: () => NOW + 3600_000, gate: gate([]), budget: budget(40), profiles: async () => [],
    ask: async () => assert.fail("같은 날 다시 부르지 않는다") });
  assert.equal(sameDay.pending, 0);

  // 하루 뒤에는 다시 부른다. 모양이 틀린 답도 실패이고 횟수를 쓴다.
  const later = NOW + 21 * 3600_000;
  await runner.runFieldMappingTask({ admin, now: () => later, gate: gate([]), budget: budget(40), profiles: async () => [],
    ask: async () => ({ finishReason: "STOP", text: JSON.stringify({ nope: [] }) }) });
  assert.equal(row().error, "FIELD_MAPPING_SHAPE");
  assert.equal(row().attempts, 2);

  row().attempts = 3;
  row().updated_at = new Date(later - 2 * DAY).toISOString();
  const gaveUp = await runner.runFieldMappingTask({ admin, now: () => later, gate: gate([]), budget: budget(40), profiles: async () => [],
    ask: async () => assert.fail("세 번 실패하면 더 부르지 않는다") });
  assert.equal(gaveUp.pending, 0);
});

test("문구가 빠진 대상만 실패다 — 같은 묶음의 다른 대상은 저장된다", async () => {
  const admin = fakeAdmin({ programs: [program("p1", { fields: ["로봇", "식품"] }), program("p2", { fields: ["드론"] })] });
  const ai = answering((ref) => ref === "s0#1" ? null : { industry: ["mfg.machinery"], support: [], roots: [] });
  const summary = await runner.runFieldMappingTask({ admin, now: () => NOW, gate: gate([]), budget: budget(40), profiles: async () => [],
    ask: async (prompt) => {
      const answer = await ai.ask(prompt);
      const body = JSON.parse(answer.text);
      body.results = body.results.filter((item) => item.ref !== "s0#1");
      return { ...answer, text: JSON.stringify(body) };
    } });
  assert.equal(summary.mapped, 1);
  assert.equal(summary.failed, 1);
  const byId = Object.fromEntries(admin.rows.openchat_field_mappings.map((row) => [row.subject_id, row]));
  assert.equal(byId.p1.status, "failed");
  assert.equal(byId.p1.error, "FIELD_MAPPING_MISSING_REF");
  assert.equal(byId.p2.status, "mapped");
});

test("한 번 실패했던 대상은 처음 부르는 대상 뒤에, 다섯 건씩 작게 묶어 부른다", async () => {
  const failedBefore = Array.from({ length: 7 }, (_, i) => program(`f${i}`, { fields: [`실패${i}`] }));
  const freshOnes = Array.from({ length: 3 }, (_, i) => program(`n${i}`, { fields: [`새${i}`] }));
  const stored = failedBefore.map((p) => ({ subject_kind: "program", subject_id: p.program_id, status: "failed", attempts: 1,
    updated_at: new Date(NOW - DAY).toISOString(),
    input_hash: mapping.fieldMappingInputHash({ key: "x", kind: "program", title: p.openchat_programs.title,
      phrases: [{ text: p.support_fields[0], source: "support_fields" }] }) }));
  const ai = answering();
  await runner.runFieldMappingTask({ admin: fakeAdmin({ programs: [...failedBefore, ...freshOnes], stored }), now: () => NOW,
    ask: ai.ask, gate: gate([]), budget: budget(40), profiles: async () => [] });
  assert.equal(ai.prompts.length, 3);
  assert.match(ai.prompts[0], /새0[\s\S]*새2/);
  assert.doesNotMatch(ai.prompts[0], /실패/);
  assert.equal([...ai.prompts[1].matchAll(/^## 공고/gm)].length, 5);
});

test("기다리면 풀리는 실패(분당 제한·서버 오류·원장 오류)는 적지 않고 그친다 — 횟수를 쓰지 않는다", async () => {
  for (const code of ["GEMINI_RATE_LIMIT", "GEMINI_SERVER_ERROR", "GEMINI_QUOTA_EXHAUSTED"]) {
    const admin = fakeAdmin({ programs: [program("p1", { fields: ["로봇"] })] });
    const summary = await runner.runFieldMappingTask({ admin, now: () => NOW, gate: gate([]), budget: budget(40), profiles: async () => [],
      ask: async () => { throw new runner.FieldMappingCallFailed(code); } });
    assert.equal(summary.deferred, true, code);
    assert.equal(summary.failed, 0);
    assert.equal(admin.saved.length, 0);
  }
  const admin = fakeAdmin({ programs: [program("p1", { fields: ["로봇"] })] });
  const ledger = await runner.runFieldMappingTask({ admin, now: () => NOW, budget: budget(40), profiles: async () => [], ask: answering().ask,
    gate: async () => { throw new Error("원장 기록 실패"); } });
  assert.equal(ledger.deferred, true);
  assert.equal(admin.saved.length, 0);
});

test("같은 묶음이면 또 날 실패(시간 초과·빈 답·요청 거부)는 횟수를 쓴다 — 날마다 맨 앞에서 몫을 버리지 않게", async () => {
  for (const code of ["GEMINI_TIMEOUT", "GEMINI_EMPTY_RESPONSE", "GEMINI_REQUEST_FAILED"]) {
    const admin = fakeAdmin({ programs: [program("p1", { fields: ["로봇"] })] });
    const summary = await runner.runFieldMappingTask({ admin, now: () => NOW, gate: gate([]), budget: budget(40), profiles: async () => [],
      ask: async () => { throw new runner.FieldMappingCallFailed(code); } });
    assert.equal(summary.failed, 1, code);
    assert.equal(admin.rows.openchat_field_mappings[0].error, code);
    assert.equal(admin.rows.openchat_field_mappings[0].attempts, 1);
  }
});

test("같은 값으로 이미 옮겨 둔 줄은 늦게 끝난 실패가 덮지 않는다", async () => {
  const p = program("p1", { fields: ["로봇"] });
  const hash = mapping.fieldMappingInputHash({ key: "x", kind: "program", title: "공고 p1", phrases: [{ text: "로봇", source: "support_fields" }] });
  const admin = fakeAdmin({ programs: [p] });
  // 이 실행이 대상을 고른 뒤, 겹쳐 돈 다른 실행이 먼저 성공해 저장했다
  const ask = async () => {
    admin.rows.openchat_field_mappings.push({ subject_kind: "program", subject_id: "p1", input_hash: hash, status: "mapped",
      mapping: { phrases: [] }, attempts: 1, updated_at: new Date(NOW).toISOString() });
    return { finishReason: "MAX_TOKENS", text: "" };
  };
  await runner.runFieldMappingTask({ admin, now: () => NOW, ask, gate: gate([]), budget: budget(40), profiles: async () => [] });
  assert.equal(admin.rows.openchat_field_mappings[0].status, "mapped");
});

test("한 달 남은 횟수·비용도 여유분을 남긴다", async () => {
  const many = [program("p1", { fields: ["로봇"] })];
  for (const monthly of [{ calls: runner.FIELD_MAPPING_MONTHLY_RESERVE }, { cost: runner.FIELD_MAPPING_MONTHLY_COST_RESERVE_USD }]) {
    const summary = await runner.runFieldMappingTask({ admin: fakeAdmin({ programs: many }), now: () => NOW, ask: answering().ask,
      gate: gate([]), budget: budget(40, true, monthly), profiles: async () => [] });
    assert.equal(summary.budgetSkipped, true);
    assert.equal(summary.calls, 0);
  }
});

test("제외된 공고는 마감이 가까워도 맨 뒤에 옮긴다", async () => {
  const admin = fakeAdmin({ programs: [
    program("p-excluded", { fields: ["가"], status: "excluded", deadline: new Date(NOW + DAY).toISOString() }),
    program("p-open", { fields: ["나"], deadline: new Date(NOW + 9 * DAY).toISOString() }),
  ] });
  const ai = answering();
  await runner.runFieldMappingTask({ admin, now: () => NOW, ask: ai.ask, gate: gate([]), budget: budget(40), profiles: async () => [] });
  assert.match(ai.prompts[0], /공고 p-open[\s\S]*공고 p-excluded/);
});

test("남은 시간이 모자라면 새로 부르지 않고, 부를 때는 늘 90초를 다 준다", async () => {
  let now = NOW;
  const timeouts = [];
  const many = Array.from({ length: 30 }, (_, i) => program(`p${i}`, { fields: [`문구${i}`] }));
  const ai = answering();
  const summary = await runner.runFieldMappingTask({ admin: fakeAdmin({ programs: many }), now: () => now, budget: budget(40),
    profiles: async () => [], gate: gate([]),
    ask: async (prompt, timeoutMs) => { timeouts.push(timeoutMs); now += 160_000; return ai.ask(prompt); } });
  assert.deepEqual(timeouts, [90_000]);
  assert.equal(summary.calls, 1);
  assert.equal(summary.stoppedForTime, true);
});

test("회사 프로필을 못 읽으면 공고만 옮기고, 못 읽은 까닭의 코드만 남긴다", async () => {
  const admin = fakeAdmin({ programs: [program("p-empty", { fields: [], industries: null })] });
  const ai = answering();
  const summary = await runner.runFieldMappingTask({ admin, now: () => NOW, ask: ai.ask, gate: gate([]),
    budget: async () => assert.fail("부를 것이 없다"), profiles: async () => { throw new ProfilesError("refresh_in_progress"); } });
  assert.equal(summary.profilesSkipped, true);
  assert.equal(summary.profilesError, "refresh_in_progress");
  assert.equal(summary.empty, 1);
  const other = await runner.runFieldMappingTask({ admin: fakeAdmin(), now: () => NOW, ask: ai.ask, gate: gate([]),
    budget: async () => assert.fail("부를 것이 없다"), profiles: async () => { throw new Error("boom"); } });
  assert.equal(other.profilesError, "unknown");
});
