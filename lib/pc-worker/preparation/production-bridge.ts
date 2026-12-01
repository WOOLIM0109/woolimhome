import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, open, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { prepareLocalPptx } from "./pipeline.ts";
import { initializePptxRedactions } from "./redaction-service.ts";
import { startLocalReviewServer, type LocalReviewServerHandle } from "./local-review-server.ts";
import { withVerifiedProductionMockupSnapshot } from "./mockup-service.ts";
import type { ProductionMockupSnapshot } from "./production-snapshot-types.ts";
import { getPreparationReview, preparePreparationReviewEvidence, readPreparationReviewEvidence, applyPreparationReview } from "./preparation-review-service.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA = /^[a-f0-9]{64}$/;
export const BRIDGE_VERSION = "mockup-bridge-1";
export const BRIDGE_WORKER_VERSION = "2.10.0";
// Match the PC worker's curl --connect-timeout 30; stop timing once response headers arrive.
const SOURCE_DOWNLOAD_CONNECT_TIMEOUT_MS = 30_000;
// Match the PC worker's curl --max-time 600.
const SOURCE_DOWNLOAD_ATTEMPT_TIMEOUT_MS = 600_000;
const SOURCE_DOWNLOAD_TOTAL_TIMEOUT_MS = 900_000;
const SOURCE_DOWNLOAD_IDLE_TIMEOUT_MS = 60_000;
const SOURCE_DOWNLOAD_RETRY_DELAY_MS = 2_000;
const SOURCE_DOWNLOAD_MAX_ATTEMPTS = 3;
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
function fail(code: string): never { throw new Error(code); }
type Json = Record<string, unknown>;
const object = (value: unknown): Json => value && typeof value === "object" && !Array.isArray(value) ? value as Json : {};

export type ProductionBridgeSettings = Readonly<{ serverUrl: string; workerId: string; workerName: string; secret: string }>;
export type ProductionBridgeStage = "cleanup-retired" | "review-poll" | "resume" | "claim" | "prepare-directory"
  | "download" | "write-source" | "progress-preparing" | "prepare" | "redact" | "save-record" | "open-review";
export type ProductionBridgeSession = Readonly<{ id: string; workItemId: string; mode: "full";
  sourceUrl: string; sourceAuthorization: string | null; fileName: string; sourceBindingHash: string; sourceHash?: string }>;
export type ProductionBridgeTransport = Readonly<{
  claim(): Promise<ProductionBridgeSession | null>;
  post(sessionId: string, body: Json): Promise<Json>;
  download(session: ProductionBridgeSession): Promise<Buffer>;
  stage(session: Pick<ProductionBridgeSession, "id" | "workItemId">, snapshot: ProductionMockupSnapshot): Promise<{ sessionId: string; staged: true }>;
}>;

export function publicProductionBridgeError(error: unknown) {
  const value = error instanceof Error ? error.message.split(":", 1)[0] : "";
  return /^[A-Z][A-Z0-9_]{1,120}$/.test(value) ? value : "MOCKUP_BRIDGE_OPERATION_FAILED";
}
export function validateBridgeSettings(value: ProductionBridgeSettings): ProductionBridgeSettings {
  if (value.serverUrl !== "https://woolim-site.vercel.app" || !/^[a-z0-9][a-z0-9._-]{1,63}$/.test(value.workerId)
    || !value.workerName?.trim() || value.workerName.length > 80 || /[\x00-\x1f\x7f]/.test(value.workerName)
    || typeof value.secret !== "string" || !value.secret || /[\r\n]/.test(value.secret)) fail("MOCKUP_BRIDGE_SETTINGS_INVALID");
  return Object.freeze({ ...value });
}
export function validateBridgeSession(value: unknown): ProductionBridgeSession {
  const session = object(value);
  if (!UUID.test(String(session.id)) || !UUID.test(String(session.workItemId)) || session.mode !== "full"
    || !SHA.test(String(session.sourceBindingHash)) || typeof session.sourceUrl !== "string"
    || typeof session.fileName !== "string" || session.fileName.length > 255 || !/\.pptx$/i.test(session.fileName)
    || (session.sourceAuthorization !== null && typeof session.sourceAuthorization !== "string")
    || /[\r\n]/.test(String(session.sourceAuthorization ?? ""))
    || (session.sourceHash !== undefined && !SHA.test(String(session.sourceHash)))) fail("MOCKUP_BRIDGE_SESSION_INVALID");
  validateBridgeDownloadUrl(session.sourceUrl);
  return { id: String(session.id).toLowerCase(), workItemId: String(session.workItemId).toLowerCase(), mode: "full",
    sourceUrl: session.sourceUrl, sourceAuthorization: session.sourceAuthorization as string | null,
    fileName: session.fileName, sourceBindingHash: String(session.sourceBindingHash),
    ...(session.sourceHash ? { sourceHash: String(session.sourceHash) } : {}) };
}
/** Fixed provider families only. No client-provided arbitrary host, userinfo, port or private IP is contacted. */
export function validateBridgeDownloadUrl(value: string, upload = false): URL {
  let url: URL;
  try { url = new URL(value); } catch { fail("MOCKUP_BRIDGE_DOWNLOAD_URL_INVALID"); }
  const allowed = upload ? ["supabase.co"] : ["supabase.co", "worksapis.com", "worksmobile.com", "worksdrive.com", "naverworks.com", "naver.com", "ncloud.com", "navercloud.com"];
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash
    || !allowed.some((suffix) => url.hostname.endsWith(`.${suffix}`))) fail("MOCKUP_BRIDGE_DOWNLOAD_HOST_REJECTED");
  return url;
}
async function withDownloadSignal<T>(operation: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return operation();
  signal.throwIfAborted();
  return new Promise<T>((resolve, reject) => {
    const cleanup = () => signal.removeEventListener("abort", aborted);
    const aborted = () => { cleanup(); reject(signal.reason); };
    signal.addEventListener("abort", aborted, { once: true });
    try { operation().then(value => { cleanup(); resolve(value); }, error => { cleanup(); reject(error); }); }
    catch (error) { cleanup(); reject(error); }
  });
}

async function boundedBody(response: Response, maximum: number,
  options: { signal?: AbortSignal; onProgress?: (chunkBytes: number) => void } = {}) {
  const declared = Number(response.headers.get("content-length"));
  if (declared > maximum) {
    const cancelled = response.body?.cancel().catch(() => undefined);
    if (!options.signal) await cancelled;
    fail("MOCKUP_BRIDGE_RESPONSE_TOO_LARGE");
  }
  if (!response.body) fail("MOCKUP_BRIDGE_EMPTY_RESPONSE");
  const reader = response.body.getReader();
  const chunks: Buffer[] = []; let bytes = 0;
  try {
    while (true) {
      const chunk = await withDownloadSignal(() => reader.read(), options.signal);
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      options.onProgress?.(chunk.value.byteLength);
      if (bytes > maximum) fail("MOCKUP_BRIDGE_RESPONSE_TOO_LARGE");
      chunks.push(Buffer.from(chunk.value));
    }
  } catch (error) {
    const cancelled = reader.cancel().catch(() => undefined);
    if (!options.signal) await cancelled;
    throw error;
  }
  finally { reader.releaseLock(); }
  return Buffer.concat(chunks);
}

export function createProductionBridgeTransport(settingsInput: ProductionBridgeSettings,
  dependencies: { fetch?: typeof fetch } = {}): ProductionBridgeTransport {
  const settings = validateBridgeSettings(settingsInput), request = dependencies.fetch ?? fetch;
  async function api(route: string, body: Json) {
    if (!/^\/api\/worker\/mockup-sessions\/(?:claim|[a-f0-9-]{36})$/.test(route)) fail("MOCKUP_BRIDGE_ROUTE_INVALID");
    try {
      const response = await request(`${settings.serverUrl}${route}`, { method: "POST", redirect: "error",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${settings.secret}`, "X-Woolim-Worker-Id": settings.workerId },
        body: JSON.stringify({ ...body, workerId: settings.workerId, workerName: settings.workerName,
          workerVersion: BRIDGE_WORKER_VERSION, bridgeVersion: BRIDGE_VERSION }), signal: AbortSignal.timeout(300_000) });
      const result = object(JSON.parse((await boundedBody(response, 1024 * 1024)).toString("utf8")));
      if (!response.ok) fail(typeof result.error === "string" && /^(?:MOCKUP|IMAGE_SET|THUMBNAIL)_[A-Z0-9_]+$/.test(result.error)
        ? result.error : "MOCKUP_BRIDGE_SERVER_REJECTED");
      return result;
    } catch (error) { throw new Error(publicProductionBridgeError(error), { cause: error }); }
  }
  const post = (sessionId: string, body: Json) => {
    if (!UUID.test(sessionId)) fail("MOCKUP_BRIDGE_SESSION_INVALID");
    return api(`/api/worker/mockup-sessions/${sessionId}`, body);
  };
  return {
    post,
    async claim() {
      const result = await api("/api/worker/mockup-sessions/claim", {});
      return result.session === null ? null : validateBridgeSession(result.session);
    },
    async download(session) {
      const startedAt = Date.now();
      let downloadedBytes = 0, attempts = 0;
      const timeoutError = () => new DOMException("The operation was aborted due to timeout", "TimeoutError");
      const total = new AbortController();
      const totalTimer = setTimeout(() => total.abort(timeoutError()), SOURCE_DOWNLOAD_TOTAL_TIMEOUT_MS);
      try {
        for (attempts = 1; attempts <= SOURCE_DOWNLOAD_MAX_ATTEMPTS; attempts++) {
          total.signal.throwIfAborted();
          const attempt = new AbortController();
          const signal = AbortSignal.any([total.signal, attempt.signal]);
          const attemptTimer = setTimeout(() => attempt.abort(timeoutError()), SOURCE_DOWNLOAD_ATTEMPT_TIMEOUT_MS);
          let idleTimer: ReturnType<typeof setTimeout> | undefined;
          let status: number | undefined;
          let networkOperation = false;
          try {
            let url = validateBridgeDownloadUrl(session.sourceUrl);
            const initialOrigin = url.origin;
            for (let redirects = 0; redirects <= 3; redirects++) {
              networkOperation = true;
              const connectTimer = setTimeout(() => attempt.abort(new Error("MOCKUP_BRIDGE_SOURCE_CONNECT_TIMEOUT")), SOURCE_DOWNLOAD_CONNECT_TIMEOUT_MS);
              let response: Response;
              try {
                response = await withDownloadSignal(() => request(url.href, { method: "GET", redirect: "manual", signal,
                  headers: session.sourceAuthorization && url.origin === initialOrigin ? { Authorization: session.sourceAuthorization } : {} }), signal);
              } finally { clearTimeout(connectTimer); }
              networkOperation = false;
              if ([301, 302, 303, 307, 308].includes(response.status)) {
                const location = response.headers.get("location");
                void response.body?.cancel().catch(() => undefined);
                if (!location || redirects === 3) fail("MOCKUP_BRIDGE_DOWNLOAD_REDIRECT_REJECTED");
                url = validateBridgeDownloadUrl(new URL(location, url).href);
                continue;
              }
              if (!response.ok) {
                status = response.status;
                void response.body?.cancel().catch(() => undefined);
                fail("MOCKUP_BRIDGE_SOURCE_DOWNLOAD_FAILED");
              }
              const resetIdleTimer = () => {
                clearTimeout(idleTimer);
                idleTimer = setTimeout(() => attempt.abort(new Error("MOCKUP_BRIDGE_SOURCE_DOWNLOAD_STALLED")), SOURCE_DOWNLOAD_IDLE_TIMEOUT_MS);
              };
              resetIdleTimer();
              networkOperation = true;
              const bytes = await boundedBody(response, 256 * 1024 * 1024, { signal, onProgress: chunkBytes => {
                downloadedBytes += chunkBytes;
                if (chunkBytes > 0) resetIdleTimer();
              } });
              networkOperation = false;
              if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) fail("MOCKUP_BRIDGE_SOURCE_NOT_PPTX");
              if (session.sourceHash && hash(bytes) !== session.sourceHash) fail("MOCKUP_SOURCE_HASH_CHANGED");
              return bytes;
            }
            fail("MOCKUP_BRIDGE_SOURCE_DOWNLOAD_FAILED");
          } catch (error) {
            const code = publicProductionBridgeError(error);
            const retryable = status !== undefined ? status >= 500 && status <= 599
              : code === "MOCKUP_BRIDGE_SOURCE_CONNECT_TIMEOUT" || code === "MOCKUP_BRIDGE_SOURCE_DOWNLOAD_STALLED"
                || (networkOperation && code === "MOCKUP_BRIDGE_OPERATION_FAILED");
            if (!retryable || attempts === SOURCE_DOWNLOAD_MAX_ATTEMPTS || total.signal.aborted) throw error;
          } finally {
            clearTimeout(idleTimer);
            clearTimeout(attemptTimer);
          }
          let delayTimer: ReturnType<typeof setTimeout> | undefined;
          try { await withDownloadSignal(() => new Promise<void>(resolve => { delayTimer = setTimeout(resolve, SOURCE_DOWNLOAD_RETRY_DELAY_MS); }), total.signal); }
          finally { clearTimeout(delayTimer); }
        }
        fail("MOCKUP_BRIDGE_SOURCE_DOWNLOAD_FAILED");
      } catch (error) {
        throw Object.assign(new Error(publicProductionBridgeError(error), { cause: error }), {
          downloadedBytes, elapsedMs: Date.now() - startedAt, attempts,
        });
      } finally { clearTimeout(totalTimer); }
    },
    async stage(session, snapshot) {
      if (!UUID.test(session.id) || !UUID.test(session.workItemId) || snapshot.descriptor.mode !== "full") fail("MOCKUP_BRIDGE_SESSION_INVALID");
      const plan = await post(session.id, { action: "prepare-upload", descriptor: snapshot.descriptor, snapshotHash: snapshot.snapshotHash });
      const expected = new Map<string, { bytes: Buffer; sha256: string; path: string }>([...snapshot.boards.map((board, index) => [String(index), { bytes: board.png, sha256: board.imageHash,
        path: `verified-local/${session.workItemId}/${session.id}/${index}.png` }] as const),
      ["base", { bytes: snapshot.titlelessBasePng, sha256: snapshot.descriptor.thumbnail.baseImageHash,
        path: `verified-local/${session.workItemId}/${session.id}/titleless.png` }] as const]);
      if (plan.sessionId !== session.id || plan.snapshotHash !== snapshot.snapshotHash || !Array.isArray(plan.uploads)
        || plan.uploads.length !== expected.size) fail("MOCKUP_BRIDGE_UPLOAD_PLAN_INVALID");
      const seen = new Set<string>();
      const uploads = plan.uploads.map((value: unknown) => {
        const upload = object(value), key = String(upload.key), target = expected.get(key);
        if (!target || seen.has(key) || upload.path !== target.path || upload.sha256 !== target.sha256
          || target.bytes.length > 12 * 1024 * 1024 || hash(target.bytes) !== target.sha256 || typeof upload.signedUrl !== "string") fail("MOCKUP_BRIDGE_UPLOAD_PLAN_INVALID");
        seen.add(key);
        const url = validateBridgeDownloadUrl(upload.signedUrl, true);
        if (decodeURIComponent(url.pathname) !== `/storage/v1/object/upload/sign/portfolio-rendered/${target.path}`) fail("MOCKUP_BRIDGE_UPLOAD_PATH_INVALID");
        return { url, bytes: target.bytes };
      });
      for (const upload of uploads) {
        let response: Response;
        try { response = await request(upload.url.href, { method: "PUT", redirect: "error", headers: { "Content-Type": "image/png", "x-upsert": "false" },
          body: new Uint8Array(upload.bytes), signal: AbortSignal.timeout(120_000) }); }
        catch { fail("MOCKUP_BRIDGE_UPLOAD_FAILED"); }
        if (!response.ok && response.status !== 409) {
          // A duplicate is not proof of success. The final server stage reads and hashes EVERY object.
          const error = object(JSON.parse((await boundedBody(response, 16 * 1024)).toString("utf8")));
          if (response.status !== 400 || !["Duplicate", "ResourceAlreadyExists"].includes(String(error.error ?? error.code))) fail("MOCKUP_BRIDGE_UPLOAD_FAILED");
        } else await response.body?.cancel();
      }
      const staged = await post(session.id, { action: "stage", snapshotHash: snapshot.snapshotHash });
      if (staged.sessionId !== session.id || staged.staged !== true) fail("MOCKUP_BRIDGE_STAGE_RECEIPT_INVALID");
      return { sessionId: session.id, staged: true };
    },
  };
}

type SessionRecord = { version: 1; sessionId: string; workItemId: string; sourceHash: string;
  sourceBindingHash: string; buildId: string; workId: string; workDirectory?: string;
  state: "review" | "staged" | "failed" | "cancelled" | "activated" };
export type ProductionBridgeDependencies = {
  prepare?: typeof prepareLocalPptx;
  redact?: typeof initializePptxRedactions;
  serve?: typeof startLocalReviewServer;
  withSnapshot?: typeof withVerifiedProductionMockupSnapshot;
  review?: {
    get?: typeof getPreparationReview;
    prepareEvidence?: typeof preparePreparationReviewEvidence;
    readEvidence?: typeof readPreparationReviewEvidence;
    apply?: typeof applyPreparationReview;
  };
};
async function safeDirectory(directory: string) {
  if (!path.isAbsolute(directory)) fail("MOCKUP_BRIDGE_PRIVATE_ROOT_INVALID");
  const absolute = path.resolve(directory); let cursor = path.parse(absolute).root;
  for (const segment of path.relative(cursor, absolute).split(path.sep).filter(Boolean)) {
    cursor = path.join(cursor, segment);
    try { await mkdir(cursor); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
    const info = await lstat(cursor);
    if (!info.isDirectory() || info.isSymbolicLink()) fail("MOCKUP_BRIDGE_PRIVATE_ROOT_INVALID");
  }
  return absolute;
}
async function saveRecord(directory: string, record: SessionRecord) {
  const target = path.join(directory, "bridge-session.json"), temporary = path.join(directory, `.bridge-${randomUUID()}.json`);
  await writeFile(temporary, JSON.stringify(record), { flag: "wx", mode: 0o600 });
  await rename(temporary, target);
}

const DIAGNOSTIC_PATH_EXTENSIONS = new Set([
  "pptx", "ppt", "pptm", "pdf", "png", "jpg", "jpeg", "xml", "json", "log", "tmp", "txt", "exe", "dll", "js", "mjs", "ts", "zip",
]);
const DIAGNOSTIC_PATH_FOLDERS = ["originals", "Desktop", "Downloads", "Documents"];
const SENSITIVE_DIAGNOSTIC_KEY_PARTS = ["token", "secret", "password", "passwd", "pwd", "cookie", "authorization", "credential",
  "jwt", "bearer", "signature", "apikey", "privatekey", "session_token", "sessiontoken", "sessionsecret"]
  .map(part => part.replace(/[-_.]/g, ""));
const FAILURE_LOG_MAX_LINES = 200, FAILURE_LOG_MAX_BYTES = 1024 * 1024, FAILURE_LOG_MAX_ENTRY = 8000;
type Redaction = { start: number; end: number; replacement: string };

function sensitiveDiagnosticKey(key: string) {
  const normalized = key.replace(/[-_.]/g, "").toLowerCase();
  return normalized === "sig" || SENSITIVE_DIAGNOSTIC_KEY_PARTS.some(part => normalized.includes(part));
}

function decodeDiagnosticValue(value: string) {
  let decoded = "";
  const offsets: { start: number; end: number }[] = [];
  for (let index = 0; index < value.length;) {
    const start = index;
    if (/^%[a-f0-9]{2}/i.test(value.slice(index, index + 3))) {
      const byte = parseInt(value.slice(index + 1, index + 3), 16);
      const bytes = byte < 0x80 ? 1 : byte < 0xe0 ? 2 : byte < 0xf0 ? 3 : 4;
      const encoded = value.slice(index, index + bytes * 3);
      if (new RegExp(`^(?:%[a-f0-9]{2}){${bytes}}$`, "i").test(encoded)) {
        try {
          const part = decodeURIComponent(encoded);
          index += encoded.length;
          decoded += part;
          // Map each decoded UTF-16 unit back to its original percent-encoded span.
          for (let unit = 0; unit < part.length; unit++) offsets.push({ start, end: index });
          continue;
        } catch { /* An invalid UTF-8 span must not disable later valid escapes. */ }
      }
    }
    decoded += value[index++];
    offsets.push({ start, end: index });
  }
  return { decoded, offsets };
}

// Prefer the first recognized filename so following prose and :line:column stay outside the path.
// Without a recognized extension, stop at whitespace as well as punctuation and quotes.
const DIAGNOSTIC_PATH_COMPONENT = String.raw`[^\s\\/:"'<>()[\]{},;!?]+(?:[ \t]+[^\s\\/:"'<>()[\]{},;!?]+)*`;
const DIAGNOSTIC_PATH_WORD = String.raw`[^\s\\/:"'<>()[\]{},;!?]+`;
const DIAGNOSTIC_FILE_COMPONENT = String.raw`[^\s\\/:"'<>[\]{},;!?]+(?:[ \t]+[^\s\\/:"'<>[\]{},;!?]+)*`;
const DIAGNOSTIC_PATH_FILE = `${DIAGNOSTIC_FILE_COMPONENT}?\\.(?:${[...DIAGNOSTIC_PATH_EXTENSIONS].join("|")})(?=$|[\\s:"'<>()[\\]{},;!?.])`;
const DIAGNOSTIC_FILE_TAIL = `(?:${DIAGNOSTIC_FILE_COMPONENT}[\\\\/])*?${DIAGNOSTIC_PATH_FILE}`;
const DIAGNOSTIC_PATH_TAIL = `${DIAGNOSTIC_PATH_WORD}(?:[\\\\/]${DIAGNOSTIC_PATH_WORD})*`;
const DIAGNOSTIC_DRIVE_PATH = new RegExp(`[a-z]:[\\\\/](?:${DIAGNOSTIC_FILE_TAIL}|${DIAGNOSTIC_PATH_TAIL})`, "gi");
const DIAGNOSTIC_UNC_PATH = new RegExp(`\\\\\\\\(?:${DIAGNOSTIC_PATH_COMPONENT}[\\\\/]${DIAGNOSTIC_FILE_TAIL}|${DIAGNOSTIC_PATH_WORD}[\\\\/]${DIAGNOSTIC_PATH_TAIL})`, "gi");
const DIAGNOSTIC_RELATIVE_PATH = new RegExp(`(?:(?<=["'<])${DIAGNOSTIC_FILE_COMPONENT}|(?<![\\w])(?:[\\\\/])?${DIAGNOSTIC_PATH_WORD})[\\\\/](?:${DIAGNOSTIC_FILE_COMPONENT}[\\\\/])*?${DIAGNOSTIC_PATH_FILE}`, "gi");
const DIAGNOSTIC_FOLDER_PATH = new RegExp(`\\b(?:${DIAGNOSTIC_PATH_FOLDERS.join("|")})[\\\\/]${DIAGNOSTIC_PATH_TAIL}`, "gi");

function diagnosticScrubber(session: ProductionBridgeSession | null) {
  const fileName = typeof session?.fileName === "string" ? session.fileName : "";
  const authorization = typeof session?.sourceAuthorization === "string" ? session.sourceAuthorization : "";
  const sensitive = [
    { value: fileName, ignoreCase: true }, { value: fileName.split(/[\\/]/).at(-1) ?? "", ignoreCase: true },
    { value: session?.sourceUrl ?? "", ignoreCase: false }, { value: authorization, ignoreCase: false },
    { value: authorization.replace(/^(?:Bearer|Basic)\s+/i, ""), ignoreCase: false },
  ];
  return (value: string, hidePaths = true) => {
    const ranges: Redaction[] = [];
    const find = (text: string, offsets?: { start: number; end: number }[]) => {
      const add = (start: number, end: number, replacement = "[redacted]") => {
        if (end > start) ranges.push({ start: offsets?.[start].start ?? start, end: offsets?.[end - 1].end ?? end, replacement });
      };
      for (const secret of sensitive) {
        let needle = secret.value;
        if (offsets) needle = decodeDiagnosticValue(needle).decoded;
        if (!needle) continue;
        const pattern = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), secret.ignoreCase ? "gi" : "g");
        for (const match of text.matchAll(pattern)) add(match.index, match.index + match[0].length);
      }
      for (const match of text.matchAll(/https?:\/\/[^\s"'<>]+/gi)) {
        const query = match[0].search(/[?#]/);
        if (query >= 0) add(match.index + query, match.index + match[0].length, "");
      }
      for (const match of text.matchAll(/\b(?:Bearer|Basic)\s+[^\s"',;]+/gi)) add(match.index, match.index + match[0].length);
      for (const match of text.matchAll(/\b([a-z0-9_][a-z0-9_.-]*)["']?\s*(?:[=:]|%3[da])\s*["']?([^\s"',;}&]+)/gi)) {
        if (sensitiveDiagnosticKey(match[1])) add(match.index + match[0].length - match[2].length, match.index + match[0].length);
      }
      for (const match of text.matchAll(/\/launch\/([^\s/?#"'<>]+)/gi)) {
        add(match.index + match[0].length - match[1].length, match.index + match[0].length);
      }
      if (hidePaths) for (const pattern of [DIAGNOSTIC_DRIVE_PATH, DIAGNOSTIC_UNC_PATH, DIAGNOSTIC_RELATIVE_PATH, DIAGNOSTIC_FOLDER_PATH]) {
        for (const match of text.matchAll(pattern)) add(match.index, match.index + match[0].length, "[path]");
      }
    };
    find(value);
    if (value.includes("%")) {
      const { decoded, offsets } = decodeDiagnosticValue(value);
      if (decoded !== value) find(decoded, offsets);
    }
    ranges.sort((left, right) => left.start - right.start || right.end - left.end);
    const merged: Redaction[] = [];
    for (const range of ranges) {
      const previous = merged.at(-1);
      if (previous && range.start < previous.end) previous.end = Math.max(previous.end, range.end);
      else merged.push({ ...range });
    }
    let result = "", cursor = 0;
    for (const range of merged) { result += value.slice(cursor, range.start) + range.replacement; cursor = range.end; }
    return result + value.slice(cursor);
  };
}

function diagnosticError(error: unknown, scrub: ReturnType<typeof diagnosticScrubber>) {
  const plain = error !== null && typeof error === "object"
    && [Object.prototype, null].includes(Object.getPrototypeOf(error));
  const properties = plain ? Object.getOwnPropertyDescriptors(error) : {};
  // A plain object's getters and inherited properties are never evaluated for diagnostics.
  const fields = error instanceof Error ? error as Error & NodeJS.ErrnoException : Object.fromEntries(
    Object.entries(properties).filter(([, descriptor]) => descriptor.enumerable && "value" in descriptor).map(([key, descriptor]) => [key, descriptor.value]));
  const scalar = (value: unknown) => typeof value === "number" ? value : typeof value === "string" ? scrub(value).slice(0, 200) : undefined;
  const detail: Json = Object.create(null);
  if (plain) for (const [key, descriptor] of Object.entries(properties)) {
    if (!descriptor.enumerable || !("value" in descriptor) || !["string", "number", "boolean"].includes(typeof descriptor.value)) continue;
    const decodedKey = decodeDiagnosticValue(key).decoded, baseKey = scrub(key).slice(0, 200);
    let detailKey = baseKey;
    for (let suffix = 2; Object.hasOwn(detail, detailKey); suffix++) detailKey = `${baseKey}#${suffix}`;
    detail[detailKey] = sensitiveDiagnosticKey(decodedKey) ? "[redacted]"
      : typeof descriptor.value === "string" ? scrub(descriptor.value).slice(0, 500) : descriptor.value;
    if (Object.keys(detail).length === 20) break;
  }
  return {
    name: scrub(typeof fields.name === "string" ? fields.name : error instanceof Error ? "Error" : plain ? "Object" : typeof error).slice(0, 200),
    message: scrub(error instanceof Error ? error.message : typeof error === "string" ? error
      : plain ? typeof fields.message === "string" ? fields.message : "" : Object.prototype.toString.call(error)).slice(0, 2000),
    osCode: scalar(fields.code),
    ...(plain ? { detail } : {}),
  };
}

function boundedDiagnostic(entry: Json): string {
  let serialized = JSON.stringify(entry);
  if (serialized.length > FAILURE_LOG_MAX_ENTRY && typeof entry.stack === "string") {
    // Escaping can make a frame cost more than its raw string length.
    let stack = entry.stack;
    while (serialized.length > FAILURE_LOG_MAX_ENTRY && stack.length) {
      stack = stack.slice(0, Math.max(0, stack.length - Math.ceil((serialized.length - FAILURE_LOG_MAX_ENTRY) / 2)));
      entry.stack = stack;
      serialized = JSON.stringify(entry);
    }
  }
  while (serialized.length > FAILURE_LOG_MAX_ENTRY) {
    const causes = entry.causes as Json[] | undefined;
    const detail = entry.detail as Json | undefined;
    if (causes?.length) {
      const remaining = Math.floor(causes.length / 2);
      // Drop the middle so both outer context and the deepest cause survive shrinking.
      causes.splice(Math.floor(remaining / 2), causes.length - remaining);
      entry.causesTruncated = true;
    } else if (detail && Object.keys(detail).length) delete detail[Object.keys(detail).at(-1)!];
    else if (typeof entry.message === "string" && entry.message.length) entry.message = entry.message.slice(0, Math.floor(entry.message.length / 2));
    else break;
    serialized = JSON.stringify(entry);
  }
  return serialized;
}

/** Only selected diagnostics stay on this PC. Never serialize the session, source or review inputs. */
async function logBridgeFailure(directory: string, stage: ProductionBridgeStage, code: string, error: unknown,
  session: ProductionBridgeSession | null) {
  try {
    const scrub = diagnosticScrubber(session), causes: Json[] = [], seen = new Set<object>();
    let causesTruncated = false;
    if (error !== null && typeof error === "object") seen.add(error);
    const visit = (parent: unknown, depth: number) => {
      if (parent === null || typeof parent !== "object") return;
      const descriptor = Object.getOwnPropertyDescriptor(parent, "cause");
      const aggregate = parent instanceof AggregateError && Array.isArray(parent.errors) ? parent.errors : [];
      if (depth === 5 || causes.length === 20) {
        if ((descriptor && "value" in descriptor) || aggregate.length) causesTruncated = true;
        return;
      }
      if (aggregate.length > 5) causesTruncated = true;
      const nested = [...(descriptor && "value" in descriptor ? [descriptor.value] : []),
        ...aggregate.slice(0, 5)];
      for (const cause of nested) {
        if (cause !== null && typeof cause === "object") {
          if (seen.has(cause)) continue;
          seen.add(cause);
        }
        if (causes.length === 20) { causesTruncated = true; return; }
        const { name, message, osCode } = diagnosticError(cause, scrub);
        causes.push({ name, message, osCode });
        visit(cause, depth + 1);
      }
    };
    visit(error, 0);
    const at = new Date().toISOString();
    const entry: Json = { at, stage, code, ...diagnosticError(error, scrub),
      ...(error instanceof Error && typeof error.stack === "string" ? {
        stack: scrub(error.stack.split(/\r?\n/).slice(1).filter(line => /^\s+at\s/.test(line)).join("\n"), false).slice(0, 4000),
      } : {}),
      ...(error instanceof Error && (typeof (error as NodeJS.ErrnoException).errno === "string" || typeof (error as NodeJS.ErrnoException).errno === "number")
        ? { errno: scrub(String((error as NodeJS.ErrnoException).errno)).slice(0, 200) } : {}),
      ...(causes.length ? { causes } : {}), ...(causesTruncated ? { causesTruncated: true } : {}), repeated: 1, lastAt: at };
    // Preserve numeric errno for tools which compare it to an OS error number.
    if (error instanceof Error && typeof (error as NodeJS.ErrnoException).errno === "number") entry.errno = (error as NodeJS.ErrnoException).errno;
    if (stage === "download" && error !== null && typeof error === "object") {
      for (const key of ["downloadedBytes", "elapsedMs", "attempts"]) {
        const descriptor = Object.getOwnPropertyDescriptor(error, key);
        if (descriptor && "value" in descriptor && typeof descriptor.value === "number"
          && Number.isFinite(descriptor.value) && descriptor.value >= 0) entry[key] = descriptor.value;
      }
    }
    const line = boundedDiagnostic(entry), target = path.join(directory, "bridge-failure.log");
    try {
      const info = await lstat(target);
      // lstat reports symlinks as non-files, so !isFile rejects them too.
      if (!info.isFile() || info.nlink !== 1) return;
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") return; }
    // 0o600 protects POSIX installs; Windows uses the containing folder's ACL instead.
    const file = await open(target, "a+", 0o600);
    let lines: string[], rewrite = false;
    try {
      const info = await file.stat();
      if (!info.isFile() || info.nlink !== 1) return;
      await file.chmod(0o600);
      lines = (await file.readFile("utf8")).split(/\r?\n/).filter(Boolean);
      let previous: Json = {};
      try { previous = object(JSON.parse(lines.at(-1) ?? "{}")); } catch { /* Retain older non-JSON lines. */ }
      if (previous.stage === entry.stage && previous.code === entry.code && previous.message === entry.message) {
        previous.repeated = (typeof previous.repeated === "number" ? previous.repeated : 1) + 1;
        previous.lastAt = at;
        lines[lines.length - 1] = boundedDiagnostic(previous);
        rewrite = true;
      } else {
        await file.appendFile(`${line}\n`, "utf8");
        lines.push(line);
      }
    } finally { await file.close(); }
    let bytes = lines.reduce((total, current) => total + Buffer.byteLength(current, "utf8") + 1, 0);
    while (lines.length > FAILURE_LOG_MAX_LINES || bytes > FAILURE_LOG_MAX_BYTES) {
      bytes -= Buffer.byteLength(lines.shift()!, "utf8") + 1;
      rewrite = true;
    }
    if (rewrite) {
      const temporary = path.join(directory, `.bridge-failure-${randomUUID()}.tmp`);
      try {
        await writeFile(temporary, lines.join("\n") + "\n", { flag: "wx", mode: 0o600 });
        await rename(temporary, target);
      } finally { await rm(temporary, { force: true }).catch(() => undefined); }
    }
  } catch { /* Diagnostics must never prevent the usual failure report. */ }
}

/** Polls only the explicit admin-created session queue. No legacy claim, content generation or AI call. */
export async function createProductionMockupBridge(input: { privateRoot: string; transport: ProductionBridgeTransport;
  onEvent?: (event: { code: string; sessionId?: string; stage?: ProductionBridgeStage }) => void }, dependencies: ProductionBridgeDependencies = {}) {
  if (!path.isAbsolute(input.privateRoot) || path.basename(input.privateRoot) !== "p"
    || path.basename(path.dirname(input.privateRoot)) !== "WoolimWorker") fail("MOCKUP_BRIDGE_PRIVATE_ROOT_INVALID");
  const root = await safeDirectory(input.privateRoot);
  const carryStoreRoot = path.join(path.dirname(root), "redaction-carry");
  const active = new Map<string, { server: LocalReviewServerHandle; record: SessionRecord }>();
  const retired = new Map<LocalReviewServerHandle, { directory: string; record: SessionRecord }>();
  const failedRetired = new Set<LocalReviewServerHandle>();
  let processing = false;
  const event = (code: string, sessionId?: string, stage?: ProductionBridgeStage) => input.onEvent?.({ code,
    ...(sessionId ? { sessionId } : {}), ...(stage ? { stage } : {}) });
  async function remoteReviewIsOpen(directory: string, record: SessionRecord, server?: LocalReviewServerHandle) {
    let response: Json;
    try { response = await input.transport.post(record.sessionId, { action: "status" }); }
    catch (error) {
      if (!(error instanceof Error) || error.message !== "MOCKUP_SESSION_NOT_OWNED") throw error;
      record.state = "cancelled";
      await saveRecord(directory, record);
      event("MOCKUP_REVIEW_CLOSED", record.sessionId);
      return false;
    }
    if (response.sessionId !== record.sessionId || !["preparing", "review", "uploading", "staged", "activated", "failed", "cancelled"].includes(String(response.status))) {
      fail("MOCKUP_BRIDGE_STATUS_INVALID");
    }
    if (["staged", "activated", "failed", "cancelled"].includes(String(response.status))) {
      record.state = response.status as SessionRecord["state"];
      await saveRecord(directory, record);
      event("MOCKUP_REVIEW_CLOSED", record.sessionId);
      return false;
    }
    if (response.reopenRequested === true && server) {
      if (!server.issueLaunchUrl) fail("MOCKUP_BRIDGE_REOPEN_UNAVAILABLE");
      const localReviewUrl = await server.issueLaunchUrl();
      await input.transport.post(record.sessionId, { action: "progress", status: "review", sourceHash: record.sourceHash, localReviewUrl });
      event("MOCKUP_REVIEW_REOPENED", record.sessionId);
    }
    return true;
  }
  const workDirectory = (record: SessionRecord) => {
    const name = record.workDirectory ?? "w";
    if (!/^w(?:[a-f0-9]{8})?$/.test(name)) fail("MOCKUP_BRIDGE_RESUME_RECORD_INVALID");
    return name;
  };
  const requireActiveReview = (record: SessionRecord) => {
    if (active.get(record.sessionId)?.record !== record || record.state !== "review") fail("MOCKUP_BRIDGE_REVIEW_STALE");
  };
  async function exclusivePreparation<T>(record: SessionRecord, action: () => Promise<T>) {
    requireActiveReview(record);
    if (processing) fail("MOCKUP_BRIDGE_PREPARATION_BUSY");
    processing = true;
    try { return await action(); } finally { processing = false; }
  }
  async function requireRemoteEditable(record: SessionRecord) {
    const response = await input.transport.post(record.sessionId, { action: "status" });
    if (response.sessionId !== record.sessionId || response.status !== "review") fail("MOCKUP_BRIDGE_REVIEW_NOT_EDITABLE");
  }
  async function verifiedLocalSource(directory: string, record: SessionRecord) {
    const sourcePath = path.join(directory, "s", "source.pptx"), info = await lstat(sourcePath);
    if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || info.size > 256 * 1024 * 1024) fail("MOCKUP_SOURCE_HASH_CHANGED");
    const bytes = await readFile(sourcePath);
    if (hash(bytes) !== record.sourceHash) fail("MOCKUP_SOURCE_HASH_CHANGED");
    return { sourcePath, bytes };
  }
  async function openReview(directory: string, record: SessionRecord, replacement?: SessionRecord) {
    const identity = { root: path.join(directory, workDirectory(record)), buildId: record.buildId };
    const reviewIdentity = { sourcePath: path.join(directory, "s", "source.pptx"), workRoot: identity.root, workId: record.workId, buildId: record.buildId };
    const server = await (dependencies.serve ?? startLocalReviewServer)({ ...identity, carryStoreRoot,
      preparationReview: {
        get: async () => { requireActiveReview(record); return (dependencies.review?.get ?? getPreparationReview)(reviewIdentity); },
        readEvidence: async (request) => { requireActiveReview(record); return (dependencies.review?.readEvidence ?? readPreparationReviewEvidence)(reviewIdentity, request); },
        prepareEvidence: async (request) => exclusivePreparation(record, async () => {
          await requireRemoteEditable(record);
          await verifiedLocalSource(directory, record);
          return (dependencies.review?.prepareEvidence ?? preparePreparationReviewEvidence)(reviewIdentity, request);
        }),
        apply: async (request) => exclusivePreparation(record, async () => {
          await requireRemoteEditable(record);
          const verified = await verifiedLocalSource(directory, record);
          const validate = () => (dependencies.review?.apply ?? applyPreparationReview)(reviewIdentity, request, { reviewedBy: "local-admin-review" });
          const options = await validate();
          // A failed preparation never changes the previous build/current pointer.
          // New private generation is activated only after every check succeeds.
          const generation = `w${randomUUID().replaceAll("-", "").slice(0, 8)}`;
          const workRoot = path.join(directory, generation);
          if (process.platform === "win32" && workRoot.length > 100) fail("WORK_ROOT_TOO_LONG");
          const prepared = await (dependencies.prepare ?? prepareLocalPptx)({ sourcePath: verified.sourcePath, workRoot,
            sourceFormatChoice: options.sourceFormatChoice, artworkReviews: options.artworkReviews,
            selectedSlideNumbers: options.selectedSlideNumbers });
          if (prepared.inspection.sourceHash !== record.sourceHash) fail("MOCKUP_SOURCE_HASH_CHANGED");
          if (prepared.status !== "held") await (dependencies.redact ?? initializePptxRedactions)({ root: workRoot, buildId: prepared.buildId, carryStoreRoot,
            source: verified.bytes, slideNumbers: [...prepared.selection.selected, ...prepared.selection.reserves] });
          await verifiedLocalSource(directory, record);
          await validate(); // Re-check the same old revision/source/evidence; do not regenerate approval timestamps.
          requireActiveReview(record);
          await requireRemoteEditable(record);
          const next: SessionRecord = { ...record, workDirectory: generation, buildId: prepared.buildId, workId: prepared.workId, state: "review" };
          const launchUrl = await openReview(directory, next, record);
          return { applied: true, buildId: next.buildId, launchUrl };
        }),
      },
      productionBridge: { sessionId: record.sessionId, workItemId: record.workItemId, stage: async (expectedSnapshotHash) => exclusivePreparation(record, async () => {
        const result = await (dependencies.withSnapshot ?? withVerifiedProductionMockupSnapshot)(identity, { mode: "full", expectedSnapshotHash }, async (snapshot) => {
          if (snapshot.descriptor.sourceHash !== record.sourceHash || snapshot.descriptor.localWorkId !== record.workId) fail("MOCKUP_BRIDGE_SOURCE_BINDING_CHANGED");
          return input.transport.stage({ id: record.sessionId, workItemId: record.workItemId }, snapshot);
        });
        record.state = "staged";
        await saveRecord(directory, record);
        event("MOCKUP_CANDIDATE_STAGED", record.sessionId);
        return result;
      }) } });
    try {
      if (!server.launchUrl) fail("MOCKUP_BRIDGE_LAUNCH_URL_MISSING");
      if (replacement) requireActiveReview(replacement);
      await input.transport.post(record.sessionId, { action: "progress", status: "review", sourceHash: record.sourceHash, localReviewUrl: server.launchUrl });
      if (replacement) await saveRecord(directory, record);
      const previous = active.get(record.sessionId);
      active.set(record.sessionId, { server, record });
      if (replacement && previous) retired.set(previous.server, { directory, record: previous.record });
      event("MOCKUP_REVIEW_READY", record.sessionId);
      return server.launchUrl;
    } catch (error) { await server.close(); throw error; }
  }
  return {
    async resume() {
      for (const entry of await readdir(root, { withFileTypes: true })) {
        if (!entry.isDirectory() || !UUID.test(entry.name)) continue;
        let directory = path.join(root, entry.name);
        let failureDirectory = root;
        const recordPath = path.join(directory, "bridge-session.json");
        try {
          directory = await safeDirectory(directory);
          failureDirectory = directory;
          const info = await lstat(recordPath);
          if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || info.size > 4096) fail("MOCKUP_BRIDGE_RESUME_RECORD_INVALID");
          const record = JSON.parse(await readFile(recordPath, "utf8")) as SessionRecord;
          if (record.version !== 1 || record.sessionId !== entry.name || !UUID.test(record.workItemId)
            || !UUID.test(record.buildId) || !UUID.test(record.workId) || !SHA.test(record.sourceHash) || !SHA.test(record.sourceBindingHash)
            || !["review", "staged", "failed", "cancelled", "activated"].includes(record.state)) fail("MOCKUP_BRIDGE_RESUME_RECORD_INVALID");
          workDirectory(record);
          if (record.state !== "review" || active.has(record.sessionId)) continue;
          // Confirm the owned server session before reading source bytes or
          // reopening a local editor after a restart. Cancellation is final.
          if (!await remoteReviewIsOpen(directory, record)) continue;
          await safeDirectory(path.join(directory, "s"));
          const sourcePath = path.join(directory, "s", "source.pptx"), sourceInfo = await lstat(sourcePath);
          if (!sourceInfo.isFile() || sourceInfo.isSymbolicLink() || sourceInfo.nlink !== 1 || sourceInfo.size > 256 * 1024 * 1024
            || hash(await readFile(sourcePath)) !== record.sourceHash) fail("MOCKUP_SOURCE_HASH_CHANGED");
          await openReview(directory, record);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
          const code = publicProductionBridgeError(error);
          event(code, entry.name, "resume");
          await logBridgeFailure(failureDirectory, "resume", code, error, null);
        }
      }
      return { resumed: active.size };
    },
    async tick() {
      if (processing) return { claimed: false, busy: true };
      processing = true;
      let session: ProductionBridgeSession | null = null;
      let stage: ProductionBridgeStage = "claim", failureDirectory = root;
      try {
        for (const [server, entry] of retired) {
          try { await server.close(); }
          catch (error) {
            failedRetired.add(server);
            const code = publicProductionBridgeError(error);
            event(code, entry.record.sessionId, "cleanup-retired");
            await logBridgeFailure(entry.directory, "cleanup-retired", code, error, null);
          } finally { retired.delete(server); }
        }
        for (const [id, entry] of active) {
          try {
            const stillOpen = entry.record.state === "review"
              && await remoteReviewIsOpen(path.join(root, id), entry.record, entry.server);
            if (!stillOpen) { await entry.server.close(); active.delete(id); }
          } catch (error) {
            const code = publicProductionBridgeError(error);
            event(code, id, "review-poll");
            await logBridgeFailure(path.join(root, id), "review-poll", code, error, null);
          }
        }
        if (active.size >= 3) return { claimed: false, busy: true };
        session = await input.transport.claim();
        if (!session) return { claimed: false, busy: false };
        session = validateBridgeSession(session);
        stage = "prepare-directory";
        const directory = await safeDirectory(path.join(root, session.id));
        failureDirectory = directory;
        const sourceDirectory = await safeDirectory(path.join(directory, "s"));
        const sourcePath = path.join(sourceDirectory, "source.pptx"), workRoot = path.join(directory, "w");
        if (process.platform === "win32" && workRoot.length > 100) fail("WORK_ROOT_TOO_LONG");
        stage = "download";
        const bytes = await input.transport.download(session), sourceHash = hash(bytes);
        stage = "write-source";
        try { await writeFile(sourcePath, bytes, { flag: "wx", mode: 0o600 }); }
        catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
          const info = await lstat(sourcePath);
          if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || info.size !== bytes.length || hash(await readFile(sourcePath)) !== sourceHash) fail("MOCKUP_SOURCE_HASH_CHANGED");
        }
        stage = "progress-preparing";
        await input.transport.post(session.id, { action: "progress", status: "preparing", sourceHash });
        stage = "prepare";
        const prepared = await (dependencies.prepare ?? prepareLocalPptx)({ sourcePath, workRoot });
        if (prepared.inspection.sourceHash !== sourceHash) fail("MOCKUP_SOURCE_HASH_CHANGED");
        if (prepared.status !== "held") {
          stage = "redact";
          await (dependencies.redact ?? initializePptxRedactions)({ root: workRoot, buildId: prepared.buildId, carryStoreRoot,
            source: bytes, slideNumbers: [...prepared.selection.selected, ...prepared.selection.reserves] });
        }
        stage = "save-record";
        const record: SessionRecord = { version: 1, sessionId: session.id, workItemId: session.workItemId, sourceHash,
          sourceBindingHash: session.sourceBindingHash, buildId: prepared.buildId, workId: prepared.workId, state: "review" };
        await saveRecord(directory, record);
        stage = "open-review";
        await openReview(directory, record);
        return { claimed: true, busy: false };
      } catch (error) {
        const code = publicProductionBridgeError(error);
        if (session) await input.transport.post(session.id, { action: "progress", status: "failed", errorCode: code }).catch(() => undefined);
        await logBridgeFailure(failureDirectory, stage, code, error, session);
        event(code, session?.id, stage);
        return { claimed: Boolean(session), busy: false, errorCode: code };
      } finally { processing = false; }
    },
    async close() {
      await Promise.all([...active.values()].map(({ server }) => server.close())
        .concat([...retired.keys()].map(server => server.close()),
          [...failedRetired].map(async server => { try { await server.close(); } catch { /* Retry only at shutdown, without blocking it. */ } })));
      active.clear(); retired.clear(); failedRetired.clear();
    },
  };
}
