import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import test from "node:test";

const execute = promisify(execFile);
const workerPath = fileURLToPath(new URL("../../tools/woolim-pc-worker/worker.ps1", import.meta.url));
const quote = (value) => `'${value.replaceAll("'", "''")}'`;
const windows = { skip: process.platform !== "win32", timeout: 60_000 };
const runtime = (letter) => `1.0.0-${letter.repeat(64)}`;

async function put(root, name, content = "x") {
  await mkdir(path.dirname(path.join(root, name)), { recursive: true });
  await writeFile(path.join(root, name), content);
}
async function session(root, state) {
  const id = randomUUID();
  await put(root, `p/${id}/s/source.pptx`);
  if (state !== null) await put(root, `p/${id}/bridge-session.json`, state === "broken" ? "{" : JSON.stringify({ sessionId: id, state }));
  return id;
}
// Only the two functions are loaded, against a temporary root. The worker itself never starts.
async function cleanup(root, { fresh = [], before = "" } = {}) {
  const mutex = `Local\\WoolimCleanupTest-${randomUUID()}`;
  const command = `$ErrorActionPreference='Stop';$e=$null;$t=$null
$ast=[Management.Automation.Language.Parser]::ParseFile(${quote(workerPath)},[ref]$t,[ref]$e);if($e.Count){throw 'WORKER_PARSE_ERROR'}
foreach($n in 'Remove-VerifiedOldDirectory','Remove-OldMockupFiles'){$f=$ast.Find({param($x)$x -is [Management.Automation.Language.FunctionDefinitionAst] -and $x.Name -eq $n},$true);. ([scriptblock]::Create($f.Extent.Text))}
function Write-WorkerLog {param($Message)}
$root=${quote(root)};$old=[DateTime]::UtcNow.AddDays(-31);$fresh=@(${fresh.map(quote).join(",")})
foreach($i in @(Get-ChildItem -LiteralPath $root -Recurse -Force | Sort-Object {$_.FullName.Length} -Descending)){if($i.Attributes -band [IO.FileAttributes]::ReparsePoint){continue};$skip=$false;foreach($x in $fresh){if($i.FullName -like "*$x*"){$skip=$true}};if(-not $skip){$i.CreationTimeUtc=$old;$i.LastWriteTimeUtc=$old}}
${before.replaceAll("MUTEX", mutex)}
[Console]::WriteLine((Remove-OldMockupFiles -Root $root -MutexName ${quote(mutex)}));[Environment]::Exit(0)`;
  const { stdout } = await execute("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], { windowsHide: true, timeout: 50_000 });
  return Number(stdout.trim());
}
async function withRoot(run) {
  const root = await mkdtemp(path.join(os.tmpdir(), "woolim-cleanup-"));
  try { await run(root); } finally { await rm(root, { recursive: true, force: true }); }
}

test("cleanup removes only finished sessions older than 30 days", windows, () => withRoot(async (root) => {
  const finished = [];
  for (const state of ["staged", "activated", "failed", "cancelled"]) finished.push(await session(root, state));
  const kept = [];
  for (const state of ["review", "unknown", "", "broken", null]) kept.push(await session(root, state));
  const recent = await session(root, "cancelled");
  await put(root, "p/mockup-bridge.lock");
  await put(root, "p/other/bridge-session.json", JSON.stringify({ sessionId: "other", state: "cancelled" }));
  await put(root, "redaction-carry/a.json");
  assert.equal(await cleanup(root, { fresh: [recent] }), 4);
  for (const id of finished) assert.equal(existsSync(path.join(root, "p", id)), false);
  for (const name of [...kept, recent, "other"]) assert.equal(existsSync(path.join(root, "p", name)), true, name);
  for (const id of kept) assert.equal(existsSync(path.join(root, "p", id, "s/source.pptx")), true);
  assert.equal(existsSync(path.join(root, "p/mockup-bridge.lock")), true);
  assert.equal(existsSync(path.join(root, "redaction-carry/a.json")), true);
}));

test("cleanup always keeps the current and previous runtime", windows, () => withRoot(async (root) => {
  for (const letter of ["a", "b", "c", "d"]) await put(root, `preparation-runtimes/${runtime(letter)}/scripts/x.mjs`);
  const staging = `20261101-010203-004-${"e".repeat(32)}`;
  await put(root, `staging/${staging}/x`);
  await put(root, "staging/other/x");
  await put(root, "bridge-runtime.json", JSON.stringify({ fingerprint: "a".repeat(64), previous: { fingerprint: "b".repeat(64) } }));
  assert.equal(await cleanup(root, { fresh: [runtime("d")] }), 2);
  const left = (name) => existsSync(path.join(root, name));
  assert.deepEqual(["a", "b", "c", "d"].map((letter) => left(`preparation-runtimes/${runtime(letter)}`)), [true, true, false, true]);
  assert.deepEqual([left(`staging/${staging}`), left("staging/other")], [false, true]);
}));

for (const [label, config] of [["missing", null], ["broken", "{"], ["invalid previous", JSON.stringify({ fingerprint: "a".repeat(64), previous: { fingerprint: "x" } })]]) {
  test(`cleanup keeps every runtime when its config is ${label}`, windows, () => withRoot(async (root) => {
    await put(root, `preparation-runtimes/${runtime("c")}/x`);
    if (config) await put(root, "bridge-runtime.json", config);
    assert.equal(await cleanup(root), 0);
    assert.equal(existsSync(path.join(root, `preparation-runtimes/${runtime("c")}/x`)), true);
  }));
}

test("cleanup never follows a link and leaves that session whole", windows, () => withRoot(async (root) => {
  const id = await session(root, "cancelled");
  await put(root, "outside/keep.txt");
  await symlink(path.join(root, "outside"), path.join(root, "p", id, "link"), "junction");
  assert.equal(await cleanup(root), 0);
  assert.equal(existsSync(path.join(root, "outside/keep.txt")), true);
  assert.equal(existsSync(path.join(root, "p", id, "s/source.pptx")), true);
}));

test("cleanup leaves runtimes alone while an update holds the lock", windows, () => withRoot(async (root) => {
  await put(root, `preparation-runtimes/${runtime("c")}/x`);
  await put(root, "bridge-runtime.json", JSON.stringify({ fingerprint: "a".repeat(64) }));
  // A mutex is re-entrant per thread and freed when its thread ends, so a live second thread holds it.
  const before = `$ready=New-Object Threading.ManualResetEvent($false);$ps=[PowerShell]::Create()
$null=$ps.AddScript('param($r)$m=New-Object Threading.Mutex($false,"MUTEX");$null=$m.WaitOne();$null=$r.Set();Start-Sleep -Seconds 20').AddArgument($ready)
$null=$ps.BeginInvoke();if(-not $ready.WaitOne(10000)){throw 'TEST_MUTEX_UNAVAILABLE'}`;
  assert.equal(await cleanup(root, { before }), 0);
  assert.equal(existsSync(path.join(root, `preparation-runtimes/${runtime("c")}/x`)), true);
}));

test("worker runs cleanup after self-update, on the shared update lock, without stopping on failure", async () => {
  const source = await readFile(workerPath, "utf8");
  assert.match(source, /if \(Invoke-WorkerSelfUpdate\)[\s\S]+Starting worker[\s\S]+try \{\s+Remove-OldMockupFiles -Root \$WorkerRoot -MutexName "Local\\WoolimBridgeUpdate-\$WorkerId" \| Out-Null\s+\} catch/);
});
