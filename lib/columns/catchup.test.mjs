import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { columnBrandForWeekday, columnBrandOf, columnFamilies } from "./brands.ts";
import { dueColumns, missedColumnBrand } from "./catchup.ts";

/** 한국 날짜를 그대로 다루기 위해 UTC 자정으로 만듭니다. */
const 날짜 = (value) => new Date(`${value}T00:00:00Z`);

test("화요일은 컨설팅, 목요일은 디자인, 나머지 날은 없다", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(columnBrandForWeekday), [null, null, "consulting", null, "design", null, null]);
});

test("예약도 화·목에만 돈다", () => {
  const { crons } = JSON.parse(readFileSync(new URL("../../vercel.json", import.meta.url), "utf8"));
  assert.deepEqual(crons.filter((item) => item.path === "/api/cron/columns").map((item) => item.schedule), ["17 1 * * 2,4"]);
});

test("분류로 사업부를 가른다", () => {
  assert.equal(columnBrandOf("기획·디자인"), "design");
  assert.equal(columnBrandOf("사업계획서·IR"), "consulting");
  assert.equal(columnBrandOf(null), "consulting");
});

test("디자인 칼럼은 디자인 주제에서만 고른다", () => {
  assert.ok(columnFamilies("design").includes("회사소개서·브로슈어"));
  assert.ok(!columnFamilies("design").includes("정부지원사업·R&D"));
  assert.ok(!columnFamilies("consulting").includes("회사소개서·브로슈어"));
});

test("바뀐 첫 주에는 예전 요일을 놓친 것으로 세지 않는다", () => {
  assert.deepEqual(dueColumns(날짜("2026-12-29")), []);
  assert.deepEqual(dueColumns(날짜("2026-12-31")), [{ date: "2026-12-29", brand: "consulting" }]);
});

test("지난 일주일에 나왔어야 할 칼럼을 사업부와 함께 뽑는다", () => {
  assert.deepEqual(dueColumns(날짜("2027-01-12")), [
    { date: "2027-01-05", brand: "consulting" },
    { date: "2027-01-07", brand: "design" },
  ]);
  assert.deepEqual(dueColumns(날짜("2027-01-12"), 1), []);
});

test("모자란 사업부의 글을 채운다", () => {
  const due = dueColumns(날짜("2027-01-12"));
  assert.equal(missedColumnBrand(due, ["consulting"]), "design");
  assert.equal(missedColumnBrand(due, ["design", "design"]), "consulting");
  assert.equal(missedColumnBrand(due, ["design", "consulting"]), null);
  assert.equal(missedColumnBrand([], []), null);
});
