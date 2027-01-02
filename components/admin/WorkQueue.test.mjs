import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { CHANNELS, STATUS_LABELS } from "../../lib/content-ops/config.ts";
import * as queueView from "../../lib/content-ops/work-queue-view.ts";
import * as holidayAhead from "../../lib/content-ops/holiday-ahead.ts";
import { portfolioDisplayState } from "../../lib/portfolio/display-state.ts";
import { PORTFOLIO_DRAFT_STALE_MS } from "../../lib/portfolio/draft-state.ts";

const compiled = ts.transpileModule(
  readFileSync(new URL("./WorkQueue.tsx", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } },
).outputText;
const holdHint = "보류는 사유를 적어야 걸 수 있습니다.";

function all(root, predicate) {
  const found = [];
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== "object") return;
    if (predicate(node)) found.push(node);
    walk(node.props?.children);
  };
  walk(root);
  return found;
}

function words(node) {
  if (Array.isArray(node)) return node.map(words).join("");
  if (node && typeof node === "object") return words(node.props?.children);
  return node == null || typeof node === "boolean" ? "" : String(node);
}

async function harness({ status = "review_required", reviewMode = true, channel, itemOverrides = {}, patchResult, onPatch } = {}) {
  const item = {
    id: "hold-review-item", channel: "naver_consulting", format: "informational",
    title: "검토할 원고", status, review_note: null, metadata: {}, content_review_assets: [], ...itemOverrides,
  };
  const slots = [], pendingEffects = [], timers = [], requests = [], holidayAsks = [];
  let cursor = 0, tree;
  const intervals = new Map();
  let intervalId = 0;
  const changed = (previous, next) => !previous || !next || next.some((value, i) => value !== previous[i]);
  const hooks = {
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === "function" ? initial() : initial;
      return [slots[index], (next) => { slots[index] = typeof next === "function" ? next(slots[index]) : next; }];
    },
    useMemo(factory, deps) {
      const index = cursor++;
      if (!slots[index] || changed(slots[index].deps, deps)) slots[index] = { deps, value: factory() };
      return slots[index].value;
    },
    useCallback(callback, deps) { return hooks.useMemo(() => callback, deps); },
    useEffect(effect, deps) {
      const index = cursor++;
      if (!slots[index] || changed(slots[index].deps, deps)) {
        const previous = slots[index];
        const slot = slots[index] = { deps };
        pendingEffects.push(() => { previous?.cleanup?.(); slot.cleanup = effect(); });
      }
    },
  };
  const jsx = (type, props, key) => ({ type, props: props || {}, key });
  const identity = (value) => value;
  const dependencies = {
    react: hooks,
    "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "Fragment" },
    "lucide-react": new Proxy({}, { get: (_, name) => `icon-${String(name)}` }),
    "./StatusBadge": { default: "StatusBadge" },
    "./StoryMaterials": { default: "StoryMaterials" },
    "./HolidayPosts": { useHolidayPosts: () => ({ ask: async (...args) => { holidayAsks.push(args); }, element: null }) },
    "@/lib/content-ops/holiday-ahead": holidayAhead,
    "./ConsistencyPanel": { ConsistencyPanel: "ConsistencyPanel" },
    "@/lib/content-ops/case-note": { itemNoteRef: (id) => `item-${id}` },
    "./ProductionMockupEditor": { default: "ProductionMockupEditor" },
    "@/lib/portfolio/display-state": { portfolioDisplayState },
    "@/lib/portfolio/stall-state": { portfolioStallState: () => null },
    "@/lib/content-ops/editorial-style": { faqAnswerHtml: identity, faqQuestionHtml: identity },
    "@/lib/content-ops/sentence-line-breaks": { formatSentenceLineBreaks: identity },
    "@/lib/http/read-json": { readJsonResponse: (response) => response.json() },
    "@/lib/content-ops/status-history": { actorLabel: identity, statusHistoryOf: () => [] },
    "@/lib/content-ops/config": { CHANNELS, STATUS_LABELS },
    "@/lib/content-ops/work-queue-view": queueView,
    "@/lib/content-ops/source-section": { PRIVATE_PORTFOLIO_SOURCE_NOTE: "", sourceSectionHtml: () => "" },
    "@/lib/portfolio/hyundai-manual-mockups": { HYUNDAI_MANUAL_MOCKUP_LEGACY_TITLE: "현대 원고" },
  };
  const exports = {};
  vm.runInNewContext(compiled, {
    exports, URL, URLSearchParams, console,
    window: {
      setTimeout(callback) { timers.push(callback); return timers.length; }, clearTimeout() {},
      setInterval(callback) { const id = ++intervalId; intervals.set(id, callback); return id; },
      clearInterval(id) { intervals.delete(id); },
      location: { hash: "" }, addEventListener() {}, removeEventListener() {},
    },
    fetch: async (url, options = {}) => {
      const method = options.method || "GET";
      requests.push({ url, method, body: options.body ? JSON.parse(options.body) : null });
      if (method !== "GET") onPatch?.(item);
      const progress = method === "GET" && url === `/api/admin/content/${item.id}`;
      const draft = item.portfolio_jobs?.find((job) => job.job_type === "draft");
      const saving = draft?.status === "completed" && item.metadata?.portfolioStage !== "draft_completed";
      return { ok: true, json: async () => method === "GET"
        ? progress ? { id: item.id, status: item.status,
          jobStatus: draft?.status || null,
          execution: saving ? "saving" : draft?.status || "idle",
          displayState: saving ? { label: "본문 저장 중", detail: "본문 결과를 저장하고 있습니다." } : portfolioDisplayState(item) }
          : (reviewMode && item.status !== "review_required") || (channel && !reviewMode && item.status === "review_required") ? [] : [item]
        : patchResult || { id: item.id } };
    },
    require(name) {
      assert.ok(Object.hasOwn(dependencies, name), `Unexpected client import: ${name}`);
      return dependencies[name];
    },
  });
  const render = () => { cursor = 0; tree = exports.default({ reviewMode, channel }); };
  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      while (pendingEffects.length) pendingEffects.shift()();
      while (timers.length) timers.shift()();
      await new Promise((resolve) => setImmediate(resolve));
      render();
    }
  };
  const button = (label) => {
    const found = all(tree, (node) => node.type === "button" && words(node).trim() === label);
    assert.equal(found.length, 1, `Expected button: ${label}`);
    return found[0];
  };
  render();
  await flush();
  const headers = all(tree, (node) => node.type === "button" && node.props["aria-controls"]);
  assert.equal(headers.length, 1);
  headers[0].props.onClick();
  render();
  return {
    requests, button, item, intervals, holidayAsks,
    get tree() { return tree; },
    changeNote(value) {
      const notes = all(tree, (node) => node.type === "textarea" && node.props.placeholder === "수정 요청이나 가려야 할 내용을 적어주세요.");
      assert.equal(notes.length, 1);
      notes[0].props.onChange({ target: { value } });
      render();
    },
    typeInto(label, value) {
      const [field] = all(tree, (node) => node.props?.["aria-label"] === label);
      assert.ok(field, `Expected field: ${label}`);
      field.props.onChange({ target: { value } });
      render();
    },
    async click(label) {
      const target = button(label);
      assert.equal(Boolean(target.props.disabled), false, `${label} is disabled`);
      target.props.onClick();
      await flush();
    },
    async tick() {
      for (const callback of [...intervals.values()]) callback();
      await flush();
    },
  };
}

test("hold needs two non-whitespace characters while approval stays available", async () => {
  const h = await harness();
  for (const value of ["", " \t\n\u3000 ", "가", " 가 \t ", "😀"]) {
    h.changeNote(value);
    assert.equal(h.button("보류").props.disabled, true, JSON.stringify(value));
    assert.ok(words(h.tree).includes(holdHint));
    assert.equal(Boolean(h.button("완성본 승인").props.disabled), false);
  }
  for (const value of ["확인", " 가 \n 나 ", "😀가"]) {
    h.changeNote(value);
    assert.equal(h.button("보류").props.disabled, false, JSON.stringify(value));
    assert.equal(words(h.tree).includes(holdHint), false);
  }
  assert.equal(h.requests.filter((request) => request.method === "PATCH").length, 0);
});

test("hold sends a trimmed reason and keeps whitespace within the reason", async () => {
  const h = await harness();
  h.changeNote(" \t 가 나 \n ");
  await h.click("보류");
  const patches = h.requests.filter((request) => request.method === "PATCH");
  assert.equal(patches.length, 1);
  assert.deepEqual(patches[0], {
    url: "/api/admin/content/hold-review-item", method: "PATCH",
    body: { status: "on_hold", review_note: "가 나" },
  });
});

test("complete-draft approval still submits without a reason", async () => {
  const h = await harness();
  await h.click("완성본 승인");
  assert.deepEqual(h.requests.find((request) => request.method === "PATCH").body, {
    status: "approved", review_note: "",
  });
});

test("승인하면 그 블로그의 다음 공휴일 글을 묻고, 보류할 때는 묻지 않는다", async () => {
  const scheduled_at = "2027-02-05T01:00:00Z";
  const approved = await harness({ itemOverrides: { scheduled_at } });
  await approved.click("완성본 승인");
  assert.deepEqual(approved.holidayAsks, [["naver_consulting", scheduled_at]]);
  const held = await harness({ itemOverrides: { scheduled_at } });
  held.changeNote("수치 확인");
  await held.click("보류");
  assert.deepEqual(held.holidayAsks, []);
});

test("공휴일 글에는 먼저 봐 달라는 표시가 붙는다", async () => {
  const scheduled_at = "2027-02-08T01:00:00Z";
  const marked = await harness({ itemOverrides: { scheduled_at, holiday: "설날 연휴" } });
  assert.match(words(marked.tree), /공휴일 글 · 먼저 봐 주세요 · 2월 8일\(월\) 설날 연휴/);
  assert.doesNotMatch(words((await harness({ itemOverrides: { scheduled_at } })).tree), /공휴일 글/);
});

test("legacy reasonless holds can still be cleared or approved directly", async () => {
  for (const [label, expected] of [
    ["보류 해제 · 검토요청으로", { action: "clear_hold" }],
    ["확인했습니다 · 바로 승인", { status: "approved" }],
  ]) {
    const h = await harness({ status: "on_hold", reviewMode: false });
    assert.ok(words(h.tree).includes("기록된 사유가 없습니다."));
    await h.click(label);
    assert.deepEqual(h.requests.find((request) => request.method === "PATCH").body, expected);
  }
});

test("draft retry reports starting, polls checkpoints and stops polling after completion", async () => {
  const payload = { recoverStoredMockup: true, portfolioImageSetId: "active-set" };
  const h = await harness({
    reviewMode: false, status: "draft_waiting",
    itemOverrides: { channel: "naver_design", format: "portfolio", metadata: { portfolioStage: "design_completed", portfolioImageSet: { activeSetId: "active-set" } } },
    patchResult: { status: "queued", execution: "started", message: "본문 작성을 시작합니다. 진행 상태를 자동으로 확인합니다." },
    onPatch(item) { item.status = "creating"; item.portfolio_jobs = [{ id: "draft", job_type: "draft", status: "queued", payload }]; },
  });
  await h.click("③ 글만 다시 쓰기 · 이미지는 그대로 (AI 사용)");
  assert.equal(h.requests.filter((request) => request.method === "PATCH").length, 1);
  assert.ok(words(h.tree).includes("본문 작성을 시작합니다."));
  assert.ok(!words(h.tree).includes("본문만 다시 썼습니다"));
  assert.equal(h.intervals.size, 1);
  h.item.portfolio_jobs[0] = { ...h.item.portfolio_jobs[0], checkpointed: true, updated_at: new Date().toISOString() };
  const gets = h.requests.filter((request) => request.method === "GET").length;
  await h.tick();
  assert.ok(h.requests.filter((request) => request.method === "GET").length > gets);
  assert.equal(all(h.tree, (node) => node.type === "StatusBadge")[0].props.label, "이어서 쓰는 중");
  h.item.portfolio_jobs[0].updated_at = new Date(Date.now() - PORTFOLIO_DRAFT_STALE_MS).toISOString();
  await h.tick();
  assert.equal(all(h.tree, (node) => node.type === "StatusBadge")[0].props.label, "이어쓰기 대기");
  assert.equal(h.intervals.size, 1, "a broken chain still observes the next cron rescue");
  h.item.portfolio_jobs[0].status = "completed";
  await h.tick();
  assert.ok(words(h.tree).includes("본문 결과를 저장하고 있습니다."));
  assert.ok(!words(h.tree).includes("본문 작성이 완료되었습니다."));
  assert.equal(h.intervals.size, 1);
  h.item.status = "review_required";
  h.item.portfolio_jobs[0].status = "completed";
  h.item.metadata.portfolioStage = "draft_completed";
  h.item.metadata.generated = { bodyHtml: "<p>완성된 본문</p>" };
  await h.tick();
  assert.equal(h.intervals.size, 0);
});

test("channel workspace reports completion when the finished draft moves to the review queue", async () => {
  const h = await harness({
    reviewMode: false, status: "draft_waiting", channel: "naver_design",
    itemOverrides: { channel: "naver_design", format: "portfolio", metadata: { portfolioStage: "design_completed", portfolioImageSet: { activeSetId: "active-set" } } },
    patchResult: { status: "queued", execution: "started" },
    onPatch(item) { item.status = "creating"; item.portfolio_jobs = [{ id: "draft", job_type: "draft", status: "running",
      payload: { recoverStoredMockup: true, portfolioImageSetId: "active-set" } }]; },
  });
  await h.click("③ 글만 다시 쓰기 · 이미지는 그대로 (AI 사용)");
  assert.equal(all(h.tree, (node) => node.type === "article").length, 1);
  assert.equal(h.intervals.size, 1);
  await h.tick();
  assert.ok(h.requests.some((request) => request.method === "GET" && request.url.endsWith(`/${h.item.id}`)));
  assert.ok(words(h.tree).includes("본문을 작성하고 있습니다."));
  h.item.status = "review_required";
  h.item.portfolio_jobs[0].status = "completed";
  h.item.metadata.portfolioStage = "draft_completed";
  h.item.metadata.generated = { bodyHtml: "<p>저장된 본문</p>" };
  await h.tick();
  assert.equal(all(h.tree, (node) => node.type === "article").length, 0);
  assert.ok(words(h.tree).includes("본문 작성이 완료되었습니다."));
  assert.equal(h.intervals.size, 0);
});

test("직접 수정에서 FAQ 답을 고치면 질문과 함께 저장한다", async () => {
  const h = await harness({ itemOverrides: { metadata: { generated: {
    bodyHtml: "<p>본문</p>", faq: [{ question: "첫째", answer: "옛 답" }, { question: "둘째", answer: "그대로" }],
  } } } });
  await h.click("직접 수정하기 (AI 호출 없음)");
  h.typeInto("FAQ 1 답", "새 답");
  await h.click("수정 내용 저장");
  const { body } = h.requests.find((request) => request.method === "PATCH");
  assert.equal(body.action, "manual_edit");
  assert.equal(body.bodyHtml, "<p>본문</p>");
  assert.deepEqual(body.faq, [{ question: "첫째", answer: "새 답" }, { question: "둘째", answer: "그대로" }]);
});
