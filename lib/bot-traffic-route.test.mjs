import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import * as crypto from "node:crypto";
import ts from "typescript";

function compile(file) {
  return ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
}

function evaluate(source, modules, env = {}) {
  const context = {
    exports: {},
    require(id) { assert.ok(Object.hasOwn(modules, id), id); return modules[id]; },
    process: { env }, Request, Response, URL,
  };
  vm.runInNewContext(source, context);
  return context.exports;
}

const authSource = compile("./report-agent-auth.ts");
const routeSource = compile("../app/api/admin/bot-traffic/route.ts");
// Entirely synthetic fixtures; no local or production credentials or clients are loaded.
const credential = "syntheticReportRouteFixture".repeat(3);
const adminEmail = "admin@fixture.example";

function harness({ configured = true, user = null } = {}) {
  const calls = { admin: 0, session: 0, getUser: 0, queries: [] };
  const auth = evaluate(authSource, { "node:crypto": crypto }, configured ? { GEO_REPORT_TOKEN: credential } : {});
  const route = evaluate(routeSource, {
    "next/server": { NextRequest: Request },
    "@/lib/auth": { isAdmin: (email) => email === adminEmail },
    "@/lib/bot-detection": { BOT_CATEGORY_LABEL: {} },
    "@/lib/bot-path-attribution": { attributeBotPath() { throw new Error("empty fixture has no paths"); } },
    "@/lib/citation-bots": { isCitationBot() { throw new Error("empty fixture has no bots"); } },
    "node:crypto": crypto,
    "@/lib/report-agent-auth": auth,
    "@/lib/supabase/admin": {
      createAdminClient() {
        calls.admin += 1;
        return {
          from(table) {
            assert.equal(table, "bot_traffic_logs");
            const query = {};
            calls.queries.push(query);
            return {
              select(columns, options) {
                assert.equal(columns, "id");
                assert.equal(options.count, "exact");
                assert.equal(options.head, true);
                return {
                  gte(column, from) {
                    assert.equal(column, "accessed_at");
                    query.from = from;
                    return {
                      lte(column, to) {
                        assert.equal(column, "accessed_at");
                        query.to = to;
                        return Promise.resolve({ count: 0, error: null });
                      },
                    };
                  },
                };
              },
            };
          },
        };
      },
    },
    "@/lib/supabase/server": {
      async createClient() {
        calls.session += 1;
        return { auth: { async getUser() { calls.getUser += 1; return { data: { user } }; } } };
      },
    },
  });
  return { route, calls };
}

function request(headers = {}, query = "?from=2026-12-01&to=2026-12-08") {
  const value = new Request(`https://fixture.example/api/admin/bot-traffic${query}`, { headers });
  value.nextUrl = new URL(value.url);
  return value;
}

test("valid report token bypasses session lookup and reads bot traffic through the admin client", async () => {
  const { route, calls } = harness();
  const response = await route.GET(request({ Authorization: `Bearer ${credential}` }));
  assert.equal(response.status, 200);
  assert.equal(calls.session, 0);
  assert.equal(calls.getUser, 0);
  assert.equal(calls.admin, 1);
  assert.deepEqual(calls.queries, [{ from: "2026-12-01T00:00:00.000Z", to: "2026-12-08T00:00:00.000Z" }]);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("vary"), "Authorization, Cookie");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  const body = await response.json();
  assert.equal(body.total, 0);
  assert.equal(body.totalAll, 0);
  assert.equal(body.aiHits, 0);
  assert.equal(body.searchHits, 0);
  assert.equal(body.citationHits, 0);
  assert.equal(body.assetHits, 0);
});

test("invalid report token and unauthenticated session return 401 before the admin data client", async () => {
  for (const headers of [{}, { Authorization: `Bearer ${credential}x` }, { Cookie: "sb-session=synthetic-cookie" }]) {
    const { route, calls } = harness();
    const response = await route.GET(request(headers));
    assert.equal(response.status, 401);
    assert.equal(await response.text(), '{"error":"Unauthorized"}');
    assert.equal(calls.admin, 0);
    assert.equal(calls.queries.length, 0);
    // The existing admin-session fallback must still run when the token does not authenticate.
    assert.equal(calls.session, 1);
    assert.equal(calls.getUser, 1);
  }
});

test("admin session fallback preserves the report response body with a missing, invalid or unconfigured token", async () => {
  const tokenRoute = harness();
  const expected = await (await tokenRoute.route.GET(request({ Authorization: `Bearer ${credential}` }))).text();
  for (const options of [
    { headers: {} },
    { headers: { Authorization: `Bearer ${credential}x` } },
    { configured: false, headers: { Authorization: `Bearer ${credential}` } },
  ]) {
    const { route, calls } = harness({ configured: options.configured, user: { email: adminEmail } });
    const response = await route.GET(request(options.headers));
    assert.equal(response.status, 200);
    assert.equal(await response.text(), expected);
    assert.equal(calls.session, 1);
    assert.equal(calls.getUser, 1);
    assert.equal(calls.admin, 1);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.get("vary"), "Authorization, Cookie");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  }
});

test("unconfigured report token and non-admin sessions cannot read bot traffic", async () => {
  for (const options of [{ configured: false }, { user: { email: "reader@fixture.example" } }]) {
    const { route, calls } = harness(options);
    const response = await route.GET(request({ Authorization: `Bearer ${options.configured === false ? credential : `${credential}x`}` }));
    assert.equal(response.status, 401);
    assert.equal(await response.text(), '{"error":"Unauthorized"}');
    assert.equal(calls.admin, 0);
    assert.equal(calls.session, 1);
    assert.equal(calls.getUser, 1);
  }
});

test("bot traffic route continues to expose GET as its only handler", () => {
  const { route } = harness();
  assert.deepEqual(Object.keys(route).filter((key) => typeof route[key] === "function"), ["GET"]);
  assert.equal(route.dynamic, "force-dynamic");
});
