import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { authorizeIngestCredential, checkIngestRequest } from "./ingest-auth.ts";
import { authorizeWorkerCredential, resolveWorkerIdentity } from "../pc-worker/identity.ts";

const 수집기 = "gonggo-collector";
const 수집기열쇠 = "a".repeat(64);
const 목업열쇠 = "b".repeat(64);
const 명단 = JSON.stringify({ [수집기]: 수집기열쇠 });

function identity(id = 수집기) {
  const worker = resolveWorkerIdentity(new Headers({ "x-woolim-worker-id": id }));
  assert.ok(worker, id);
  return worker;
}

function 이름없는요청() {
  const worker = resolveWorkerIdentity(new Headers());
  assert.equal(worker.legacy, true);
  return worker;
}

test("명단에 있는 수집기는 제 열쇠로 들어온다", () => {
  assert.equal(
    authorizeIngestCredential(identity(), `Bearer ${수집기열쇠}`, { INGEST_WORKER_SECRETS: 명단 }),
    "ok",
  );
});

test("목업 PC 들의 명단과 공용 열쇠로는 공고를 올릴 수 없다", () => {
  // ★ 이번 변경의 핵심. 2026-12-07 에 목업 PC 세 대를 `PC_WORKER_SECRETS` 에
  //   다시 써넣자, 같은 명단을 나눠 쓰던 수집기가 떨어져 나가 13일 동안 공고가
  //   한 건도 올라오지 못했다. 이 문은 그 명단을 **아예 보지 않는다.**
  const environment = {
    INGEST_WORKER_SECRETS: 명단,
    // 아래 셋은 이 문이 보면 안 되는 것들이다. 그래서 일부러 넣어 둔다.
    PC_WORKER_SECRETS: JSON.stringify({ "woolim-office-pc": 목업열쇠, [수집기]: 목업열쇠 }),
    PC_WORKER_SECRET: 목업열쇠,
    PC_WORKER_ALLOW_LEGACY: "true",
  };
  assert.equal(
    authorizeIngestCredential(identity(), `Bearer ${목업열쇠}`, environment),
    "denied",
    "목업 명단에 같은 ID 로 적혀 있어도 그 열쇠로는 못 들어온다",
  );
  assert.equal(
    authorizeIngestCredential(identity("woolim-office-pc"), `Bearer ${목업열쇠}`, environment),
    "denied",
    "목업 PC 는 공고 올리는 길에 들어오지 못한다",
  );
  assert.equal(
    authorizeIngestCredential(identity(), `Bearer ${수집기열쇠}`, environment),
    "ok",
    "수집기는 제 명단의 열쇠로 멀쩡히 들어온다",
  );
});

test("명단에 없는 이름과 틀린 열쇠는 거절한다", () => {
  const environment = { INGEST_WORKER_SECRETS: 명단 };
  assert.equal(authorizeIngestCredential(identity("woolim-staff-pc"),
    `Bearer ${수집기열쇠}`, environment), "denied");
  assert.equal(authorizeIngestCredential(identity(),
    `Bearer ${"c".repeat(64)}`, environment), "denied", "길이가 같고 값이 다른 열쇠");
  assert.equal(authorizeIngestCredential(identity(),
    `Bearer ${수집기열쇠}x`, environment), "denied", "길이가 다른 열쇠");
  assert.equal(authorizeIngestCredential(identity(), "Bearer ", environment), "denied");
  assert.equal(authorizeIngestCredential(identity(), 수집기열쇠, environment), "denied",
    "Bearer 가 아닌 것");
  assert.equal(authorizeIngestCredential(identity(), null, environment), "denied");
});

test("이름을 대지 않은 요청은 옛 워커로 넘어가지 않는다", () => {
  // 목업 쪽에는 '이름 없는 옛 워커' 통로가 아직 열려 있다. 이쪽으로 끌고 오지 않는다.
  // ★ 명단에는 일부러 수집기 이름만 둔다. 은퇴 ID 를 예시로 쓰면 다음 사람이
  //   '그 조합은 검사됐다' 고 읽는다 — 그건 아래 시험이 따로 본다.
  const environment = {
    INGEST_WORKER_SECRETS: 명단,
    PC_WORKER_SECRET: 수집기열쇠,
    PC_WORKER_ALLOW_LEGACY: "true",
  };
  assert.equal(authorizeIngestCredential(이름없는요청(), `Bearer ${수집기열쇠}`, environment),
    "denied");
});

test("은퇴시킨 PC 는 명단에 적어 놓아도 들어오지 못한다", () => {
  // ★ 2026-12-21 검수에서 잡힌 것. 옛 문은 `isRetiredWorker` 검사가 첫 줄이었는데
  //   새 문에 그 줄이 빠져 있었다. 이 변경이 인증을 **느슨하게** 만드는 유일한
  //   자리였다. 은퇴 ID 는 열쇠를 돌리지 않은 채 물러난 것이라, 수집을 집 PC 로
  //   옮기며 명단에 한 줄 적는 순간 옛 열쇠가 공고 올리는 길로 되살아난다.
  const 은퇴 = "becky-office-pc";
  const environment = { INGEST_WORKER_SECRETS: JSON.stringify({ [은퇴]: 수집기열쇠 }) };
  assert.equal(authorizeIngestCredential(identity(은퇴), `Bearer ${수집기열쇠}`, environment),
    "denied", "명단에 제 열쇠로 적혀 있어도 거절한다");
  // 옛 문도 같은 답을 낸다 — 두 문이 어긋나지 않는지 맞대어 본다.
  assert.equal(authorizeWorkerCredential(identity(은퇴), `Bearer ${수집기열쇠}`,
    { PC_WORKER_SECRETS: JSON.stringify({ [은퇴]: 수집기열쇠 }) }), false);
});

test("명단이 비어 있으면 '열쇠가 틀림' 이 아니라 '설정이 없음' 이라고 말한다", () => {
  // 이 둘을 가르지 않아서 원인을 찾는 데 13일이 걸렸다.
  for (const 비어있음 of [undefined, "", "   "]) {
    assert.equal(authorizeIngestCredential(identity(), `Bearer ${수집기열쇠}`,
      { INGEST_WORKER_SECRETS: 비어있음 }), "unconfigured");
  }
  // 다만 열쇠도 이름도 없이 온 요청에게는 설정 상태를 알려 주지 않는다.
  assert.equal(authorizeIngestCredential(identity(), null, { INGEST_WORKER_SECRETS: "" }),
    "denied");
  assert.equal(authorizeIngestCredential(이름없는요청(), `Bearer ${수집기열쇠}`,
    { INGEST_WORKER_SECRETS: "" }), "denied");
});

test("명단 글자가 깨져 있으면 닫힌다", () => {
  for (const 깨짐 of ["{", "[]", '"문자열"', "null", '{"gonggo-collector":123}']) {
    assert.equal(authorizeIngestCredential(identity(), `Bearer ${수집기열쇠}`,
      { INGEST_WORKER_SECRETS: 깨짐 }), "denied", 깨짐);
  }
});

test("문이 돌려주는 답 — 400 · 401 · 503 을 가른다", () => {
  const 환경 = { INGEST_WORKER_SECRETS: 명단 };

  const 통과 = checkIngestRequest(new Headers({
    "x-woolim-worker-id": 수집기, authorization: `Bearer ${수집기열쇠}` }), null, 환경);
  assert.equal(통과.ok, true);
  assert.equal(통과.worker.id, 수집기);

  const 틀린열쇠 = checkIngestRequest(new Headers({
    "x-woolim-worker-id": 수집기, authorization: `Bearer ${목업열쇠}` }), null, 환경);
  assert.deepEqual(틀린열쇠, { ok: false, status: 401, error: "Unauthorized worker" });

  // 헤더에는 ASCII 만 들어간다 — 한글 이름을 헤더에 넣으면 보내기도 전에 터진다.
  const 못쓸이름 = checkIngestRequest(new Headers({
    "x-woolim-worker-id": "Office-PC", authorization: `Bearer ${수집기열쇠}` }), null, 환경);
  assert.equal(못쓸이름.ok, false);
  assert.equal(못쓸이름.status, 400);

  const 설정없음 = checkIngestRequest(new Headers({
    "x-woolim-worker-id": 수집기, authorization: `Bearer ${수집기열쇠}` }), null,
  { INGEST_WORKER_SECRETS: "" });
  assert.equal(설정없음.ok, false);
  assert.equal(설정없음.status, 503);
  assert.equal(설정없음.error, "INGEST_NOT_CONFIGURED");
  // ★ 밖으로는 코드만. 어느 환경변수가 비었는지는 서버 로그에만 적는다 —
  //   지나가는 스캐너도 이름만 대면 503 을 받아 볼 수 있기 때문이다.
  assert.deepEqual(설정없음, { ok: false, status: 503, error: "INGEST_NOT_CONFIGURED" });
  assert.ok(!JSON.stringify(설정없음).includes(수집기열쇠), "열쇠는 답에 담기지 않는다");

  // 수집기는 이름을 본문에도 담아 보낸다 (헤더에는 ASCII 만 넣기 때문이다).
  const 본문으로 = checkIngestRequest(new Headers({ authorization: `Bearer ${수집기열쇠}` }),
    { workerId: 수집기, workerName: "공고 수집기" }, 환경);
  assert.equal(본문으로.ok, true);
  assert.equal(본문으로.worker.displayName, "공고 수집기");
});

test("공고 올리는 통로가 목업 쪽 문을 다시 가져다 쓰지 않는다", () => {
  // 한 줄만 되돌려도 둘이 다시 한 명단을 나눠 쓰게 된다. 그 한 줄을 잠근다.
  const route = readFileSync(path.join(import.meta.dirname, "..", "..",
    "app", "api", "worker", "program-review", "ingest", "route.ts"), "utf8");
  assert.ok(route.includes("checkIngestRequest"), "전용 문을 쓴다");
  assert.ok(!/from "@\/lib\/pc-worker\/auth"/.test(route),
    "목업 PC 들과 같은 문(`lib/pc-worker/auth`)을 쓰면 안 된다");
  assert.ok(!/\bauthenticateWorker\b/.test(route), "`authenticateWorker` 를 부르면 안 된다");

  // 이 파일이 `next/server` 를 끌어오면 Node 가 읽지 못해 ERR_MODULE_NOT_FOUND 가 난다.
  // 홑따옴표·부수효과 import 까지 본다. 딴 모듈을 거쳐 딸려 오는 것은 못 잡지만,
  // 그때는 빨간불로 드러난다 (조용히 0건이 되지는 않는다).
  const gate = readFileSync(path.join(import.meta.dirname, "ingest-auth.ts"), "utf8");
  assert.ok(!/["']next\/server["']/.test(gate), "판단하는 쪽은 next/server 를 쓰지 않는다");

  // 목업 길 일곱 개는 그대로 목업 문을 쓴다 — 가른 것은 공고 통로 하나뿐이다.
  const workerRoutes = path.join(import.meta.dirname, "..", "..", "app", "api", "worker");
  const others = globSync("**/route.ts", { cwd: workerRoutes })
    .filter((file) => !file.replaceAll("\\", "/").startsWith("program-review/"));
  assert.equal(others.length, 7, "워커 길 개수가 바뀌면 이 시험을 다시 보아야 한다");
  for (const file of others) {
    const text = readFileSync(path.join(workerRoutes, file), "utf8");
    assert.ok(/authenticateWorker|authorizeWorker/.test(text),
      `${file} 은 목업 문을 그대로 써야 한다`);
    assert.ok(!/checkIngestRequest/.test(text), `${file} 이 공고 전용 문을 쓰면 안 된다`);
  }
});
