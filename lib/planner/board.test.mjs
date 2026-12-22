import assert from "node:assert/strict";
import test from "node:test";
import {
  approveBoard, approvePlan, canSubmitBoard, clashingIds, editTopic, planDifferences,
  removeTopic, restoreTopic, returnBoard, returnPlan, submitBoard, submitPlan, togglePick,
} from "./board.ts";
import { demoBoard, demoPlan } from "./demo.ts";
import { mondayOf } from "./labels.ts";

const TOPIC = "topic-early-startup";
const FRIDAY = "2027-01-15-naver_consulting";
const find = (topics, id) => topics.find((topic) => topic.id === id);

function submitted(...ids) {
  return submitBoard(ids.reduce(togglePick, demoBoard()));
}

test("아무것도 고르지 않으면 올릴 수 없고, 의견만 있어도 올릴 수 있다", () => {
  assert.equal(canSubmitBoard(demoBoard()), false);
  assert.equal(submitBoard(demoBoard()).stage, "staff");
  assert.equal(canSubmitBoard({ ...demoBoard(), opinion: "  " }), false);
  assert.equal(canSubmitBoard({ ...demoBoard(), opinion: "제조업 쪽으로" }), true);
});

test("직원이 올린 것만으로는 편성이 바뀌지 않는다", () => {
  const plan = demoPlan();
  const result = approveBoard(togglePick(demoBoard(), TOPIC), plan, [TOPIC]);
  assert.equal(result.plan, plan);
  assert.equal(result.board.stage, "staff");
});

test("대표가 승인한 제안만 편성에 들어간다", () => {
  const { board, plan } = approveBoard(submitted(TOPIC, "topic-ppt-cost"), demoPlan(), [TOPIC]);
  assert.equal(board.stage, "approved");
  assert.deepEqual(board.approvedIds, [TOPIC]);
  assert.equal(find(plan.approved, FRIDAY).keyword, "모두의창업");
  assert.equal(find(plan.approved, "2027-01-13-naver_design").keyword, "카탈로그제작");
  assert.equal(planDifferences(plan).length, 0);
});

test("직원이 고르지 않은 제안은 대표가 승인해도 들어가지 않는다", () => {
  const { board, plan } = approveBoard(submitted("task-case-memo"), demoPlan(), [TOPIC]);
  assert.deepEqual(board.approvedIds, []);
  assert.equal(find(plan.approved, FRIDAY).keyword, "혁신바우처");
});

test("제안을 승인해도 직원이 고치던 자리를 덮어쓰지 않는다", () => {
  const editing = editTopic(demoPlan(), FRIDAY, { title: "직원이 고친 제목" });
  const { plan } = approveBoard(submitted(TOPIC), editing, [TOPIC]);
  assert.equal(find(plan.draft, FRIDAY).title, "직원이 고친 제목");
  assert.equal(find(plan.approved, FRIDAY).keyword, "모두의창업");
});

test("돌려보내면 직원이 고른 것과 의견이 남는다", () => {
  const board = returnBoard(submitBoard({ ...togglePick(demoBoard(), TOPIC), opinion: "의견" }), " 한 번 더 ");
  assert.equal(board.stage, "staff");
  assert.deepEqual(board.pickedIds, [TOPIC]);
  assert.equal(board.opinion, "의견");
  assert.equal(board.ownerNote, "한 번 더");
});

test("올린 뒤에는 직원이 고르기를 바꿀 수 없다", () => {
  const board = submitted(TOPIC);
  assert.equal(togglePick(board, "topic-ppt-cost"), board);
});

test("편성을 고쳐도 승인 전에는 승인된 편성이 그대로다", () => {
  const plan = submitPlan(editTopic(demoPlan(), FRIDAY, { date: "2027-01-16" }));
  assert.equal(plan.stage, "owner");
  assert.equal(find(plan.approved, FRIDAY).date, "2027-01-15");
  assert.equal(find(approvePlan(plan).approved, FRIDAY).date, "2027-01-16");
});

test("승인을 기다리는 동안에는 편성을 고칠 수 없다", () => {
  const plan = submitPlan(removeTopic(demoPlan(), FRIDAY));
  assert.equal(editTopic(plan, FRIDAY, { title: "x" }), plan);
  assert.equal(restoreTopic(plan, FRIDAY), plan);
});

test("바뀐 것이 없으면 편성을 올리지 않는다", () => {
  assert.equal(submitPlan(demoPlan()).stage, "staff");
});

test("뺀 칸을 되살리면 달라진 것이 없어진다", () => {
  const removed = removeTopic(demoPlan(), FRIDAY);
  assert.deepEqual(planDifferences(removed).map((item) => item.type), ["removed"]);
  assert.deepEqual(planDifferences(restoreTopic(removed, FRIDAY)), []);
});

test("돌려보낸 편성은 고친 내용이 남는다", () => {
  const plan = returnPlan(submitPlan(removeTopic(demoPlan(), FRIDAY)), "이유가 궁금해요");
  assert.equal(plan.stage, "staff");
  assert.equal(planDifferences(plan).length, 1);
});

test("같은 날 같은 블로그에 두 편이면 알려 준다", () => {
  assert.equal(clashingIds(demoPlan().draft).size, 0);
  const plan = editTopic(demoPlan(), FRIDAY, { date: "2027-01-14" });
  assert.deepEqual([...clashingIds(plan.draft)].sort(), ["2027-01-14-naver_consulting", FRIDAY]);
});

test("시험 제안이 가리키는 칸이 편성표에 실제로 있다", () => {
  const ids = new Set(demoPlan().draft.map((topic) => topic.id));
  for (const { topicChange } of demoBoard().proposals) {
    if (topicChange) assert.ok(ids.has(topicChange.topicId));
  }
});

test("주는 월요일로 묶는다", () => {
  assert.equal(mondayOf("2027-01-15"), "2027-01-11");
  assert.equal(mondayOf("2027-01-11"), "2027-01-11");
  assert.equal(mondayOf("2027-01-17"), "2027-01-11");
});
