import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import * as crypto from "node:crypto";
import ts from "typescript";

const compiled = ts.transpileModule(readFileSync(new URL("./report-agent-auth.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function load(env = {}, source = compiled) {
  const context = {
    exports: {},
    require(id) { assert.equal(id, "node:crypto"); return crypto; },
    process: { env },
    Request, Response, TextEncoder, TextDecoder, ReadableStream, Uint8Array,
  };
  vm.runInNewContext(source, context);
  return context.exports;
}

// Entirely synthetic fixtures; these tests never read local or production credentials.
const credential = "syntheticReportFixture".repeat(3);
const { authorizeReportAgent, REPORT_RESPONSE_HEADERS } = load();
function authorization(value) {
  return new Request("https://fixture.example/api/admin/bot-traffic", {
    headers: value === undefined ? {} : { Authorization: value },
  });
}

test("report authorization fails closed for missing, empty and 31-character configuration", () => {
  const request = authorization(`Bearer ${credential}`);
  assert.equal(authorizeReportAgent(request), false, "missing configuration");
  assert.equal(authorizeReportAgent(request, ""), false, "empty configuration");
  const short = "q".repeat(31);
  assert.equal(authorizeReportAgent(authorization(`Bearer ${short}`), short), false, "31-character configuration");
});

test("report authorization accepts only the exact configured bearer credential", () => {
  assert.equal(authorizeReportAgent(authorization(`Bearer ${credential}`), credential), true);
  const configuredAuth = load({ GEO_REPORT_TOKEN: credential });
  assert.equal(configuredAuth.authorizeReportAgent(authorization(`Bearer ${credential}`)), true,
    "synthetic environment configuration");
  const minimum = "q".repeat(32);
  assert.equal(authorizeReportAgent(authorization(`Bearer ${minimum}`), minimum), true,
    "32-character configuration");
});

test("report authorization rejects malformed, wrong-length and oversized credentials without throwing", () => {
  for (const [label, value] of [
    ["lowercase bearer", `bearer ${credential}`],
    ["Basic scheme", `Basic ${credential}`],
    ["double space", `Bearer  ${credential}`],
    ["comma-appended credential", `Bearer ${credential},other`],
    ["extra character", `Bearer ${credential}x`],
    ["missing character", `Bearer ${credential.slice(1)}`],
    ["120,000-character credential", `Bearer ${"q".repeat(120_000)}`],
  ]) {
    assert.doesNotThrow(() => {
      assert.equal(authorizeReportAgent(authorization(value), credential), false, label);
    }, label);
  }
  // Headers normalizes surrounding whitespace, so supply raw values to exercise the strict parser.
  for (const value of [` Bearer ${credential}`, `Bearer ${credential} `, `Bearer ${credential}\t`]) {
    const rawRequest = { headers: { get(name) { assert.equal(name, "authorization"); return value; } } };
    assert.equal(authorizeReportAgent(rawRequest, credential), false, "raw surrounding whitespace");
  }
});

test("report authorization ignores query tokens, API-key headers and session cookies", () => {
  const requests = [
    ["no authorization header", authorization()],
    ["query token only", new Request(`https://fixture.example/api/admin/bot-traffic?token=${credential}`)],
    ["API-key header only", new Request("https://fixture.example/api/admin/bot-traffic", {
      headers: { "x-api-key": credential },
    })],
    ["cookie only", new Request("https://fixture.example/api/admin/bot-traffic", {
      headers: { Cookie: "sb-session=synthetic-admin-session" },
    })],
  ];
  for (const [label, request] of requests) assert.equal(authorizeReportAgent(request, credential), false, label);
});

test("report response headers prevent caching and vary by authorization and cookie", () => {
  const headers = new Headers(REPORT_RESPONSE_HEADERS);
  assert.equal(headers.get("cache-control"), "private, no-store");
  assert.deepEqual(headers.get("vary").split(/,\s*/), ["Authorization", "Cookie"]);
  assert.equal(headers.get("x-content-type-options"), "nosniff");
});

test("configured GEO report credentials cannot escape through program-agent responses", async () => {
  const programAuthSource = ts.transpileModule(
    readFileSync(new URL("./program-review/agent-auth.ts", import.meta.url), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    },
  ).outputText;
  const unconfigured = load({}, programAuthSource);
  const guarded = load({ GEO_REPORT_TOKEN: credential }, programAuthSource);
  assert.equal(unconfigured.hasCredentialLikeValue(credential), false,
    "the opaque synthetic fixture has no provider-specific secret pattern");
  assert.equal(guarded.hasCredentialLikeValue(`prefix ${credential} suffix`), true);
  assert.equal(guarded.hasCredentialLikeValue("Public fixture"), false);
  for (const stream of [false, true]) {
    assert.throws(() => guarded.agentJson({ nested: { note: `prefix ${credential} suffix` } }, 200, stream),
      (error) => error.status === 500 && error.code === "RESPONSE_UNAVAILABLE"
        && !error.message.includes(credential));
    assert.deepEqual(await guarded.agentJson({ note: "Public fixture" }, 200, stream).json(),
      { note: "Public fixture" });
  }
});
