import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import fsPromises from "node:fs/promises";
import { mkdtemp, mkdir, open, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createProductionBridgeTransport, createProductionMockupBridge, validateBridgeDownloadUrl,
  validateBridgeSettings, publicProductionBridgeError } from "./production-bridge.ts";

const settings = { serverUrl: "https://woolim-site.vercel.app", workerId: "test-worker", workerName: "테스트", secret: "mock-secret-not-real" };
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const source = Buffer.from("PKmock-pptx-source");
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
const session = () => ({ id: randomUUID(), workItemId: randomUUID(), mode: "full", sourceUrl: "https://source.supabase.co/storage/source.pptx",
  sourceAuthorization: "Bearer mock-source-only", fileName: "../never-used-as-path.pptx", sourceBindingHash: "1".repeat(64), sourceHash: hash(source) });
function snapshotFixture() {
  const boards = Array.from({ length: 5 }, (_, i) => { const png = Buffer.from(`mock-approved-png-${i}`); return { png, imageHash: hash(png) }; });
  const base = Buffer.from("mock-approved-redacted-base");
  return { boards, titlelessBasePng: base, snapshotHash: "2".repeat(64), descriptor: { mode: "full", sourceHash: hash(source), localWorkId: randomUUID(),
    thumbnail: { baseImageHash: hash(base) }, boards: boards.map(({ imageHash }) => ({ imageHash })) } };
}
function uploadPlan(item, snapshot) {
  const entries = [...snapshot.boards.map((board, index) => ({ key: String(index), sha256: board.imageHash, path: `verified-local/${item.workItemId}/${item.id}/${index}.png` })),
    { key: "base", sha256: snapshot.descriptor.thumbnail.baseImageHash, path: `verified-local/${item.workItemId}/${item.id}/titleless.png` }];
  return { sessionId: item.id, snapshotHash: snapshot.snapshotHash,
    uploads: entries.map((entry) => ({ ...entry, signedUrl: `https://storage.supabase.co/storage/v1/object/upload/sign/portfolio-rendered/${entry.path}?token=mock` })) };
}

test("bridge transport rejects arbitrary/private/non-HTTPS destinations without a request", () => {
  for (const serverUrl of ["http://woolim-site.vercel.app", "https://evil.example", "https://woolim-site.vercel.app/anything"]) {
    assert.throws(() => validateBridgeSettings({ ...settings, serverUrl }), /SETTINGS_INVALID/);
  }
  for (const url of ["http://source.supabase.co/file", "https://127.0.0.1/file", "https://localhost/file", "https://user:pass@source.supabase.co/file",
    "https://source.supabase.co.evil.example/file", "https://evil.example/file", "https://[::1]/file", "https://source.supabase.co:444/file"]) {
    assert.throws(() => validateBridgeDownloadUrl(url), /DOWNLOAD_/);
  }
  assert.throws(() => validateBridgeDownloadUrl("https://www.worksapis.com/file", true), /HOST_REJECTED/);
  assert.equal(publicProductionBridgeError(new Error("https://url.example/?secret=hidden")), "MOCKUP_BRIDGE_OPERATION_FAILED");
});

test("claim includes fixed bridge identity and never invokes legacy queue or AI", async () => {
  const calls = [];
  const transport = createProductionBridgeTransport(settings, { fetch: async (url, options) => { calls.push({ url, options }); return json({ session: null }); } });
  assert.equal(await transport.claim(), null);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://woolim-site.vercel.app/api/worker/mockup-sessions/claim");
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.bridgeVersion, "mockup-bridge-1"); assert.equal(body.workerVersion, "2.10.0");
  assert.equal(body.workerId, settings.workerId);
  assert.equal(calls[0].options.redirect, "error");
});

test("source redirects never forward bearer credentials across origins and bytes bind to SHA", async () => {
  const calls = [], item = session();
  const transport = createProductionBridgeTransport(settings, { fetch: async (url, options) => {
    calls.push({ url, options });
    return calls.length === 1 ? new Response(null, { status: 302, headers: { Location: "https://other.supabase.co/source.pptx" } }) : new Response(source);
  } });
  assert.deepEqual(await transport.download(item), source);
  assert.equal(calls[0].options.headers.Authorization, item.sourceAuthorization);
  assert.equal(calls[1].options.headers.Authorization, undefined);
  assert.equal(calls.some((call) => call.options.headers.Authorization === `Bearer ${settings.secret}`), false);
  const wrong = createProductionBridgeTransport(settings, { fetch: async () => new Response(Buffer.from("PKdifferent")) });
  await assert.rejects(wrong.download(item), /SOURCE_HASH_CHANGED/);
  const oversized = createProductionBridgeTransport(settings, { fetch: async () => new Response("x", { headers: { "content-length": String(256 * 1024 * 1024 + 1) } }) });
  await assert.rejects(oversized.download(item), /RESPONSE_TOO_LARGE/);
});

test("source download rejects unsafe redirect and does not retry a server failure", async () => {
  let count = 0;
  const redirect = createProductionBridgeTransport(settings, { fetch: async () => { count++; return new Response(null, { status: 302, headers: { Location: "http://127.0.0.1/secret" } }); } });
  await assert.rejects(redirect.download(session()), /DOWNLOAD_HOST_REJECTED/);
  assert.equal(count, 1);
  const failed = createProductionBridgeTransport(settings, { fetch: async () => { count++; throw new Error("secret HTTP message"); } });
  await assert.rejects(failed.claim(), /^Error: MOCKUP_BRIDGE_OPERATION_FAILED$/);
  assert.equal(count, 2);
});

test("staging uploads only verified board/base bytes sequentially and requires remote read-back stage receipt", async () => {
  const item = session(), snapshot = snapshotFixture(), plan = uploadPlan(item, snapshot), calls = [];
  let concurrent = 0, maximum = 0;
  const transport = createProductionBridgeTransport(settings, { fetch: async (url, options) => {
    calls.push({ url, options });
    if (options.method === "PUT") { concurrent++; maximum = Math.max(maximum, concurrent); await Promise.resolve(); concurrent--; return new Response(null, { status: calls.length === 2 ? 409 : 200 }); }
    const body = JSON.parse(options.body);
    return body.action === "prepare-upload" ? json(plan) : json({ sessionId: item.id, staged: true });
  } });
  assert.deepEqual(await transport.stage(item, snapshot), { sessionId: item.id, staged: true });
  assert.equal(maximum, 1);
  assert.equal(calls.filter((call) => call.options.method === "PUT").length, 6);
  assert.equal(JSON.parse(calls.at(-1).options.body).action, "stage");
  assert.equal(calls.filter((call) => call.options.method === "PUT").some((call) => Buffer.from(call.options.body).equals(source)), false);
});

test("bad upload plan fails before any PUT and failed PUT never auto-retries or stages", async () => {
  const item = session(), snapshot = snapshotFixture(), plan = uploadPlan(item, snapshot);
  plan.uploads[0].path = "some-other-work-item/raw.pptx";
  let count = 0;
  const invalid = createProductionBridgeTransport(settings, { fetch: async () => { count++; return json(plan); } });
  await assert.rejects(invalid.stage(item, snapshot), /UPLOAD_PLAN_INVALID/);
  assert.equal(count, 1);
  const calls = [];
  const failing = createProductionBridgeTransport(settings, { fetch: async (url, options) => { calls.push(options.method);
    return options.method === "PUT" ? json({ error: "storage unavailable" }, 503) : json(uploadPlan(item, snapshot));
  } });
  await assert.rejects(failing.stage(item, snapshot), /UPLOAD_FAILED/);
  assert.deepEqual(calls, ["POST", "PUT"]);
});

test("local preparation stops at manual review, stages only explicit callback, and resumes without reconversion", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "b-"));
  const privateRoot = path.join(temporary, "WoolimWorker", "p"), item = session(), snapshot = snapshotFixture(), buildId = randomUUID();
  const postCalls = [], serverInputs = [], redactionInputs = []; let claims = 0, prepared = 0, redacted = 0, staged = 0, closed = 0;
  const transport = { claim: async () => claims++ === 0 ? item : null, download: async () => source,
    post: async (id, body) => { postCalls.push({ id, body }); return body.action === "status" ? { sessionId: id, status: "review" } : { ok: true }; },
    stage: async () => { staged++; return { sessionId: item.id, staged: true }; } };
  const dependencies = {
    prepare: async () => { prepared++; return { status: "ready_for_local_review", buildId, workId: snapshot.descriptor.localWorkId,
      inspection: { sourceHash: hash(source) }, selection: { selected: [1, 2], reserves: [3] } }; },
    redact: async input => { redacted++; redactionInputs.push(input); return []; },
    serve: async (input) => { serverInputs.push(input); return { url: "http://127.0.0.1:12345", launchUrl: `http://127.0.0.1:12345/launch/${"3".repeat(64)}`, close: async () => { closed++; } }; },
    withSnapshot: async (identity, options, operation) => { assert.equal(identity.buildId, buildId); assert.equal(options.expectedSnapshotHash, snapshot.snapshotHash); return operation(snapshot); },
  };
  let bridge;
  try {
    bridge = await createProductionMockupBridge({ privateRoot, transport }, dependencies);
    await bridge.tick();
    assert.equal(prepared, 1); assert.equal(redacted, 1); assert.equal(staged, 0);
    const carryStoreRoot = path.join(temporary, "WoolimWorker", "redaction-carry");
    assert.equal(redactionInputs[0].carryStoreRoot, carryStoreRoot);
    assert.equal(serverInputs[0].carryStoreRoot, carryStoreRoot);
    assert.equal(path.relative(privateRoot, carryStoreRoot).split(path.sep)[0], "..");
    assert.deepEqual(postCalls.map((call) => call.body.status), ["preparing", "review"]);
    const recordPath = path.join(privateRoot, item.id, "bridge-session.json");
    const recordText = await readFile(recordPath, "utf8");
    assert.equal(/secret|Authorization|sourceUrl|launch\/|fileName/.test(recordText), false);
    assert.deepEqual(await readdir(path.join(privateRoot, item.id, "s")), ["source.pptx"]);
    await bridge.close();
    bridge = await createProductionMockupBridge({ privateRoot, transport }, dependencies);
    assert.deepEqual(await bridge.resume(), { resumed: 1 });
    assert.equal(serverInputs.at(-1).carryStoreRoot, carryStoreRoot);
    assert.equal(prepared, 1); assert.equal(redacted, 1); assert.equal(staged, 0);
    await serverInputs.at(-1).productionBridge.stage(snapshot.snapshotHash);
    assert.equal(staged, 1);
    assert.equal(JSON.parse(await readFile(recordPath, "utf8")).state, "staged");
    await bridge.tick();
    assert.ok(closed >= 2);
  } finally { await bridge?.close(); await rm(temporary, { recursive: true, force: true }); }
});

test("preparation failure produces one safe failure event and no automatic retry or stage", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "b-")), item = session(), calls = [], events = [];
  const privateRoot = path.join(temporary, "WoolimWorker", "p"); let count = 0;
  const bridge = await createProductionMockupBridge({ privateRoot, onEvent: (event) => events.push(event), transport: {
    claim: async () => count++ === 0 ? item : null, download: async () => source,
    post: async (id, body) => { calls.push(body); return { ok: true }; }, stage: async () => { throw new Error("must not stage"); },
  } }, { prepare: async () => { throw new Error("POWERPOINT_BUSY: test only"); }, serve: async () => { throw new Error("must not serve"); } });
  try {
    const result = await bridge.tick();
    assert.equal(result.errorCode, "POWERPOINT_BUSY");
    assert.deepEqual(calls.map((call) => call.status), ["preparing", "failed"]);
    assert.equal(events[0].code, "POWERPOINT_BUSY");
    await bridge.tick(); assert.equal(calls.length, 2);
  } finally { await bridge.close(); await rm(temporary, { recursive: true, force: true }); }
});

async function failureLogFixture({ item = session(), error = new Error("ordinary preparation failure"), claim,
  transport = {}, dependencies = {} } = {}) {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "b-"));
  const privateRoot = path.join(temporary, "WoolimWorker", "p"), posts = [], events = [];
  let claims = 0;
  const bridge = await createProductionMockupBridge({ privateRoot, onEvent: event => events.push(event), transport: {
    claim: claim ?? (async () => claims++ === 0 ? item : null), download: async () => source,
    post: async (id, body) => { posts.push({ id, body }); return { ok: true }; },
    stage: async () => { throw new Error("must not stage"); }, ...transport,
  } }, {
    prepare: async () => { throw error; }, serve: async () => { throw new Error("must not serve"); }, ...dependencies,
  });
  return { bridge, privateRoot, item, posts, events,
    logPath: path.join(privateRoot, item.id, "bridge-failure.log"),
    cleanup: async () => { await bridge.close(); await rm(temporary, { recursive: true, force: true }); } };
}

test("ordinary prepare failure stays public-safe and records its stage and original error locally", async () => {
  const item = { ...session(), fileName: "Private Client Deck.pptx" };
  const error = new TypeError(`PowerPoint refused the operation ${"x".repeat(2100)}`);
  error.code = "EACCES"; error.errno = -13;
  error.stack = `TypeError: ${error.message}\n    at operation (C:\\worker\\production-bridge.ts:10:2)\n`
    + `    at inspect (${item.fileName}) token=private-stack-token\n    at longFrame (${"y".repeat(5000)})`;
  const f = await failureLogFixture({ item, error });
  try {
    assert.deepEqual(await f.bridge.tick(), { claimed: true, busy: false, errorCode: "MOCKUP_BRIDGE_OPERATION_FAILED" });
    assert.deepEqual(f.posts.at(-1), { id: f.item.id, body: { action: "progress", status: "failed", errorCode: "MOCKUP_BRIDGE_OPERATION_FAILED" } });
    assert.deepEqual(f.events.at(-1), { code: "MOCKUP_BRIDGE_OPERATION_FAILED", sessionId: f.item.id, stage: "prepare" });
    const lines = (await readFile(f.logPath, "utf8")).trimEnd().split(/\r?\n/);
    assert.equal(lines.length, 1);
    const record = JSON.parse(lines[0]);
    assert.equal(new Date(record.at).toISOString(), record.at);
    assert.equal(record.stage, "prepare"); assert.equal(record.code, "MOCKUP_BRIDGE_OPERATION_FAILED");
    assert.equal(record.osCode, "EACCES"); assert.equal(record.errno, -13);
    assert.equal(Object.hasOwn(record, "errorCode"), false);
    assert.equal(record.name, "TypeError"); assert.match(record.message, /^PowerPoint refused the operation/);
    assert.ok(record.message.length <= 2000); assert.ok(record.stack.length <= 4000); assert.ok(lines[0].length <= 8000);
    assert.match(record.stack, /C:\\worker\\production-bridge\.ts:10:2/);
    assert.doesNotMatch(record.stack, /TypeError:|PowerPoint refused|Private Client Deck|private-stack-token/);
    assert.ok(record.stack.split("\n").every(line => /^\s+at\s/.test(line)));
    await f.bridge.tick(); assert.equal(f.posts.length, 2);
    assert.equal((await readFile(f.logPath, "utf8")).trimEnd().split(/\r?\n/).length, 1);
  } finally { await f.cleanup(); }
});

test("failure log write errors do not prevent the normal tick result or failed progress post", async () => {
  const f = await failureLogFixture();
  try {
    await mkdir(f.logPath, { recursive: true }); // lstat rejects this directory before opening the log.
    assert.deepEqual(await f.bridge.tick(), { claimed: true, busy: false, errorCode: "MOCKUP_BRIDGE_OPERATION_FAILED" });
    assert.deepEqual(f.posts.at(-1).body, { action: "progress", status: "failed", errorCode: "MOCKUP_BRIDGE_OPERATION_FAILED" });
    assert.equal(f.events.at(-1).stage, "prepare");
    assert.deepEqual(await f.bridge.tick(), { claimed: false, busy: false });
  } finally { await f.cleanup(); }
});

test("failure log keeps only the newest 200 of 201 claim failures before a session exists", async () => {
  let count = 0;
  const f = await failureLogFixture({ claim: async () => { throw new Error(`ordinary claim failure ${++count}`); } });
  try {
    for (let index = 0; index < 201; index++) {
      assert.deepEqual(await f.bridge.tick(), { claimed: false, busy: false, errorCode: "MOCKUP_BRIDGE_OPERATION_FAILED" });
    }
    const lines = (await readFile(path.join(f.privateRoot, "bridge-failure.log"), "utf8")).trimEnd().split(/\r?\n/);
    assert.equal(lines.length, 200);
    const records = lines.map(line => JSON.parse(line));
    assert.ok(records.every(record => record.stage === "claim" && record.code === "MOCKUP_BRIDGE_OPERATION_FAILED"));
    assert.equal(records[0].message, "ordinary claim failure 2");
    assert.equal(records.at(-1).message, "ordinary claim failure 201");
    assert.equal(f.posts.length, 0);
  } finally { await f.cleanup(); }
});

test("failure log never includes the original source filename or source credentials", async () => {
  const item = { ...session(), fileName: "private-client-original-deck.pptx",
    sourceUrl: "https://source.supabase.co/storage/source.pptx?token=private-query-token&signature=private-signature",
    sourceAuthorization: "Bearer private-source-authorization" };
  const error = new Error(`could not prepare ${item.fileName} from ${item.sourceUrl} using ${item.sourceAuthorization} {"token":"private-json-token","signature":"private-json-signature"}`);
  error.fileName = item.fileName; error.sourcePath = `C:\\originals\\${item.fileName}`; error.source = source;
  const f = await failureLogFixture({ item, error });
  try {
    await f.bridge.tick();
    const text = await readFile(f.logPath, "utf8");
    for (const forbidden of [item.fileName, item.sourceAuthorization, "private-query-token", "private-signature", "private-source-authorization",
      "private-json-token", "private-json-signature"]) {
      assert.equal(text.includes(forbidden), false, `local failure log exposed ${forbidden}`);
    }
    assert.doesNotMatch(text, /"type"\s*:\s*"Buffer"/);
    assert.equal(text.includes(JSON.stringify([...source])), false, "local failure log serialized the source byte array");
    assert.equal(JSON.parse(text).stage, "prepare");
    assert.equal(f.posts.at(-1).body.errorCode, "MOCKUP_BRIDGE_OPERATION_FAILED");
  } finally { await f.cleanup(); }
});

test("an append failure after opening the log cannot delay or replace failed progress", async t => {
  const f = await failureLogFixture();
  const probe = await open(path.join(f.privateRoot, "probe.log"), "w");
  const fileHandlePrototype = Object.getPrototypeOf(probe);
  await probe.close();
  let appends = 0;
  const append = t.mock.method(fileHandlePrototype, "appendFile", async () => {
    appends++;
    assert.deepEqual(f.posts.at(-1).body, { action: "progress", status: "failed", errorCode: "MOCKUP_BRIDGE_OPERATION_FAILED" });
    throw Object.assign(new Error("test disk write failed after open"), { code: "ENOSPC" });
  });
  try {
    assert.deepEqual(await f.bridge.tick(), { claimed: true, busy: false, errorCode: "MOCKUP_BRIDGE_OPERATION_FAILED" });
    assert.equal(appends, 1);
    assert.equal(await readFile(f.logPath, "utf8"), "");
    assert.equal(f.events.at(-1).stage, "prepare");
    assert.deepEqual(await f.bridge.tick(), { claimed: false, busy: false });
  } finally { append.mock.restore(); await f.cleanup(); }
});

test("message path masking consumes spaces and preserves surrounding prose, locations and boundaries", async () => {
  for (const [message, expected] of [
    ["slide 12/40, 3 of 5", "slide 12/40, 3 of 5"],
    ["2026/11/30 10:11", "2026/11/30 10:11"],
    ["application/vnd.openxmlformats-officedocument.presentationml.presentation", "application/vnd.openxmlformats-officedocument.presentationml.presentation"],
    ["application/pdf text/plain image/png", "application/pdf text/plain image/png"],
    ["C:\\originals\\deck.pptx", "[path]"],
    ["originals\\2026_client_proposal.pptx", "[path]"],
    ["\\Users\\becky\\Desktop\\client.pptx", "[path]"],
    ["\\\\nas\\share\\deck.pptx", "[path]"],
    ["timed out at slide 12/40, 3/5 steps done on 2026/11/30 at 210/297", "timed out at slide 12/40, 3/5 steps done on 2026/11/30 at 210/297"],
    ["failed originals/deck.PPTX after 3/5 steps", "failed [path] after 3/5 steps"],
    ["cannot open C:\\Users\\becky\\Desktop\\고객사 제안서 최종.pptx (SHARING_VIOLATION)", "cannot open [path] (SHARING_VIOLATION)"],
    ["failed originals\\2026 client proposal final.pptx after 3 steps", "failed [path] after 3 steps"],
    ["C:/originals/mixed sep deck2.pptx", "[path]"],
    ["originals\\고객제안서", "[path]"],
    ["ppt/slides/slide3.xml:12:5", "[path]:12:5"],
    ["originals/client deck.pptx:9", "[path]:9"],
    ["C:\\고객 폴더\\확장자 없는 문서", "[path] 폴더\\확장자 없는 문서"],
    ["\\\\nas\\고객 공유\\확장자 없는 문서", "[path] 공유\\확장자 없는 문서"],
    ["failed C:/originals\\mixed separators deck.pptx after 3 steps", "failed [path] after 3 steps"],
    ["failed \\\\nas\\고객 공유\\제안서 최종.pptx (SHARING_VIOLATION)", "failed [path] (SHARING_VIOLATION)"],
    ['"originals/client deck.pptx" <source/고객제안서>\nC:/originals/another deck.pptx', '"[path]" <source/고객제안서>\n[path]'],
    ['failed "client files/final deck.pptx"', 'failed "[path]"'],
    ["failed originals\\고객(임시) 제안서.pptx", "failed [path]"],
    ["cannot open C:\\deck.pptx after 3/5 steps", "cannot open [path] after 3/5 steps"],
  ]) {
    const f = await failureLogFixture({ error: new Error(message) });
    try {
      await f.bridge.tick();
      assert.equal(JSON.parse(await readFile(f.logPath, "utf8")).message, expected, message);
    } finally { await f.cleanup(); }
  }
});

test("all nine non-path values remain byte-for-byte unchanged in diagnostics", async () => {
  const values = ["12/40", "3/5", "2026/11/30", "1920/1080", "210/297mm", "16/9", "45%/100%", "0.75",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation"];
  const message = values.join(" · "), f = await failureLogFixture({ error: new Error(message) });
  try {
    await f.bridge.tick();
    assert.equal(JSON.parse(await readFile(f.logPath, "utf8")).message, message);
  } finally { await f.cleanup(); }
});

test("known relative folders mask only contiguous extensionless paths regardless of case", async () => {
  const folders = ["originals", "Desktop", "Downloads", "Documents"];
  const message = folders.map(folder => `"${folder.toUpperCase()}\\고객제안서"`).join(" ");
  const f = await failureLogFixture({ error: new Error(message) });
  try {
    await f.bridge.tick();
    assert.equal(JSON.parse(await readFile(f.logPath, "utf8")).message, folders.map(() => '"[path]"').join(" "));
  } finally { await f.cleanup(); }
});

test("ordinary folder nouns and diagnostic prose survive path masking", async () => {
  for (const [message, expected] of [
    ["source/target slide count differs: 12 vs 40", "source/target slide count differs: 12 vs 40"],
    ["work/queue is empty", "work/queue is empty"],
    ["temp/scratch could not be created, disk full", "temp/scratch could not be created, disk full"],
    ["could not create staging/out because the parent is missing", "could not create staging/out because the parent is missing"],
    ["sources/input and tmp/scratch are unavailable", "sources/input and tmp/scratch are unavailable"],
    ["originals\\고객제안서", "[path]"],
    ["could not open originals\\고객제안서 because the parent is missing", "could not open [path] because the parent is missing"],
    ["originals Desktop Downloads Documents", "originals Desktop Downloads Documents"],
  ]) {
    const f = await failureLogFixture({ error: new Error(message) });
    try {
      await f.bridge.tick();
      assert.equal(JSON.parse(await readFile(f.logPath, "utf8")).message, expected, message);
    } finally { await f.cleanup(); }
  }
});

test("drive and UNC paths consume spaces only through a recognized filename", async () => {
  for (const [message, expected] of [
    ["C:\\Users\\becky\\Desktop\\고객사 제안서 최종.pptx", "[path]"],
    ["cannot write C:\\work it is read-only", "cannot write [path] it is read-only"],
    ["opening C:\\Users\\becky and then giving up", "opening [path] and then giving up"],
    ["\\\\nas\\share\\제안서 최종.pptx", "[path]"],
    ["opening \\\\nas\\share\\work and then giving up", "opening [path] and then giving up"],
    ["cannot open C:\\Users\\becky\\Desktop\\고객사 제안서 최종.pptx:12:5 because it is read-only", "cannot open [path]:12:5 because it is read-only"],
    ["cannot open \\\\nas\\share\\제안서 최종.pptx:9 because it is read-only", "cannot open [path]:9 because it is read-only"],
  ]) {
    const f = await failureLogFixture({ error: new Error(message) });
    try {
      await f.bridge.tick();
      assert.equal(JSON.parse(await readFile(f.logPath, "utf8")).message, expected, message);
    } finally { await f.cleanup(); }
  }
});

test("malformed percent escapes do not suppress later decoded matches or shift UTF-16 redaction spans", async () => {
  for (const [fileName, message, expected] of [
    ["Client Deck.pptx", "progress 100% then failed on Client%20Deck.pptx", "progress 100% then failed on [redacted]"],
    ["Client Deck.pptx", "%GG %2x %FF%20Client%20Deck.pptx done", "%GG %2x %FF%20[redacted] done"],
    ["Client Deck.pptx", "%E2%82%43lient%20Deck.pptx done", "%E2%82[redacted] done"],
    ["고객 😀 Deck.pptx", "%F0%9F%98%80 100% %FF %2x then %EA%B3%A0%EA%B0%9D%20%F0%9F%98%80%20Deck.pptx done",
      "%F0%9F%98%80 100% %FF %2x then [redacted] done"],
    ["Client Deck.pptx", "100% %FF token%3Dprivate-token Client%20Deck.pptx", "100% %FF token%3D[redacted] [redacted]"],
  ]) {
    const f = await failureLogFixture({ item: { ...session(), fileName }, error: new Error(message) });
    try {
      await f.bridge.tick();
      assert.equal(JSON.parse(await readFile(f.logPath, "utf8")).message, expected, message);
      assert.deepEqual(f.posts.at(-1).body, { action: "progress", status: "failed", errorCode: "MOCKUP_BRIDGE_OPERATION_FAILED" });
    } finally { await f.cleanup(); }
  }
});

test("sensitive key fragments use the same normalized rules in detail and free text", async () => {
  const keys = ["access_token", "refresh_token", "id_token", "cookie", "set-cookie", "jwt", "bearer",
    "credential", "credentials", "authorization", "session_token", "sessiontoken", "sessionsecret", "apisecret", "privatekey", "passwd", "pwd", "myPasswordValue", "signedSignature",
    "api-key", "API_KEY", "prefix.api.key.suffix", "private_key", "private-key", "preACCESS.TOKENsuffix", "_access_token", "1token"];
  for (const key of keys) {
    const secret = "private-value-must-disappear", f = await failureLogFixture({ error: { message: `${key}=${secret}`, [key]: secret } });
    try {
      await f.bridge.tick();
      const serialized = await readFile(f.logPath, "utf8"), record = JSON.parse(serialized);
      assert.equal(record.detail[key], "[redacted]", key);
      assert.equal(record.message, `${key}=[redacted]`, key);
      assert.doesNotMatch(serialized, /private-value-must-disappear/);
    } finally { await f.cleanup(); }
  }
});

test("session identifiers and authors remain useful in detail and free text", async () => {
  const id = randomUUID();
  for (const [key, value] of [["session", id], ["sessionid", id], ["sessionId", id], ["author", "Kim"], ["authority", "local"], ["auth", "local"]]) {
    const message = `${key}=${value}`, f = await failureLogFixture({ error: { message, [key]: value } });
    try {
      await f.bridge.tick();
      const record = JSON.parse(await readFile(f.logPath, "utf8"));
      assert.equal(record.detail[key], value, key);
      assert.equal(record.message, message, key);
    } finally { await f.cleanup(); }
  }
  const message = `session: ${id}; author: Kim`, f = await failureLogFixture({ error: new Error(message) });
  try {
    await f.bridge.tick();
    assert.equal(JSON.parse(await readFile(f.logPath, "utf8")).message, message);
  } finally { await f.cleanup(); }
});

test("scrubbed detail key collisions retain every value and still stop at twenty entries", async () => {
  const rejection = Object.fromEntries(Array.from({ length: 24 }, (_, index) => [`C:\\client ${index}\\deck.pptx`, index]));
  const f = await failureLogFixture({ error: rejection });
  try {
    await f.bridge.tick();
    const record = JSON.parse(await readFile(f.logPath, "utf8"));
    assert.equal(Object.keys(record.detail).length, 20);
    assert.equal(record.detail["[path]"], 0); assert.equal(record.detail["[path]#2"], 1);
    assert.equal(record.detail["[path]#20"], 19);
    assert.deepEqual(Object.values(record.detail), Array.from({ length: 20 }, (_, index) => index));
  } finally { await f.cleanup(); }
});

test("failure log opens with private POSIX permissions", async t => {
  const f = await failureLogFixture(), calls = [], originalOpen = fsPromises.open;
  const mockedOpen = t.mock.method(fsPromises, "open", async (...args) => {
    if (args[0] === f.logPath) calls.push(args);
    return originalOpen(...args);
  });
  syncBuiltinESMExports();
  try {
    await f.bridge.tick();
    assert.equal(calls.length, 1); assert.equal(calls[0][1], "a+"); assert.equal(calls[0][2], 0o600);
    // Permission mode bits enforce privacy on POSIX only; Windows uses the containing folder's ACL.
    if (process.platform !== "win32") assert.equal((await fsPromises.stat(f.logPath)).mode & 0o777, 0o600);
  } finally { mockedOpen.mock.restore(); syncBuiltinESMExports(); await f.cleanup(); }
});

test("transport wrappers retain original claim, download and preparing causes while public values stay fixed", async () => {
  for (const stage of ["claim", "download", "progress-preparing"]) {
    const item = session(), calls = [], original = new TypeError(`ordinary ${stage} network failure`);
    const transport = createProductionBridgeTransport(settings, { fetch: async (url, options) => {
      const body = options.method === "POST" ? JSON.parse(options.body) : null;
      calls.push({ url, body });
      if ((stage === "claim" && url.endsWith("/claim")) || (stage === "download" && options.method === "GET")
        || (stage === "progress-preparing" && body?.status === "preparing")) throw original;
      if (url.endsWith("/claim")) return json({ session: item });
      if (options.method === "GET") return new Response(source);
      return json({ ok: true });
    } });
    const f = await failureLogFixture({ item, transport });
    try {
      assert.equal(publicProductionBridgeError(original), "MOCKUP_BRIDGE_OPERATION_FAILED");
      assert.equal(publicProductionBridgeError(new Error("POWERPOINT_BUSY: private diagnostic")), "POWERPOINT_BUSY");
      assert.deepEqual(await f.bridge.tick(), { claimed: stage !== "claim", busy: false, errorCode: "MOCKUP_BRIDGE_OPERATION_FAILED" });
      const logPath = stage === "claim" ? path.join(f.privateRoot, "bridge-failure.log") : f.logPath;
      const record = JSON.parse(await readFile(logPath, "utf8"));
      assert.equal(record.stage, stage);
      assert.ok(record.causes.some(cause => cause.name === "TypeError" && cause.message === original.message));
      const failed = calls.filter(call => call.body?.status === "failed");
      if (stage === "claim") assert.deepEqual(failed, []);
      else {
        assert.equal(failed.length, 1);
        const { action, status, errorCode } = failed[0].body;
        assert.deepEqual({ action, status, errorCode }, { action: "progress", status: "failed", errorCode: "MOCKUP_BRIDGE_OPERATION_FAILED" });
        assert.deepEqual(Object.keys(failed[0].body).sort(), ["action", "bridgeVersion", "errorCode", "status", "workerId", "workerName", "workerVersion"]);
      }
    } finally { await f.cleanup(); }
  }
});

test("string and plain-object rejections retain only bounded own primitive diagnostics", async () => {
  const text = "connection refused after 3/5 steps token=private-token";
  const string = await failureLogFixture({ error: text });
  try {
    await string.bridge.tick();
    const record = JSON.parse(await readFile(string.logPath, "utf8"));
    assert.match(record.message, /connection refused after 3\/5 steps/);
    assert.doesNotMatch(JSON.stringify(record), /private-token/);
  } finally { await string.cleanup(); }

  const rejection = Object.assign(Object.create(null), { reason: "refused token=private-object-token", count: 3, retryable: false,
    bounded: "x".repeat(700), source, nested: { secret: "nested-private-value" }, callback: () => "private-function" });
  Object.defineProperty(rejection, "hidden", { value: "nonenumerable-private-value", enumerable: false });
  for (const key of ["name", "message", "code"]) {
    Object.defineProperty(rejection, key, { value: `nonenumerable-private-${key}`, enumerable: false });
  }
  for (let index = 0; index < 24; index++) rejection[`field${index}`] = `value${index}`;
  const f = await failureLogFixture({ error: rejection });
  try {
    await f.bridge.tick();
    const serialized = await readFile(f.logPath, "utf8"), record = JSON.parse(serialized);
    assert.equal(record.detail.count, 3); assert.equal(record.detail.retryable, false);
    assert.match(record.detail.reason, /^refused token=/);
    assert.ok(record.detail.bounded.length <= 500); assert.equal(Object.keys(record.detail).length, 20);
    assert.equal(Object.hasOwn(record.detail, "hidden"), false);
    assert.equal(Object.hasOwn(record, "osCode"), false);
    for (const omitted of ["source", "nested", "callback"]) assert.equal(Object.hasOwn(record.detail, omitted), false);
    assert.doesNotMatch(serialized, /private-object-token|nested-private-value|nonenumerable-private-|"type"\s*:\s*"Buffer"/);
    assert.equal(serialized.includes(JSON.stringify([...source])), false);
  } finally { await f.cleanup(); }

  const other = await failureLogFixture({ error: new Date("2026-11-30T00:00:00Z") });
  try {
    await other.bridge.tick();
    assert.equal(JSON.parse(await readFile(other.logPath, "utf8")).message, "[object Date]");
  } finally { await other.cleanup(); }
});

test("cause chains and aggregate children are bounded, scrubbed and cycle-safe without child stacks", async () => {
  const inner = Object.assign(new Error("socket refused token=inner-private-token"), { code: "ECONNREFUSED" });
  const middle = new TypeError("fetch failed", { cause: inner });
  const outer = new Error("preparation failed", { cause: middle });
  inner.cause = outer;
  const f = await failureLogFixture({ error: outer });
  try {
    await f.bridge.tick();
    const record = JSON.parse(await readFile(f.logPath, "utf8"));
    assert.equal(record.causes.length, 2);
    assert.equal(record.causes[0].message, "fetch failed");
    assert.match(record.causes[1].message, /^socket refused/); assert.equal(record.causes[1].osCode, "ECONNREFUSED");
    assert.ok(record.causes.every(cause => Object.keys(cause).every(key => ["name", "message", "osCode"].includes(key))));
    assert.doesNotMatch(JSON.stringify(record.causes), /inner-private-token|"stack"/);
  } finally { await f.cleanup(); }

  const children = Array.from({ length: 7 }, (_, index) => new Error(`aggregate child ${index}`));
  const aggregate = new AggregateError(children, "all sockets failed");
  children[0].cause = aggregate;
  const grouped = await failureLogFixture({ error: aggregate });
  try {
    await grouped.bridge.tick();
    const record = JSON.parse(await readFile(grouped.logPath, "utf8"));
    assert.deepEqual(record.causes.map(cause => cause.message), children.slice(0, 5).map(error => error.message));
  } finally { await grouped.cleanup(); }

  const primitives = await failureLogFixture({ error: new AggregateError(["same refusal", "same refusal"], "parallel attempts failed") });
  try {
    await primitives.bridge.tick();
    const record = JSON.parse(await readFile(primitives.logPath, "utf8"));
    assert.deepEqual(record.causes.map(cause => cause.message), ["same refusal", "same refusal"]);
  } finally { await primitives.cleanup(); }

  let chain = new Error("depth 7");
  for (let depth = 6; depth >= 0; depth--) chain = new Error(`depth ${depth}`, { cause: chain });
  const deep = await failureLogFixture({ error: chain });
  try {
    await deep.bridge.tick();
    assert.deepEqual(JSON.parse(await readFile(deep.logPath, "utf8")).causes.map(cause => cause.message),
      ["depth 1", "depth 2", "depth 3", "depth 4", "depth 5"]);
  } finally { await deep.cleanup(); }
});

test("nested aggregates stop visiting after twenty causes and mark discarded diagnostics", async () => {
  for (const messageSize of [20, 2000]) {
    let visited = 0;
    const nested = depth => {
      const error = depth ? new AggregateError(Array.from({ length: 5 }, () => nested(depth - 1)), "a".repeat(messageSize))
        : new Error("a".repeat(messageSize));
      Object.defineProperty(error, "code", { get: () => { visited++; return "EIO"; } });
      return error;
    };
    const f = await failureLogFixture({ error: new AggregateError(Array.from({ length: 5 }, () => nested(3)), "parallel attempts failed") });
    try {
      await f.bridge.tick();
      const line = (await readFile(f.logPath, "utf8")).trimEnd(), record = JSON.parse(line);
      assert.ok(visited <= 20, `visited ${visited} causes`);
      assert.ok(record.causes.length <= 20); assert.equal(record.causesTruncated, true); assert.ok(line.length <= 8000);
      if (messageSize === 2000) assert.ok(record.causes.length < 20, "oversized cause lists should be shortened");
      assert.deepEqual(f.posts.at(-1).body, { action: "progress", status: "failed", errorCode: "MOCKUP_BRIDGE_OPERATION_FAILED" });
    } finally { await f.cleanup(); }
  }
});

test("oversized cause lists retain their first and last halves including the deepest reason", async () => {
  const aggregateMessages = [];
  const groups = Array.from({ length: 5 }, (_, group) => {
    const message = `branch ${group} ${"a".repeat(600)}`;
    aggregateMessages.push(message);
    return new AggregateError(Array.from({ length: 3 }, (_, child) => {
      const childMessage = `branch ${group} child ${child} ${"c".repeat(600)}`;
      aggregateMessages.push(childMessage);
      return new Error(childMessage);
    }), message);
  });
  const chainMessages = Array.from({ length: 5 }, (_, index) => `cause ${index + 1} ${"d".repeat(1900)}`);
  let chain;
  for (let index = chainMessages.length - 1; index >= 0; index--) {
    chain = chain ? new Error(chainMessages[index], { cause: chain }) : new Error(chainMessages[index]);
  }
  for (const [error, expected] of [
    [new AggregateError(groups, "parallel preparation failed"), [...aggregateMessages.slice(0, 5), ...aggregateMessages.slice(-5)]],
    [new Error("preparation failed", { cause: chain }), [chainMessages[0], chainMessages.at(-1)]],
  ]) {
    const f = await failureLogFixture({ error });
    try {
      await f.bridge.tick();
      const line = (await readFile(f.logPath, "utf8")).trimEnd(), record = JSON.parse(line);
      assert.deepEqual(record.causes.map(cause => cause.message), expected);
      assert.equal(record.causesTruncated, true);
      assert.ok(line.length <= 8000);
    } finally { await f.cleanup(); }
  }
});

test("case variants and percent-encoded filenames and key separators are redacted in their original text", async () => {
  const item = { ...session(), fileName: "folder/Client Deck.pptx" };
  const error = new Error("client deck.pptx CLIENT%20DECK.PPTX folder%2Fclient%20deck.pptx token%3Dencoded-private-token password%3Aencoded-private-password progress%20at%2012/40");
  const f = await failureLogFixture({ item, error });
  try {
    await f.bridge.tick();
    const serialized = await readFile(f.logPath, "utf8"), record = JSON.parse(serialized);
    assert.doesNotMatch(serialized, /client deck\.pptx|client%20deck\.pptx|encoded-private-token|encoded-private-password/i);
    assert.match(record.message, /progress%20at%2012\/40/);
  } finally { await f.cleanup(); }
});

test("directory, source-write, download and review-open failures record distinct stage labels", async () => {
  for (const stage of ["prepare-directory", "write-source", "download", "open-review"]) {
    const f = await failureLogFixture({
      ...(stage === "download" ? { transport: { download: async () => { throw new Error("ordinary download failure"); } } } : {}),
      ...(stage === "open-review" ? { dependencies: {
        prepare: async () => ({ status: "held", buildId: randomUUID(), workId: randomUUID(), inspection: { sourceHash: hash(source) } }),
        serve: async () => { throw new Error("ordinary editor startup failure"); },
      } } : {}),
    });
    try {
      if (stage === "prepare-directory") {
        await mkdir(path.dirname(f.logPath), { recursive: true });
        await writeFile(path.join(path.dirname(f.logPath), "s"), "blocks source directory");
      } else if (stage === "write-source") {
        await mkdir(path.join(path.dirname(f.logPath), "s", "source.pptx"), { recursive: true });
      }
      const result = await f.bridge.tick();
      assert.equal(result.claimed, true); assert.equal(result.busy, false); assert.ok(result.errorCode);
      assert.equal(JSON.parse(await readFile(f.logPath, "utf8")).stage, stage);
      assert.equal(f.events.at(-1).stage, stage);
      assert.deepEqual(f.posts.at(-1).body, { action: "progress", status: "failed", errorCode: result.errorCode });
    } finally { await f.cleanup(); }
  }
});

test("consecutive matching failures coalesce and preserve earlier diagnostics", async () => {
  const f = await failureLogFixture({ claim: async () => { throw new Error("the same claim failure"); } });
  const target = path.join(f.privateRoot, "bridge-failure.log");
  try {
    for (let index = 0; index < 3; index++) await f.bridge.tick();
    const lines = (await readFile(target, "utf8")).trimEnd().split("\n");
    assert.equal(lines.length, 1);
    const record = JSON.parse(lines[0]);
    assert.equal(record.repeated, 3); assert.equal(new Date(record.lastAt).toISOString(), record.lastAt);
    assert.ok(record.lastAt >= record.at);
  } finally { await f.cleanup(); }
});

test("the 1 MiB byte cap evicts oldest lines even below 200 lines", async () => {
  const f = await failureLogFixture({ claim: async () => { throw new Error("newest claim failure"); } });
  const target = path.join(f.privateRoot, "bridge-failure.log");
  const seeded = Array.from({ length: 70 }, (_, index) => JSON.stringify({ at: new Date().toISOString(), stage: "claim",
    code: "MOCKUP_BRIDGE_OPERATION_FAILED", message: `old ${index} ${"가".repeat(7000)}` }));
  try {
    assert.ok(Buffer.byteLength(seeded.join("\n")) > 1024 * 1024);
    await writeFile(target, seeded.join("\n") + "\n");
    await f.bridge.tick();
    const serialized = await readFile(target, "utf8"), records = serialized.trimEnd().split("\n").map(line => JSON.parse(line));
    assert.ok(Buffer.byteLength(serialized) <= 1024 * 1024); assert.ok(records.length < 71); assert.ok(records.length <= 200);
    assert.notEqual(records[0].message, JSON.parse(seeded[0]).message);
    assert.match(records.at(-2).message, /^old 69 /); assert.equal(records.at(-1).message, "newest claim failure");
    assert.equal((await readdir(f.privateRoot)).some(name => name.startsWith(".bridge-failure")), false);
  } finally { await f.cleanup(); }
});

test("the whole serialized entry stays within 8000 characters when non-stack diagnostics are large", async () => {
  const rejection = Object.fromEntries(Array.from({ length: 20 }, (_, index) => [`field${index}`, "d".repeat(500)]));
  rejection.cause = new Error("c".repeat(2000), { cause: new Error("i".repeat(2000)) });
  const f = await failureLogFixture({ error: rejection });
  try {
    await f.bridge.tick();
    const line = (await readFile(f.logPath, "utf8")).trimEnd();
    assert.ok(line.length <= 8000); assert.doesNotThrow(() => JSON.parse(line));
  } finally { await f.cleanup(); }
});

test("terminal remote sessions close live local editors, persist terminal state and free review capacity", async () => {
  for (const terminal of ["cancelled", "failed", "staged", "activated"]) {
    const temporary = await mkdtemp(path.join(os.tmpdir(), "b-")), item = session();
    const privateRoot = path.join(temporary, "WoolimWorker", "p");
    let claims = 0, remote = "review", closed = 0, prepared = 0; const posts = [];
    const bridge = await createProductionMockupBridge({ privateRoot, transport: {
      claim: async () => claims++ === 0 ? item : null, download: async () => source,
      post: async (id, body) => { posts.push(body); return body.action === "status" ? { sessionId: id, status: remote } : { ok: true }; },
      stage: async () => { throw new Error("must not stage"); },
    } }, {
      prepare: async () => { prepared++; return { status: "held", buildId: randomUUID(), workId: randomUUID(), inspection: { sourceHash: hash(source) } }; },
      serve: async () => ({ url: "http://127.0.0.1:12345", launchUrl: `http://127.0.0.1:12345/launch/${"3".repeat(64)}`, close: async () => { closed++; } }),
    });
    try {
      await bridge.tick(); remote = terminal; await bridge.tick();
      assert.equal(closed, 1); assert.equal(claims, 2); assert.equal(prepared, 1);
      assert.equal(JSON.parse(await readFile(path.join(privateRoot, item.id, "bridge-session.json"), "utf8")).state, terminal);
      assert.deepEqual(posts.map(p => p.action), ["progress", "progress", "status"]);
      await bridge.tick(); assert.equal(posts.length, 3); // Closed sessions are not polled/retried.
    } finally { await bridge.close(); await rm(temporary, { recursive: true, force: true }); }
  }
});

test("404 unowned session closes the editor, persists cancellation and claims again in the same tick", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "b-")), item = session();
  const privateRoot = path.join(temporary, "WoolimWorker", "p"), calls = [], events = [];
  let claims = 0, deleted = false, closed = 0, served = 0;
  const transport = createProductionBridgeTransport(settings, { fetch: async (url, options) => {
    if (options.method === "GET") return new Response(source);
    const body = JSON.parse(options.body);
    if (url.endsWith("/claim")) { calls.push("claim"); return json({ session: claims++ === 0 ? item : null }); }
    calls.push(body.action);
    if (body.action === "status") return deleted ? json({ error: "MOCKUP_SESSION_NOT_OWNED" }, 404) : json({ sessionId: item.id, status: "review" });
    return json({ ok: true });
  } });
  const dependencies = {
    prepare: async () => ({ status: "held", buildId: randomUUID(), workId: randomUUID(), inspection: { sourceHash: hash(source) } }),
    serve: async () => { served++; return { url: "http://127.0.0.1:12345", launchUrl: `http://127.0.0.1:12345/launch/${"3".repeat(64)}`, close: async () => { closed++; } }; },
  };
  let bridge = await createProductionMockupBridge({ privateRoot, transport, onEvent: event => events.push(event) }, dependencies);
  try {
    await bridge.tick(); deleted = true;
    const initialCalls = calls.length;
    assert.deepEqual(await bridge.tick(), { claimed: false, busy: false });
    assert.deepEqual(calls.slice(initialCalls), ["status", "claim"]);
    assert.equal(closed, 1); assert.equal(claims, 2);
    assert.deepEqual(events.at(-1), { code: "MOCKUP_REVIEW_CLOSED", sessionId: item.id });
    assert.equal(JSON.parse(await readFile(path.join(privateRoot, item.id, "bridge-session.json"), "utf8")).state, "cancelled");
    await bridge.tick();
    assert.deepEqual(calls.slice(initialCalls), ["status", "claim", "claim"]); // Removed active sessions are not polled again.
    await bridge.close();
    bridge = await createProductionMockupBridge({ privateRoot, transport }, dependencies);
    const beforeResume = calls.length;
    assert.deepEqual(await bridge.resume(), { resumed: 0 });
    assert.equal(calls.length, beforeResume); assert.equal(served, 1);
  } finally { await bridge.close(); await rm(temporary, { recursive: true, force: true }); }
});

test("temporary status failure keeps its editor while checking other sessions and claiming new work", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "b-")), items = [session(), session()];
  const privateRoot = path.join(temporary, "WoolimWorker", "p"), calls = [], events = [], closed = [];
  let claims = 0, unavailable = false, served = 0;
  const bridge = await createProductionMockupBridge({ privateRoot, onEvent: event => events.push(event), transport: {
    claim: async () => { calls.push("claim"); return items[claims++] ?? null; }, download: async () => source,
    post: async (id, body) => {
      if (body.action !== "status") return { ok: true };
      calls.push(id);
      if (unavailable && id === items[0].id) throw new Error("MOCKUP_BRIDGE_OPERATION_FAILED");
      return { sessionId: id, status: unavailable ? "cancelled" : "review" };
    },
    stage: async () => { throw new Error("must not stage"); },
  } }, {
    prepare: async () => ({ status: "held", buildId: randomUUID(), workId: randomUUID(), inspection: { sourceHash: hash(source) } }),
    serve: async () => { const index = served++; return { url: "http://127.0.0.1:12345", launchUrl: `http://127.0.0.1:12345/launch/${"3".repeat(64)}`, close: async () => { closed.push(index); } }; },
  });
  try {
    await bridge.tick(); await bridge.tick(); unavailable = true;
    const initialCalls = calls.length;
    assert.deepEqual(await bridge.tick(), { claimed: false, busy: false });
    assert.deepEqual(calls.slice(initialCalls), [items[0].id, items[1].id, "claim"]);
    assert.deepEqual(closed, [1]); assert.equal(claims, 3);
    assert.ok(events.some(event => event.code === "MOCKUP_BRIDGE_OPERATION_FAILED" && event.sessionId === items[0].id));
    assert.equal(JSON.parse(await readFile(path.join(privateRoot, items[0].id, "bridge-session.json"), "utf8")).state, "review");
    unavailable = false;
    await bridge.tick();
    assert.deepEqual(calls.slice(initialCalls), [items[0].id, items[1].id, "claim", items[0].id, "claim"]);
    assert.deepEqual(closed, [1]);
  } finally { await bridge.close(); await rm(temporary, { recursive: true, force: true }); }
});

test("resume checks cancellation before source access and never reopens a cancelled editor", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "b-")), item = session();
  const privateRoot = path.join(temporary, "WoolimWorker", "p");
  let claimed = false, remote = "review", served = 0; const posts = [];
  const transport = {
    claim: async () => { if (claimed) return null; claimed = true; return item; }, download: async () => source,
    post: async (id, body) => { posts.push(body); return body.action === "status" ? { sessionId: id, status: remote } : { ok: true }; },
    stage: async () => { throw new Error("must not stage"); },
  };
  const dependencies = {
    prepare: async () => ({ status: "held", buildId: randomUUID(), workId: randomUUID(), inspection: { sourceHash: hash(source) } }),
    serve: async () => { served++; return { url: "http://127.0.0.1:12345", launchUrl: `http://127.0.0.1:12345/launch/${"3".repeat(64)}`, close: async () => {} }; },
  };
  let bridge = await createProductionMockupBridge({ privateRoot, transport }, dependencies);
  try {
    await bridge.tick(); await bridge.close(); remote = "cancelled";
    await rm(path.join(privateRoot, item.id, "s", "source.pptx"));
    bridge = await createProductionMockupBridge({ privateRoot, transport }, dependencies);
    assert.deepEqual(await bridge.resume(), { resumed: 0 }); assert.equal(served, 1);
    assert.equal(posts.at(-1).action, "status");
    assert.equal(JSON.parse(await readFile(path.join(privateRoot, item.id, "bridge-session.json"), "utf8")).state, "cancelled");
  } finally { await bridge.close(); await rm(temporary, { recursive: true, force: true }); }
});

test("invalid status keeps the live editor and still claims another session", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "b-")), item = session();
  const privateRoot = path.join(temporary, "WoolimWorker", "p");
  let claims = 0, closed = 0; const posts = [], events = [];
  const bridge = await createProductionMockupBridge({ privateRoot, onEvent: event => events.push(event), transport: {
    claim: async () => claims++ === 0 ? item : null, download: async () => source,
    post: async (id, body) => { posts.push(body); return body.action === "status" ? { sessionId: randomUUID(), status: "cancelled" } : { ok: true }; },
    stage: async () => { throw new Error("must not stage"); },
  } }, {
    prepare: async () => ({ status: "held", buildId: randomUUID(), workId: randomUUID(), inspection: { sourceHash: hash(source) } }),
    serve: async () => ({ url: "http://127.0.0.1:12345", launchUrl: `http://127.0.0.1:12345/launch/${"3".repeat(64)}`, close: async () => { closed++; } }),
  });
  try {
    await bridge.tick(); const result = await bridge.tick();
    assert.deepEqual(result, { claimed: false, busy: false }); assert.equal(closed, 0); assert.equal(claims, 2);
    assert.deepEqual(events.at(-1), { code: "MOCKUP_BRIDGE_STATUS_INVALID", sessionId: item.id, stage: "review-poll" });
    assert.equal(posts.some(p => p.status === "failed"), false);
    assert.equal(JSON.parse(await readFile(path.join(privateRoot, item.id, "bridge-session.json"), "utf8")).state, "review");
  } finally { await bridge.close(); await rm(temporary, { recursive: true, force: true }); }
});

async function preparationBridgeFixture(options = {}) {
  // Leave room for the generation suffix under the actual Windows COM limit.
  // A short repository test root also stays within the writable workspace sandbox.
  const fixtureRoot = process.platform === "win32" ? fileURLToPath(new URL("../../../.t/", import.meta.url)) : os.tmpdir();
  await mkdir(fixtureRoot, { recursive: true });
  const temporary = await mkdtemp(path.join(fixtureRoot, "b-")), item = session();
  const privateRoot = path.join(temporary, "WoolimWorker", "p"), oldBuild = randomUUID(), newBuild = randomUUID();
  const oldWork = randomUUID(), newWork = randomUUID(), posts = [], events = [], serverInputs = [], closed = [], prepareInputs = [], reviewIdentities = [], redactionInputs = [];
  let claimed = false, validations = 0, redactions = 0;
  const state = { remote: "review", reopen: false, issueCount: 0 };
  const transport = {
    claim: async () => { if (claimed) return null; claimed = true; return item; }, download: async () => source,
    post: async (id, body) => {
      posts.push(body);
      if (body.action === "status") return { sessionId: id, status: state.remote, reopenRequested: state.reopen };
      if (options.rejectNewUrl && body.localReviewUrl?.includes("12342")) throw new Error("MOCKUP_BRIDGE_SERVER_REJECTED");
      if (body.action === "progress" && body.status === "review") state.reopen = false;
      return { ok: true };
    }, stage: async (...args) => { if (options.onStage) return options.onStage(...args); throw new Error("must not stage"); },
  };
  const dependencies = {
    prepare: async input => {
      prepareInputs.push(input); await mkdir(input.workRoot, { recursive: true });
      await writeFile(path.join(input.workRoot, "synthetic-marker"), prepareInputs.length === 1 ? "original-build" : "new-private-attempt");
      if (prepareInputs.length > 1) await options.onReprepare?.(input);
      return { status: prepareInputs.length === 1 ? "held" : "ready_for_local_review", buildId: prepareInputs.length === 1 ? oldBuild : newBuild,
        workId: prepareInputs.length === 1 ? oldWork : newWork, inspection: { sourceHash: hash(source) }, selection: { selected: [1, 2], reserves: [3] } };
    },
    redact: async input => { redactions++; redactionInputs.push(input); return []; },
    withSnapshot: async (_identity, _input, operation) => {
      if (!options.snapshot) throw new Error("unexpected snapshot request");
      return operation(options.snapshot);
    },
    serve: async input => {
      serverInputs.push(input); const index = serverInputs.length, url = `http://127.0.0.1:${12340 + index}`;
      return { url, launchUrl: `${url}/launch/${"3".repeat(64)}`, close: async () => {
        closed.push(index); if (options.rejectRetiredClose && index === 1) throw new Error("ordinary retired server close failure");
      },
        ...(options.noReopen ? {} : { issueLaunchUrl: () => { state.issueCount++; return `${url}/launch/${"4".repeat(64)}`; } }) };
    },
    review: {
      get: async identity => { reviewIdentities.push(identity); return { buildId: identity.buildId }; },
      prepareEvidence: async () => ({ buildId: oldBuild }),
      readEvidence: async () => Buffer.from("synthetic evidence"),
      apply: async (_identity, request) => { validations++; if (options.rejectFinalValidation && validations === 2) throw new Error("PREPARATION_REVIEW_STALE");
        return { artworkReviews: [], ...(request.selectedSlideNumbers?.length ? { selectedSlideNumbers: request.selectedSlideNumbers } : {}),
          expectedCurrentBuild: { buildId: oldBuild, revision: 7, sourceHash: hash(source) } }; },
    },
  };
  const bridge = await createProductionMockupBridge({ privateRoot, transport, onEvent: event => events.push(event) }, dependencies);
  await bridge.tick();
  const recordPath = path.join(privateRoot, item.id, "bridge-session.json");
  return { bridge, transport, dependencies, temporary, item, privateRoot, recordPath, oldBuild, newBuild, oldWork, newWork, posts, events, serverInputs, closed, prepareInputs, reviewIdentities, redactionInputs, state,
    redactions: () => redactions, validations: () => validations,
    request: { expectedCurrentBuild: { buildId: oldBuild, revision: 7, sourceHash: hash(source) }, artworkReviews: [] },
    cleanup: async () => { await bridge.close(); await rm(temporary, { recursive: true, force: true }); } };
}

test("explicit preparation review applies into a fresh generation and swaps editor only after verified success", async () => {
  const f = await preparationBridgeFixture();
  try {
    const originalRecord = JSON.parse(await readFile(f.recordPath, "utf8"));
    const result = await f.serverInputs[0].preparationReview.apply(f.request);
    assert.equal(result.applied, true); assert.equal(result.buildId, f.newBuild); assert.match(result.launchUrl, /12342\/launch\//);
    const record = JSON.parse(await readFile(f.recordPath, "utf8"));
    assert.equal(record.buildId, f.newBuild); assert.equal(record.workId, f.newWork); assert.match(record.workDirectory, /^w[a-f0-9]{8}$/);
    assert.equal(record.sourceHash, originalRecord.sourceHash); assert.equal(record.workItemId, originalRecord.workItemId);
    assert.notEqual(f.prepareInputs[1].workRoot, f.prepareInputs[0].workRoot); assert.equal(f.prepareInputs[1].expectedCurrentBuild, undefined);
    assert.equal(await readFile(path.join(f.prepareInputs[0].workRoot, "synthetic-marker"), "utf8"), "original-build");
    assert.equal(f.redactions(), 1); assert.equal(f.validations(), 2); assert.deepEqual(f.closed, []);
    const carryStoreRoot = path.join(f.temporary, "WoolimWorker", "redaction-carry");
    assert.equal(f.redactionInputs[0].carryStoreRoot, carryStoreRoot);
    assert.ok(f.serverInputs.every(input => input.carryStoreRoot === carryStoreRoot));
    await assert.rejects(f.serverInputs[0].preparationReview.get(), /REVIEW_STALE/);
    await f.serverInputs[1].preparationReview.get(); assert.equal(f.reviewIdentities.at(-1).workRoot, f.prepareInputs[1].workRoot);
    await f.bridge.tick(); assert.deepEqual(f.closed, [1]);
  } finally { await f.cleanup(); }
});

test("a failed retired-server close is logged once, skipped by later ticks and retried at shutdown", async () => {
  const f = await preparationBridgeFixture({ rejectRetiredClose: true });
  try {
    await f.serverInputs[0].preparationReview.apply(f.request);
    assert.deepEqual(await f.bridge.tick(), { claimed: false, busy: false });
    assert.deepEqual(f.closed, [1]);
    const logPath = path.join(f.privateRoot, f.item.id, "bridge-failure.log");
    const record = JSON.parse(await readFile(logPath, "utf8"));
    assert.equal(record.stage, "cleanup-retired"); assert.equal(record.message, "ordinary retired server close failure");
    assert.deepEqual(await f.bridge.tick(), { claimed: false, busy: false });
    assert.deepEqual(f.closed, [1]);
    assert.equal((await readFile(logPath, "utf8")).trimEnd().split("\n").length, 1);
    await assert.doesNotReject(f.bridge.close());
    assert.equal(f.closed.filter(index => index === 1).length, 2);
    assert.equal(f.closed.filter(index => index === 2).length, 1);
    await f.bridge.close(); // Failed shutdown retries are swallowed and all handle collections are cleared.
    assert.equal(f.closed.filter(index => index === 1).length, 2);
  } finally { await f.cleanup(); }
});

test("resume skips abandoned session folders with no record without creating diagnostics or events", async () => {
  const f = await failureLogFixture();
  try {
    const abandoned = path.join(f.privateRoot, f.item.id);
    await mkdir(path.join(abandoned, "s"), { recursive: true });
    await writeFile(path.join(abandoned, "s", "source.pptx"), source);
    assert.deepEqual(await f.bridge.resume(), { resumed: 0 });
    assert.deepEqual(await readdir(abandoned), ["s"]);
    await assert.rejects(readFile(f.logPath), { code: "ENOENT" });
    assert.deepEqual(f.events, []); assert.deepEqual(f.posts, []);
  } finally { await f.cleanup(); }
});

test("resume failures record the resume stage in diagnostics and the public event", async () => {
  const f = await preparationBridgeFixture(); let resumed;
  try {
    await f.bridge.close();
    await writeFile(path.join(f.privateRoot, f.item.id, "s", "source.pptx"), "PKchanged-before-resume");
    resumed = await createProductionMockupBridge({ privateRoot: f.privateRoot, transport: f.transport,
      onEvent: event => f.events.push(event) }, f.dependencies);
    assert.deepEqual(await resumed.resume(), { resumed: 0 });
    const record = JSON.parse(await readFile(path.join(f.privateRoot, f.item.id, "bridge-failure.log"), "utf8"));
    assert.equal(record.stage, "resume"); assert.equal(record.code, "MOCKUP_SOURCE_HASH_CHANGED");
    assert.deepEqual(f.events.at(-1), { code: "MOCKUP_SOURCE_HASH_CHANGED", sessionId: f.item.id, stage: "resume" });
    assert.equal(f.posts.some(post => post.status === "failed"), false);
  } finally { await resumed?.close(); await f.cleanup(); }
});

test("active review polling failures retain local diagnostics without marking the session failed", async () => {
  const f = await preparationBridgeFixture();
  try {
    const originalPost = f.transport.post;
    f.transport.post = async (id, body) => {
      if (body.action === "status") throw new Error("ordinary review status connection failure");
      return originalPost(id, body);
    };
    assert.deepEqual(await f.bridge.tick(), { claimed: false, busy: false });
    const record = JSON.parse(await readFile(path.join(f.privateRoot, f.item.id, "bridge-failure.log"), "utf8"));
    assert.equal(record.stage, "review-poll"); assert.equal(record.message, "ordinary review status connection failure");
    assert.deepEqual(f.events.at(-1), { code: "MOCKUP_BRIDGE_OPERATION_FAILED", sessionId: f.item.id, stage: "review-poll" });
    assert.equal(f.posts.some(post => post.status === "failed"), false); assert.deepEqual(f.closed, []);
  } finally { await f.cleanup(); }
});

test("manual preparation selection reaches only the fresh generation and empty selection keeps automatic defaults", async () => {
  for (const selectedSlideNumbers of [[1, 2, 3, 4, 5, 6, 10, 14], []]) {
    const f = await preparationBridgeFixture();
    try {
      await f.serverInputs[0].preparationReview.apply({ ...f.request, selectedSlideNumbers });
      assert.equal(f.prepareInputs[0].selectedSlideNumbers, undefined);
      assert.deepEqual(f.prepareInputs[1].selectedSlideNumbers, selectedSlideNumbers.length ? selectedSlideNumbers : undefined);
      assert.notEqual(f.prepareInputs[0].workRoot, f.prepareInputs[1].workRoot);
      assert.equal(f.validations(), 2);
      assert.equal(await readFile(path.join(f.prepareInputs[0].workRoot, "synthetic-marker"), "utf8"), "original-build");
    } finally { await f.cleanup(); }
  }
});

test("failed preparation, stale old evidence or failed review URL publication preserves original record/editor/artifacts", async () => {
  for (const options of [{ error: /POWERPOINT_BUSY/, onReprepare: async () => { throw new Error("POWERPOINT_BUSY"); } },
    { error: /PREPARATION_REVIEW_STALE/, rejectFinalValidation: true }, { error: /MOCKUP_BRIDGE_SERVER_REJECTED/, rejectNewUrl: true },
    { error: /MOCKUP_SOURCE_HASH_CHANGED/, onReprepare: async input => { await writeFile(input.sourcePath, "PKchanged-during-preparation"); } }]) {
    const f = await preparationBridgeFixture(options);
    try {
      const before = await readFile(f.recordPath, "utf8");
      await assert.rejects(f.serverInputs[0].preparationReview.apply(f.request), options.error);
      assert.equal(await readFile(f.recordPath, "utf8"), before);
      assert.equal(await readFile(path.join(f.prepareInputs[0].workRoot, "synthetic-marker"), "utf8"), "original-build");
      assert.equal((await f.serverInputs[0].preparationReview.get()).buildId, f.oldBuild);
      assert.equal(f.closed.includes(1), false); assert.equal(f.posts.some(p => p.status === "failed"), false);
    } finally { await f.cleanup(); }
  }
});

test("restarted daemon resumes the accepted generation without reconversion and rejects arbitrary work directory", async () => {
  const f = await preparationBridgeFixture(); let resumed;
  try {
    await f.serverInputs[0].preparationReview.apply(f.request); await f.bridge.close();
    resumed = await createProductionMockupBridge({ privateRoot: f.privateRoot, transport: f.transport }, f.dependencies);
    assert.deepEqual(await resumed.resume(), { resumed: 1 });
    assert.equal(f.serverInputs.at(-1).root, f.prepareInputs[1].workRoot); assert.equal(f.serverInputs.at(-1).buildId, f.newBuild);
    assert.equal(f.prepareInputs.length, 2); await resumed.close();
    const record = JSON.parse(await readFile(f.recordPath, "utf8")); record.workDirectory = "../other";
    await writeFile(f.recordPath, JSON.stringify(record));
    resumed = await createProductionMockupBridge({ privateRoot: f.privateRoot, transport: f.transport }, f.dependencies);
    assert.deepEqual(await resumed.resume(), { resumed: 0 }); assert.equal(f.prepareInputs.length, 2);
  } finally { await resumed?.close(); await f.cleanup(); }
});

test("preparation actions serialize and uploading sessions cannot change selection or source format", async () => {
  let release, started; const waiting = new Promise(resolve => { release = resolve; }), running = new Promise(resolve => { started = resolve; });
  const f = await preparationBridgeFixture({ onReprepare: async () => { started(); await waiting; } });
  try {
    f.state.remote = "uploading";
    await assert.rejects(f.serverInputs[0].preparationReview.apply(f.request), /REVIEW_NOT_EDITABLE/); assert.equal(f.prepareInputs.length, 1);
    f.state.remote = "review"; const pending = f.serverInputs[0].preparationReview.apply(f.request); await running;
    await assert.rejects(f.serverInputs[0].preparationReview.apply(f.request), /PREPARATION_BUSY/);
    assert.deepEqual(await f.bridge.tick(), { claimed: false, busy: true }); release(); await pending;
    assert.equal(f.prepareInputs.length, 2);
  } finally { release(); await f.cleanup(); }
});

test("explicit reopen rotates only launch token with no preparation, source download or record mutation", async () => {
  const f = await preparationBridgeFixture();
  try {
    const before = await readFile(f.recordPath, "utf8"), initial = f.posts.length;
    f.state.remote = "uploading"; f.state.reopen = true; await f.bridge.tick();
    assert.equal(f.state.issueCount, 1); assert.equal(f.prepareInputs.length, 1); assert.equal(f.serverInputs.length, 1);
    assert.equal(await readFile(f.recordPath, "utf8"), before);
    assert.deepEqual(f.posts.slice(initial).map(p => p.action), ["status", "progress"]);
    assert.equal(f.posts.at(-1).sourceHash, hash(source)); assert.match(f.posts.at(-1).localReviewUrl, /4{64}$/);
  } finally { await f.cleanup(); }
});

test("missing local token-rotation feature fails safely without conversion or requeue", async () => {
  const f = await preparationBridgeFixture({ noReopen: true });
  try {
    f.state.reopen = true; const result = await f.bridge.tick();
    assert.deepEqual(result, { claimed: false, busy: false }); assert.equal(f.prepareInputs.length, 1);
    assert.deepEqual(f.events.at(-1), { code: "MOCKUP_BRIDGE_REOPEN_UNAVAILABLE", sessionId: f.item.id, stage: "review-poll" });
    assert.equal(f.posts.some(p => p.status === "failed"), false); assert.deepEqual(f.closed, []);
  } finally { await f.cleanup(); }
});

test("verified snapshot upload holds exclusive preparation lock through record commit", async () => {
  let release, started;
  const waiting = new Promise(resolve => { release = resolve; }), running = new Promise(resolve => { started = resolve; });
  const options = { snapshot: snapshotFixture(), onStage: async item => { started(); await waiting; return { sessionId: item.id, staged: true }; } };
  const f = await preparationBridgeFixture(options);
  options.snapshot.descriptor.localWorkId = f.oldWork;
  try {
    const pending = f.serverInputs[0].productionBridge.stage(options.snapshot.snapshotHash); await running;
    const postsBefore = f.posts.length, preparedBefore = f.prepareInputs.length;
    await assert.rejects(f.serverInputs[0].preparationReview.prepareEvidence({}), /PREPARATION_BUSY/);
    await assert.rejects(f.serverInputs[0].preparationReview.apply(f.request), /PREPARATION_BUSY/);
    await assert.rejects(f.serverInputs[0].productionBridge.stage(options.snapshot.snapshotHash), /PREPARATION_BUSY/);
    assert.deepEqual(await f.bridge.tick(), { claimed: false, busy: true });
    assert.equal(f.posts.length, postsBefore); assert.equal(f.prepareInputs.length, preparedBefore); assert.equal(f.validations(), 0);
    release(); await pending;
    assert.equal(JSON.parse(await readFile(f.recordPath, "utf8")).state, "staged");
    assert.deepEqual(await f.bridge.tick(), { claimed: false, busy: false });
    assert.deepEqual(f.closed, [1]);
  } finally { release(); await f.cleanup(); }
});

test("failed snapshot upload releases preparation lock and preserves review record", async () => {
  const options = { snapshot: snapshotFixture(), onStage: async () => { throw new Error("MOCKUP_BRIDGE_UPLOAD_FAILED"); } };
  const f = await preparationBridgeFixture(options); options.snapshot.descriptor.localWorkId = f.oldWork;
  try {
    const before = await readFile(f.recordPath, "utf8");
    await assert.rejects(f.serverInputs[0].productionBridge.stage(options.snapshot.snapshotHash), /MOCKUP_BRIDGE_UPLOAD_FAILED/);
    assert.equal(await readFile(f.recordPath, "utf8"), before); assert.deepEqual(f.closed, []);
    assert.deepEqual(await f.bridge.tick(), { claimed: false, busy: false });
    assert.deepEqual(await f.serverInputs[0].preparationReview.prepareEvidence({}), { buildId: f.oldBuild });
    assert.equal(f.prepareInputs.length, 1);
  } finally { await f.cleanup(); }
});

function sourceDownloadClock(t) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.UTC(2026, 11, 1) });
  return async (milliseconds = 0) => {
    t.mock.timers.tick(milliseconds);
    // Flush the fetch, stream reader and retry continuations before advancing again.
    for (let index = 0; index < 30; index++) await Promise.resolve();
  };
}

test("source download aborts missing response headers after thirty seconds and retries three attempts", async t => {
  const advance = sourceDownloadClock(t), calls = [];
  const transport = createProductionBridgeTransport(settings, { fetch: async (url, options) => {
    calls.push({ url, options, at: Date.now() });
    return new Promise(() => {}); // Enforce the deadline even when fetch ignores abort.
  } });
  let settled = false;
  const pending = transport.download(session()).catch(error => { settled = true; return error; });
  await advance();
  for (let attempt = 0; attempt < 3; attempt++) {
    assert.equal(calls.length, attempt + 1);
    await advance(29_999);
    assert.equal(settled, false); assert.equal(calls[attempt].options.signal.aborted, false);
    await advance(1);
    assert.equal(calls[attempt].options.signal.aborted, true);
    assert.equal(calls[attempt].options.signal.reason.message, "MOCKUP_BRIDGE_SOURCE_CONNECT_TIMEOUT");
    if (attempt < 2) {
      await advance(1_999); assert.equal(calls.length, attempt + 1);
      await advance(1);
    }
  }
  const error = await pending;
  assert.equal(error.message, "MOCKUP_BRIDGE_SOURCE_CONNECT_TIMEOUT");
  assert.equal(publicProductionBridgeError(error), "MOCKUP_BRIDGE_SOURCE_CONNECT_TIMEOUT");
  assert.equal(error.attempts, 3); assert.equal(error.downloadedBytes, 0); assert.equal(error.elapsedMs, 94_000);
  assert.deepEqual(calls.map(call => call.at - calls[0].at), [0, 32_000, 64_000]);
  t.mock.timers.runAll(); await advance(); assert.equal(calls.length, 3);
});

test("source download clears the connection deadline after headers at twenty-five seconds and accepts a five-minute body", async t => {
  const advance = sourceDownloadClock(t), calls = [];
  let controller, settled = false;
  const transport = createProductionBridgeTransport(settings, { fetch: async (url, options) => {
    calls.push({ url, options });
    await new Promise(resolve => setTimeout(resolve, 25_000));
    return new Response(new ReadableStream({ start(value) { controller = value; } }));
  } });
  const pending = transport.download(session()).finally(() => { settled = true; });
  await advance(24_999); assert.equal(controller, undefined); assert.equal(settled, false);
  await advance(1); assert.ok(controller);
  for (let index = 0; index < 10; index++) {
    await advance(30_000);
    assert.equal(settled, false); assert.equal(calls[0].options.signal.aborted, false);
    controller.enqueue(source.subarray(Math.floor(index * source.length / 10), Math.floor((index + 1) * source.length / 10)));
    await advance();
  }
  controller.close(); await advance();
  assert.deepEqual(await pending, source);
  assert.equal(calls.length, 1); assert.equal(Date.now() - Date.UTC(2026, 11, 1), 325_000);
  t.mock.timers.runAll(); await advance();
  assert.equal(calls[0].options.signal.aborted, false, "all completed download timers must be cleared");
});

test("source download gives a hanging redirect request its own thirty-second connection deadline", async t => {
  const advance = sourceDownloadClock(t), item = session(), calls = [];
  const redirectUrl = "https://other.supabase.co/source.pptx";
  const transport = createProductionBridgeTransport(settings, { fetch: async (url, options) => {
    calls.push({ url, options, at: Date.now() });
    if (calls.length === 1) {
      await new Promise(resolve => setTimeout(resolve, 25_000));
      return new Response(null, { status: 302, headers: { location: redirectUrl } });
    }
    if (calls.length === 2) return new Promise(() => {});
    return new Response(source);
  } });
  const pending = transport.download(item); await advance();
  await advance(25_000); assert.equal(calls.length, 2);
  await advance(29_999);
  assert.equal(calls.length, 2); assert.equal(calls[1].options.signal.aborted, false);
  await advance(1);
  assert.equal(calls[1].options.signal.aborted, true);
  assert.equal(calls[1].options.signal.reason.message, "MOCKUP_BRIDGE_SOURCE_CONNECT_TIMEOUT");
  await advance(1_999); assert.equal(calls.length, 2);
  await advance(1);
  assert.deepEqual(await pending, source);
  assert.deepEqual(calls.map(call => call.url), [item.sourceUrl, redirectUrl, item.sourceUrl]);
  assert.deepEqual(calls.map(call => call.at - calls[0].at), [0, 25_000, 57_000]);
  assert.deepEqual(calls.map(call => call.options.headers.Authorization), [item.sourceAuthorization, undefined, item.sourceAuthorization]);
  t.mock.timers.runAll(); await advance(); assert.equal(calls[2].options.signal.aborted, false);
});

test("source download accepts continuous slow progress beyond three minutes and clears its timers", async t => {
  const advance = sourceDownloadClock(t), calls = [];
  let controller, settled = false;
  const transport = createProductionBridgeTransport(settings, { fetch: async (url, options) => {
    calls.push({ url, options });
    return new Response(new ReadableStream({ start(value) { controller = value; } }));
  } });
  const pending = transport.download(session()).finally(() => { settled = true; });
  await advance();
  for (let index = 0; index < source.length; index++) {
    await advance(30_000);
    assert.equal(settled, false);
    controller.enqueue(source.subarray(index, index + 1));
    await advance();
  }
  controller.close(); await advance();
  assert.deepEqual(await pending, source);
  assert.equal(calls.length, 1);
  assert.ok(Date.now() - Date.UTC(2026, 11, 1) > 180_000);
  t.mock.timers.runAll(); await advance();
  assert.equal(calls[0].options.signal.aborted, false, "completed download must clear both deadline and idle timers");
});

test("source download stalls after sixty seconds without bytes and empty chunks do not reset progress", async t => {
  const advance = sourceDownloadClock(t), streams = [], calls = [];
  const transport = createProductionBridgeTransport(settings, { fetch: async (url, options) => {
    calls.push({ url, options });
    return new Response(new ReadableStream({ start(controller) {
      streams.push(controller); controller.enqueue(source.subarray(0, 2));
    } }));
  } });
  const pending = transport.download(session()).catch(error => error);
  await advance();
  for (let attempt = 0; attempt < 3; attempt++) {
    assert.equal(calls.length, attempt + 1);
    await advance(59_000);
    streams[attempt].enqueue(new Uint8Array(0)); await advance();
    assert.equal(calls[attempt].options.signal.aborted, false);
    await advance(1_000);
    assert.equal(calls[attempt].options.signal.aborted, true);
    if (attempt < 2) {
      await advance(1_999); assert.equal(calls.length, attempt + 1);
      await advance(1);
    }
  }
  const error = await pending;
  assert.equal(error.message, "MOCKUP_BRIDGE_SOURCE_DOWNLOAD_STALLED");
  assert.equal(publicProductionBridgeError(error), "MOCKUP_BRIDGE_SOURCE_DOWNLOAD_STALLED");
  assert.equal(error.attempts, 3); assert.equal(error.downloadedBytes, 6); assert.equal(error.elapsedMs, 184_000);
  t.mock.timers.runAll(); await advance(); assert.equal(calls.length, 3);
});

test("source download retries timeout twice and records three attempts without changing public failure values", async t => {
  const advance = sourceDownloadClock(t), calls = [];
  const transport = createProductionBridgeTransport(settings, { fetch: async (url, options) => {
    calls.push({ url, options });
    await new Promise(resolve => setTimeout(resolve, 1_000));
    throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
  } });
  const pending = transport.download(session()).catch(error => error);
  await advance();
  for (let attempt = 0; attempt < 3; attempt++) {
    await advance(1_000);
    assert.equal(calls.length, attempt + 1);
    if (attempt < 2) {
      await advance(1_999); assert.equal(calls.length, attempt + 1);
      await advance(1);
    }
  }
  const error = await pending;
  assert.equal(error.message, "MOCKUP_BRIDGE_OPERATION_FAILED");
  assert.equal(error.cause.name, "TimeoutError");
  assert.equal(error.attempts, 3); assert.equal(error.downloadedBytes, 0); assert.equal(error.elapsedMs, 7_000);
  const f = await failureLogFixture({ transport: { download: async () => { throw error; } } });
  try {
    assert.deepEqual(await f.bridge.tick(), { claimed: true, busy: false, errorCode: "MOCKUP_BRIDGE_OPERATION_FAILED" });
    assert.deepEqual(f.posts, [{ id: f.item.id, body: { action: "progress", status: "failed", errorCode: "MOCKUP_BRIDGE_OPERATION_FAILED" } }]);
    assert.deepEqual(f.events, [{ code: "MOCKUP_BRIDGE_OPERATION_FAILED", sessionId: f.item.id, stage: "download" }]);
    const record = JSON.parse(await readFile(f.logPath, "utf8"));
    assert.equal(record.attempts, 3); assert.equal(record.downloadedBytes, 0); assert.equal(record.elapsedMs, 7_000);
    assert.ok(record.causes.some(cause => cause.name === "TimeoutError"));
    await f.bridge.tick(); assert.equal(f.posts.length, 1, "failed request is not automatically requeued");
  } finally { await f.cleanup(); }
});

test("source download retries 503 with a two-second pause and succeeds on its third attempt", async t => {
  const advance = sourceDownloadClock(t), calls = [];
  const transport = createProductionBridgeTransport(settings, { fetch: async (url, options) => {
    calls.push({ url, options, at: Date.now() });
    return calls.length < 3 ? new Response("unavailable", { status: 503 }) : new Response(source);
  } });
  const pending = transport.download(session()); await advance();
  await advance(1_999); assert.equal(calls.length, 1);
  await advance(1); assert.equal(calls.length, 2);
  await advance(1_999); assert.equal(calls.length, 2);
  await advance(1);
  assert.deepEqual(await pending, source);
  assert.deepEqual(calls.map(call => call.at - calls[0].at), [0, 2_000, 4_000]);
  assert.ok(calls.every(call => call.options.headers.Range === undefined));
});

test("source download never retries client responses, invalid sources, signature/hash failures or oversized bodies", async t => {
  const advance = sourceDownloadClock(t);
  const cases = [
    ...[400, 404, 429, 499].map(status => ({ response: () => new Response("rejected", { status }), code: "MOCKUP_BRIDGE_SOURCE_DOWNLOAD_FAILED" })),
    { response: () => new Response("not a PPTX"), code: "MOCKUP_BRIDGE_SOURCE_NOT_PPTX" },
    { response: () => new Response("PKdifferent"), code: "MOCKUP_SOURCE_HASH_CHANGED" },
    { response: () => new Response("x", { headers: { "content-length": String(256 * 1024 * 1024 + 1) } }), code: "MOCKUP_BRIDGE_RESPONSE_TOO_LARGE" },
    { response: () => new Response(null, { status: 302 }), code: "MOCKUP_BRIDGE_DOWNLOAD_REDIRECT_REJECTED" },
    { response: () => new Response(null, { status: 302, headers: { location: "https://[" } }), code: "MOCKUP_BRIDGE_OPERATION_FAILED" },
    { response: () => new Response(null, { status: 302, headers: { location: "http://127.0.0.1/source.pptx" } }), code: "MOCKUP_BRIDGE_DOWNLOAD_HOST_REJECTED" },
    { response: () => new Response(null, { status: 302, headers: { location: "/redirect-again" } }), code: "MOCKUP_BRIDGE_DOWNLOAD_REDIRECT_REJECTED", expectedCalls: 4 },
    { sourceUrl: "not a URL", code: "MOCKUP_BRIDGE_DOWNLOAD_URL_INVALID" },
    { sourceUrl: "https://evil.example/source.pptx", code: "MOCKUP_BRIDGE_DOWNLOAD_HOST_REJECTED" },
  ];
  for (const entry of cases) {
    let calls = 0;
    const transport = createProductionBridgeTransport(settings, { fetch: async () => { calls++; return entry.response(); } });
    const error = await transport.download({ ...session(), ...(entry.sourceUrl ? { sourceUrl: entry.sourceUrl } : {}) }).catch(error => error);
    assert.equal(error.message, entry.code);
    const expectedCalls = entry.expectedCalls ?? (entry.sourceUrl ? 0 : 1);
    assert.equal(calls, expectedCalls);
    t.mock.timers.runAll(); await advance();
    assert.equal(calls, expectedCalls);
  }
});

test("source download restarts partial network failures at the original URL without resuming bytes or leaking authorization", async t => {
  const advance = sourceDownloadClock(t), item = session(), calls = [];
  const transport = createProductionBridgeTransport(settings, { fetch: async (url, options) => {
    calls.push({ url, options });
    if (calls.length === 1) return new Response(null, { status: 302, headers: { location: "https://other.supabase.co/source.pptx" } });
    if (calls.length === 2) return new Response(new ReadableStream({ start(controller) {
      controller.enqueue(Buffer.from("PKpartial-before-network-error"));
      setTimeout(() => controller.error(new TypeError("socket terminated")), 1_000);
    } }));
    return new Response(source);
  } });
  const pending = transport.download(item); await advance();
  await advance(1_000); assert.equal(calls.length, 2);
  await advance(2_000);
  assert.deepEqual(await pending, source, "a retry must discard the previous partial body before checking the hash");
  assert.deepEqual(calls.map(call => call.url), [item.sourceUrl, "https://other.supabase.co/source.pptx", item.sourceUrl]);
  assert.deepEqual(calls.map(call => call.options.headers.Authorization), [item.sourceAuthorization, undefined, item.sourceAuthorization]);
  assert.ok(calls.every(call => call.options.headers.Range === undefined));
});

test("source download applies one 600-second deadline to the entire redirect chain", async t => {
  const advance = sourceDownloadClock(t), item = session(), calls = [];
  let controller;
  const transport = createProductionBridgeTransport(settings, { fetch: async (url, options) => {
    calls.push({ url, options });
    if (calls.length === 1) {
      await new Promise(resolve => setTimeout(resolve, 25_000));
      return new Response(null, { status: 302, headers: { location: "https://other.supabase.co/source.pptx" } });
    }
    if (calls.length === 2) {
      await new Promise(resolve => setTimeout(resolve, 25_000));
      return new Response(new ReadableStream({ start(value) { controller = value; } }));
    }
    return new Response(source);
  } });
  const pending = transport.download(item); await advance();
  await advance(25_000); assert.equal(calls.length, 2);
  await advance(25_000);
  for (let index = 0; index < 10; index++) {
    await advance(50_000); controller.enqueue(Buffer.from("x")); await advance();
  }
  await advance(49_999); assert.equal(calls[1].options.signal.aborted, false);
  await advance(1); assert.equal(calls[1].options.signal.aborted, true);
  await advance(2_000);
  assert.deepEqual(await pending, source);
  assert.equal(calls.length, 3); assert.equal(calls[2].url, item.sourceUrl);
});

test("source download cuts off an active attempt at the aggregate 900-second deadline and skips the third attempt", async t => {
  const advance = sourceDownloadClock(t), calls = [], streams = [];
  const transport = createProductionBridgeTransport(settings, { fetch: async (url, options) => {
    calls.push({ url, options });
    return new Response(new ReadableStream({ start(controller) {
      streams.push(controller); controller.enqueue(Buffer.from("PK"));
    } }));
  } });
  let settled = false;
  const pending = transport.download(session()).catch(error => { settled = true; return error; });
  await advance();
  for (let index = 0; index < 19; index++) {
    await advance(30_000); streams[0].enqueue(Buffer.from("x")); await advance();
  }
  await advance(29_999);
  assert.equal(settled, false); assert.equal(calls.length, 1);
  await advance(1); assert.equal(calls[0].options.signal.aborted, true);
  await advance(2_000); assert.equal(calls.length, 2);
  for (let index = 0; index < 9; index++) {
    await advance(30_000); streams[1].enqueue(Buffer.from("x")); await advance();
  }
  await advance(27_999); assert.equal(settled, false);
  await advance(1);
  const error = await pending;
  assert.equal(error.message, "MOCKUP_BRIDGE_OPERATION_FAILED"); assert.equal(error.cause.name, "TimeoutError");
  assert.equal(error.elapsedMs, 900_000); assert.equal(error.downloadedBytes, 32); assert.equal(error.attempts, 2);
  assert.equal(calls[1].options.signal.aborted, true);
  await advance(600_000); assert.equal(calls.length, 2);
});

test("source download failure diagnostics contain only numeric transfer metadata and keep source details private", async t => {
  const advance = sourceDownloadClock(t), item = { ...session(), fileName: "private-download-original.pptx",
    sourceUrl: "https://source.supabase.co/private-download-original.pptx?token=private-download-token" };
  let controller;
  const transport = createProductionBridgeTransport(settings, { fetch: async () => new Response(new ReadableStream({
    start(value) { controller = value; },
  })) });
  const pending = transport.download(item).catch(error => error); await advance();
  await advance(12_345); controller.enqueue(Buffer.from("not-pptx")); controller.close(); await advance();
  const error = await pending;
  assert.equal(error.downloadedBytes, 8); assert.equal(error.elapsedMs, 12_345); assert.equal(error.attempts, 1);
  const f = await failureLogFixture({ item, transport: { download: async () => { throw error; } } });
  try {
    assert.deepEqual(await f.bridge.tick(), { claimed: true, busy: false, errorCode: "MOCKUP_BRIDGE_SOURCE_NOT_PPTX" });
    const text = await readFile(f.logPath, "utf8"), record = JSON.parse(text);
    assert.equal(record.stage, "download"); assert.equal(record.code, "MOCKUP_BRIDGE_SOURCE_NOT_PPTX");
    for (const key of ["downloadedBytes", "elapsedMs", "attempts"]) {
      assert.equal(typeof record[key], "number"); assert.equal(record[key], error[key]);
    }
    assert.doesNotMatch(text, /private-download-original|private-download-token|https:\/\/|sourceUrl|fileName|sourceAuthorization/);
    assert.deepEqual(f.posts.at(-1).body, { action: "progress", status: "failed", errorCode: "MOCKUP_BRIDGE_SOURCE_NOT_PPTX" });
  } finally { await f.cleanup(); }
});
