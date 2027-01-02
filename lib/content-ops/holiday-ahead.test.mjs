import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { holidayDayLabel, holidayPostsAfter, holidayPostState, kstDateOf, upcomingHolidayName } from "./holiday-ahead.ts";

const sql = readFileSync(new URL("../../supabase/migrations/20270103090000_holidays_2027.sql", import.meta.url), "utf8");
const holidays = Object.fromEntries([...sql.matchAll(/\('(2027-\d\d-\d\d)', '([^']+)'\)/g)].map((row) => [row[1], row[2]]));
const slot = (key, channel, weekday, format = "information") => ({ key, channel, format, weekday, hour: 9 });
const slots = [
  slot("c1", "naver_consulting", 1), slot("c3", "naver_consulting", 3), slot("c4", "naver_consulting", 4), slot("c5", "naver_consulting", 5),
  slot("d2", "naver_design", 2, "portfolio"), slot("d3", "naver_design", 3), slot("d4", "naver_design", 4), slot("h2", "homepage", 2),
];
const after = (from, channel) => holidayPostsAfter(from, channel, slots, holidays).map((post) => `${post.date} ${post.slotKey}`);

test("2027년 공휴일 24일을 넣고, 주말과 겹친 날은 대체공휴일이 따로 있다", () => {
  assert.equal(Object.keys(holidays).length, 24);
  assert.equal(Object.values(holidays).filter((name) => name.includes("대체공휴일")).length, 7);
});

test("설 연휴 바로 앞 글을 승인할 때만 묻는다", () => {
  assert.deepEqual(after("2027-02-05", "naver_consulting"), ["2027-02-08 c1"]);
  assert.deepEqual(after("2027-02-04", "naver_consulting"), []);
  assert.deepEqual(after("2027-02-04", "naver_design"), ["2027-02-09 d2"]);
  assert.deepEqual(after("2027-02-03", "naver_design"), []);
});

test("연휴가 이어지면 그 블로그 글을 한 번에 모은다", () => {
  assert.deepEqual(after("2027-09-09", "naver_design"), ["2027-09-14 d2", "2027-09-15 d3", "2027-09-16 d4"]);
  assert.deepEqual(after("2027-09-13", "naver_consulting"), ["2027-09-15 c3", "2027-09-16 c4"]);
});

test("작업 상태를 네 가지로 본다", () => {
  assert.deepEqual([null, "topic_candidate", "creating", "on_hold", "review_required", "published"].map(holidayPostState),
    ["none", "making", "making", "held", "ready", "ready"]);
});

test("한국 날짜로 보고, 지난 공휴일에는 표시하지 않는다", () => {
  assert.equal(kstDateOf("2027-02-07T23:00:00Z"), "2027-02-08");
  assert.equal(holidayDayLabel("2027-02-08"), "2월 8일(월)");
  assert.equal(upcomingHolidayName("2027-02-08T01:00:00Z", holidays, "2027-02-05"), "설날 연휴");
  assert.equal(upcomingHolidayName("2027-02-08T01:00:00Z", holidays, "2027-02-10"), null);
  assert.equal(upcomingHolidayName("2027-02-05T01:00:00Z", holidays, "2027-02-05"), null);
  assert.equal(upcomingHolidayName(null, holidays, "2027-02-05"), null);
});
