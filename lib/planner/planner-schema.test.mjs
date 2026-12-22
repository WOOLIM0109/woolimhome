import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { STARTER_MONTH, starterPlan, starterTopics } from "./starter.ts";
import { buildWeeklyBoard } from "./weekly-board.ts";

let db;
before(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    grant usage on schema public to anon,authenticated,service_role;
    alter default privileges in schema public grant all on tables to anon,authenticated;`);
  await db.exec(await readFile(new URL("../../supabase/migrations/20261222090000_content_planner.sql", import.meta.url), "utf8"));
});
after(() => db.close());

const save = (plan, planVersion, board = null, boardVersion = 0) => db.query(
  "select save_content_planner('a@example.test','test',$1,$2,$3,$4)",
  [plan && JSON.stringify(plan), planVersion, board && JSON.stringify(board), boardVersion],
);
const plan = { ...starterPlan(), approved: starterTopics() };
const board = buildWeeklyBoard({ weekStart: "2027-01-04", today: "2027-01-04", plan, changes: [], keywords: [] });

test("편성 표는 서버 키만 읽고 쓴다", async () => {
  const { rows } = await db.query(`select c.relname, c.relrowsecurity as rls,
    has_table_privilege('anon',c.oid,'select') or has_table_privilege('authenticated',c.oid,'select')
      or has_table_privilege('authenticated',c.oid,'insert') as open,
    has_table_privilege('service_role',c.oid,'select') as server,
    has_table_privilege('service_role',c.oid,'delete') as removable
    from pg_class c where c.relkind='r' and c.relnamespace='public'::regnamespace`);
  assert.equal(rows.length, 5);
  for (const row of rows) assert.deepEqual({ ...row, relname: "" }, { relname: "", rls: true, open: false, server: true, removable: false });
  const { rows: [fn] } = await db.query(`select has_function_privilege('anon',oid,'execute') as anon,
    has_function_privilege('authenticated',oid,'execute') as member,
    has_function_privilege('service_role',oid,'execute') as server from pg_proc where proname='save_content_planner'`);
  assert.deepEqual(fn, { anon: false, member: false, server: true });
});

test("저장한 편성과 제안이 그대로 돌아오고, 늦은 저장은 덮어쓰지 못한다", async () => {
  await db.exec("set role service_role");
  try {
    await save(plan, 0);
    await save(null, 0, board, 0);
    await assert.rejects(save(plan, 0), /PLANNER_CONFLICT/);
    await save({ ...plan, stage: "owner" }, 1);
    await assert.rejects(save({ ...plan, ownerNote: "늦음" }, 1), /PLANNER_CONFLICT/);
    const { rows: [row] } = await db.query("select * from content_plans");
    assert.equal(row.stage, "owner");
    assert.equal(row.version, 2);
    assert.deepEqual(row.draft, plan.draft);
    const { rows: [saved] } = await db.query("select * from content_weekly_boards");
    assert.deepEqual(saved.proposals, board.proposals);
  } finally { await db.exec("reset role"); }
});

test("제안과 편성 중 하나가 밀리면 둘 다 저장되지 않는다", async () => {
  await assert.rejects(save({ ...plan, stage: "staff" }, 2, { ...board, stage: "approved" }, 99), /PLANNER_CONFLICT/);
  const { rows: [row] } = await db.query("select stage,version from content_plans");
  assert.deepEqual(row, { stage: "owner", version: 2 });
  const { rows: [log] } = await db.query("select count(*)::int as n from content_planner_events");
  assert.equal(log.n, 3);
});

test("첫 편성의 검색어와 분류가 키워드 표와 같다", async () => {
  const { rows } = await db.query("select channel,keyword,category,monthly_search from content_keywords");
  const known = new Map(rows.map((row) => [`${row.channel}|${row.keyword}`, row]));
  for (const topic of starterTopics().filter((item) => item.keyword)) {
    const row = known.get(`${topic.channel}|${topic.keyword}`);
    assert.ok(row, topic.keyword);
    assert.equal(row.monthly_search, topic.monthlySearch, topic.keyword);
    assert.equal(row.category, topic.category, topic.keyword);
  }
  assert.ok(starterTopics().every((topic) => topic.date.startsWith(STARTER_MONTH)));
});
