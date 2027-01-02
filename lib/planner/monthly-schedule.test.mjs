import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { dueMonthlyWork } from "./monthly-work.ts";

test("다음 달 준비 날짜: 검색량 1일, 초안 2일, 질문지 26일", async () => {
  const source = await readFile(new URL("../../app/api/cron/planner/route.ts", import.meta.url), "utf8");
  assert.deepEqual([...source.matchAll(/dueMonthlyWork\(today, (\d+)/g)].map((match) => Number(match[1])), [1, 2, 26]);
});

test("1일부터 하는 일도 그달에 한 번만 한다", () => {
  assert.equal(dueMonthlyWork("2027-02-01", 1, "2027-01-02"), true);
  assert.equal(dueMonthlyWork("2027-02-02", 1, "2027-02-01"), false);
  assert.equal(dueMonthlyWork("2027-01-25", 26, "2026-12-25"), false);
  assert.equal(dueMonthlyWork("2027-01-26", 26, "2026-12-25"), true);
});
