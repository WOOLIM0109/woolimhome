import assert from "node:assert/strict";
import test from "node:test";
import { runPlannerAction } from "./actions.ts";
import { isOwner } from "../auth.ts";
import { parsePolicyChanges } from "./knowledge.ts";
import { STARTER_MONTH, starterPlan } from "./starter.ts";
import { buildWeeklyBoard } from "./weekly-board.ts";

const KEYWORDS = [
  { channel: "naver_consulting", category: "공고 소식", keyword: "모두의창업", monthlySearch: 74400 },
  { channel: "naver_consulting", category: "기업인증", keyword: "메인비즈", monthlySearch: 3580 },
];
const CHANGE = {
  id: "modoo", title: "모두의 창업 확대", status: "confirmed", detail: "4,411억 원", writing: "금액은 써도 됩니다.",
  suggestion: { keyword: "모두의창업", title: "모두의창업 2027", reason: "가장 많이 찾습니다." },
};
const approvedPlan = () => ({ ...starterPlan(), approved: starterPlan().draft });
const context = (over = {}) => ({
  owner: false, month: STARTER_MONTH, today: "2027-01-04", weekStart: "2027-01-04",
  plan: approvedPlan(), board: null, keywords: KEYWORDS, policyChanges: [CHANGE], ...over,
});
const refused = (over, input, status) => assert.throws(
  () => runPlannerAction(context(over), input),
  (error) => error.name === "Error" && (status === undefined || error.status === status),
);
const DOCUMENT = "2027-01-06-naver_consulting";
const edit = (over = {}) => ({
  action: "edit-topic", id: DOCUMENT, date: "2027-01-06", title: "새 제목", keyword: "메인비즈", reuse: [], ...over,
});

test("직원은 승인도 돌려보내기도 할 수 없다", () => {
  const plan = { ...approvedPlan(), stage: "owner" };
  for (const action of ["approve-plan", "return-plan", "approve-board", "return-board"]) {
    refused({ plan }, { action, note: "x", ids: [] }, 403);
  }
  assert.equal(runPlannerAction(context({ plan, owner: true }), { action: "approve-plan" }).plan.stage, "staff");
});

test("첫 편성은 대표가 승인해야 정해진다", () => {
  const started = runPlannerAction(context({ plan: null }), { action: "start-plan" }).plan;
  assert.equal(started.approved.length, 0);
  refused({ plan: started }, { action: "start-board" }, 409);
  const submitted = runPlannerAction(context({ plan: started }), { action: "submit-plan" }).plan;
  const approved = runPlannerAction(context({ plan: submitted, owner: true }), { action: "approve-plan" }).plan;
  assert.equal(approved.approved.length, started.draft.length);
  refused({ plan: null, month: "2027-02" }, { action: "start-plan" });
});

test("검색어를 바꾸면 분류와 검색량은 저장된 값을 따른다", () => {
  const { plan } = runPlannerAction(context(), edit({ category: "가짜", monthlySearch: 999999 }));
  const topic = plan.draft.find((item) => item.id === DOCUMENT);
  assert.equal(topic.category, "기업인증");
  assert.equal(topic.monthlySearch, 3580);
});

test("맞지 않는 수정은 받지 않는다", () => {
  const original = approvedPlan().draft.find((item) => item.id === DOCUMENT);
  refused({}, edit({ keyword: "목록에없는말" }));
  refused({}, edit({ title: original.title }));
  refused({}, edit({ title: "  " }));
  refused({}, edit({ date: "2027-02-01" }));
  refused({}, edit({ date: "2027-01-32" }));
  refused({}, edit({ reuse: ["facebook"] }));
  refused({}, edit({ id: "없는칸" }));
  refused({ plan: { ...approvedPlan(), stage: "owner" } }, edit(), 409);
  refused({}, { action: "아무거나" });
});

test("포트폴리오 자리는 날짜와 다시 쓸 곳만 바뀐다", () => {
  const id = "2027-01-05-naver_design";
  const { plan } = runPlannerAction(context(), edit({ id, date: "2027-01-08", reuse: ["threads"] }));
  const topic = plan.draft.find((item) => item.id === id);
  assert.equal(topic.keyword, null);
  assert.equal(topic.date, "2027-01-08");
  assert.notEqual(topic.title, "새 제목");
});

test("제도 변화가 제안이 되고, 대표가 승인하면 일정에 들어간다", () => {
  let { board } = runPlannerAction(context(), { action: "start-board" });
  const proposal = board.proposals.find((item) => item.kind === "topic");
  assert.equal(proposal.topicChange.next.monthlySearch, 74400);
  board = runPlannerAction(context({ board }), { action: "toggle-pick", id: proposal.id }).board;
  board = runPlannerAction(context({ board }), { action: "submit-board", opinion: "의견" }).board;
  assert.equal(board.opinion, "의견");
  refused({ board }, { action: "toggle-pick", id: proposal.id }, 409);
  const result = runPlannerAction(context({ board, owner: true }), { action: "approve-board", ids: [proposal.id] });
  assert.ok(result.plan.approved.some((topic) => topic.keyword === "모두의창업"));
  assert.equal(result.board.stage, "approved");
});

test("이미 편성에 있는 검색어와 지난 자리는 제안하지 않는다", () => {
  const plan = approvedPlan();
  const base = { weekStart: "2027-01-04", today: "2027-01-04", plan, keywords: KEYWORDS };
  const planned = { ...CHANGE, suggestion: { ...CHANGE.suggestion, keyword: "예비창업패키지" } };
  assert.ok(!buildWeeklyBoard({ ...base, changes: [planned] }).proposals.some((item) => item.kind === "topic"));
  assert.equal(buildWeeklyBoard({ ...base, today: "2027-01-31", changes: [CHANGE] }).proposals.length, 0);
});

test("조회한 적 없는 검색어는 검색량을 비워 둔다", () => {
  const change = { ...CHANGE, suggestion: { ...CHANGE.suggestion, keyword: "처음보는사업" } };
  const [proposal] = buildWeeklyBoard({
    weekStart: "2027-01-04", today: "2027-01-04", plan: approvedPlan(), changes: [change], keywords: KEYWORDS,
  }).proposals;
  assert.equal(proposal.topicChange.next.monthlySearch, null);
});

test("제안은 다섯 개를 넘지 않는다", () => {
  const changes = Array.from({ length: 9 }, (_, index) => ({
    ...CHANGE, id: `c${index}`, suggestion: { ...CHANGE.suggestion, keyword: `사업${index}` },
  }));
  assert.ok(buildWeeklyBoard({
    weekStart: "2027-01-04", today: "2027-01-04", plan: approvedPlan(), changes, keywords: KEYWORDS,
  }).proposals.length <= 5);
});

test("확인 정도가 빠진 제도 변화는 통째로 받지 않는다", () => {
  assert.equal(parsePolicyChanges(JSON.stringify([CHANGE])).length, 1);
  assert.equal(parsePolicyChanges(JSON.stringify([CHANGE, { ...CHANGE, id: "b", status: undefined }])), null);
  assert.equal(parsePolicyChanges(JSON.stringify([CHANGE, CHANGE])), null);
  assert.equal(parsePolicyChanges("{}"), null);
  assert.equal(parsePolicyChanges("깨진 글"), null);
});

test("대표 계정이 비어 있으면 아무도 대표가 아니다", () => {
  const base = { ADMIN_EMAILS: "owner@example.test,staff@example.test", NODE_ENV: "production" };
  assert.equal(isOwner("owner@example.test", base), false);
  const set = { ...base, OWNER_EMAILS: "Owner@example.test, outsider@example.test" };
  assert.equal(isOwner("owner@example.test", set), true);
  assert.equal(isOwner("staff@example.test", set), false);
  assert.equal(isOwner("outsider@example.test", set), false);
  assert.equal(isOwner(null, set), false);
});
