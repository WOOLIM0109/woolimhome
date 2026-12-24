import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { approvePlan, clashingIds } from "./board.ts";
import { starterPlan } from "./starter.ts";
import { NEW_BLOG_SLOTS } from "../content-ops/category-writing.ts";

const sql = (name) => readFile(new URL(`../../supabase/migrations/${name}`, import.meta.url), "utf8");

test("연말 편성은 승인 대기로 들어가고, 새 요일표의 자리와 하나씩 맞는다", async () => {
  const db = new PGlite();
  try {
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
    await db.exec(await sql("20261222090000_content_planner.sql"));
    await db.query("select save_content_planner('a@example.test','start-plan',$1,0,null,0)", [JSON.stringify(starterPlan())]);
    const seed = await sql("20261225010000_year_end_plan.sql");
    await db.exec(seed);
    await db.exec(seed); // 두 번 돌아도 칸이 늘지 않는다

    const { rows } = await db.query("select month,draft,approved,stage from content_plans order by month");
    const [december, january] = rows;
    assert.equal(december.stage, "owner");
    assert.equal(january.stage, "staff");
    assert.equal(january.draft.length, starterPlan().draft.length + 1);
    for (const row of rows) assert.equal(row.approved.length, 0);

    const topics = [...december.draft, ...january.draft.filter((topic) => topic.date < "2027-01-04")];
    const expected = [];
    for (let day = Date.UTC(2026, 11, 25); day <= Date.UTC(2027, 0, 1); day += 86_400_000) {
      const date = new Date(day);
      for (const slot of NEW_BLOG_SLOTS) {
        if (slot.weekday === date.getUTCDay()) expected.push(`${date.toISOString().slice(0, 10)}-${slot.channel}`);
      }
    }
    assert.deepEqual(topics.map((topic) => topic.id).sort(), expected.sort());
    assert.equal(clashingIds(december.draft).size ?? clashingIds(december.draft).length, 0);

    const { rows: known } = await db.query("select channel,keyword,monthly_search from content_keywords");
    for (const topic of topics.filter((item) => item.keyword)) {
      assert.equal(topic.id, `${topic.date}-${topic.channel}`);
      const row = known.find((item) => item.channel === topic.channel && item.keyword === topic.keyword);
      assert.equal(row?.monthly_search, topic.monthlySearch, topic.keyword);
    }
    const approved = approvePlan({ month: "2026-12", ownerNote: "", ...december });
    assert.equal(approved.approved.length, 7);
  } finally { await db.close(); }
});
