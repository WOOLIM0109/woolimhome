import {
  equalSecret,
  parseWorkerSecrets,
  resolveWorkerIdentity,
  type WorkerIdentity,
} from "../pc-worker/identity.ts";
import { isRetiredWorker } from "../pc-worker/retired.ts";

/**
 * 공고 수집기가 쓰는 **전용 문**입니다. `/api/agent` 가 제 열쇠를 따로 쓰는 것과
 * 같은 방식입니다 (`agent-auth.ts`).
 *
 * 전에는 포트폴리오 목업 PC 들과 같은 문(`PC_WORKER_SECRETS`)을 썼습니다. 그래서
 * 2026-12-07 에 목업 PC 세 대를 그 명단에 다시 써넣자, 명단에 없던 수집기
 * (`gonggo-collector`)가 그날로 떨어져 나갔습니다 — 다음 날 새벽부터 13일 동안
 * 공고가 한 건도 올라오지 못했고, 아무도 그 둘이 한 명단을 나눠 쓴다는 것을
 * 몰랐습니다. 목업 쪽 문서에는 「손대지 말 것」 이라고만 적혀 있었습니다.
 *
 * 그래서 문을 갈랐습니다. 이 문은 `INGEST_WORKER_SECRETS` 만 봅니다.
 *
 * - 목업 쪽 명단을 고쳐도 공고 올리기는 멀쩡합니다 (그 반대도 마찬가지).
 * - 목업 PC 의 열쇠로는 공고를 올릴 수 없고, 수집기 열쇠로는 목업 작업을
 *   집어갈 수 없습니다. 전에는 통과만 하면 워커 길 여덟 개가 전부 열렸습니다.
 * - 이름을 대지 않은 요청은 받지 않습니다. 목업 쪽에 남아 있는 '이름 없는 옛
 *   워커' 통로를 이쪽으로 끌고 오지 않습니다.
 *
 * ★ 이 파일은 `next/server` 를 쓰지 않습니다. 가져다 쓰면 Node 시험이 이 파일을
 *   아예 읽지 못해, 위의 잠금들이 하나도 검사되지 않습니다 (`lib/api-error.ts`
 *   `lib/cron-auth.ts` `lib/pc-worker/auth.ts` 에 시험이 없는 까닭입니다).
 *   답을 만드는 일은 통로(`route.ts`)가 합니다. 끌어오면 조용히 0건이 되는 것이
 *   아니라 `ERR_MODULE_NOT_FOUND` 로 빨간불이 납니다 — 다만 그 말만 보고는
 *   까닭을 알기 어려우니, 그때는 이 주석으로 돌아오면 됩니다.
 */

type IngestEnvironment = {
  INGEST_WORKER_SECRETS?: string;
};

type RequestHeaders = {
  get(name: string): string | null;
};

export type IngestGate =
  | { ok: true; worker: WorkerIdentity }
  | { ok: false; status: 400 | 401 | 503; error: string };

export type IngestCredentialVerdict = "ok" | "unconfigured" | "denied";

export function authorizeIngestCredential(
  identity: WorkerIdentity,
  authorization: string | null,
  environment: IngestEnvironment = {
    INGEST_WORKER_SECRETS: process.env.INGEST_WORKER_SECRETS,
  },
): IngestCredentialVerdict {
  // ★ 은퇴시킨 PC 는 이름을 대도 받지 않습니다. 옛 문(`identity.ts` 의
  //   `authorizeWorkerCredential`)도 이 검사가 첫 줄이었습니다. 빼면 이 변경이
  //   인증을 **느슨하게 만드는** 유일한 자리가 됩니다 — 은퇴한 ID 는 열쇠를 돌리지
  //   않은 채 물러난 것이라, 명단에 한 줄 적는 순간 그 옛 열쇠가 되살아납니다.
  if (isRetiredWorker(identity.id)) return "denied";
  // 이름과 열쇠를 갖춘 요청에만 설정 상태를 알려 줍니다. 아무것도 들고 오지
  // 않은 요청에게는 그냥 거절만 돌려줍니다.
  if (identity.legacy) return "denied";
  if (!authorization?.startsWith("Bearer ")) return "denied";
  const supplied = authorization.slice("Bearer ".length);
  if (!supplied) return "denied";

  const registry = parseWorkerSecrets(environment.INGEST_WORKER_SECRETS);
  if (!registry.configured) return "unconfigured";

  const expected = registry.secrets[identity.id];
  if (!expected) return "denied";
  return equalSecret(supplied, expected) ? "ok" : "denied";
}

export function checkIngestRequest(
  headers: RequestHeaders,
  body?: unknown,
  environment: IngestEnvironment = {
    INGEST_WORKER_SECRETS: process.env.INGEST_WORKER_SECRETS,
  },
): IngestGate {
  const worker = resolveWorkerIdentity(headers, body);
  if (!worker) return { ok: false, status: 400, error: "Invalid worker identity" };

  const verdict = authorizeIngestCredential(worker, headers.get("authorization"), environment);

  // ★ 열쇠가 틀린 것과 서버가 아직 안 차려진 것을 갈라 줍니다. 전에는 둘 다
  //   `Unauthorized worker` 로만 나와서, 원인을 찾는 데 13일이 걸렸습니다.
  // 밖으로는 코드만 내보냅니다. 어느 환경변수가 비었는지는 서버 로그에만
  // 적습니다 (`route.ts`) — 지나가는 스캐너에게 설정 상태까지 알려 줄 일은
  // 없습니다. 사람이 '열쇠 문제' 와 '설정 문제' 를 가르는 데는 코드 하나면 됩니다.
  if (verdict === "unconfigured") return { ok: false, status: 503, error: "INGEST_NOT_CONFIGURED" };
  if (verdict === "denied") return { ok: false, status: 401, error: "Unauthorized worker" };

  return { ok: true, worker };
}
