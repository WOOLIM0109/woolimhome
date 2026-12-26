import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const ITEM = "11111111-1111-4111-8111-111111111111";
const COLUMN = "22222222-2222-4222-8222-222222222222";

test("다시 쓴 글은 서버만 읽고 쓰며, 원래 글을 지우면 함께 지워지고 칼럼을 지우면 연결만 끊긴다", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      grant usage on schema public to anon,authenticated,service_role;
      alter default privileges in schema public grant all on tables to anon,authenticated;
      create table public.content_work_items (id uuid primary key);
      create table public.column_posts (id uuid primary key);
      insert into content_work_items values ('${ITEM}'); insert into column_posts values ('${COLUMN}');`);
    await db.exec(await readFile(new URL("../../supabase/migrations/20261227090000_content_reuse.sql", import.meta.url), "utf8"));
    const insert = (channel, column = null) => db.query(
      "insert into content_reuse_drafts(work_item_id,channel,column_id,updated_by) values($1,$2,$3,'a@example.test')", [ITEM, channel, column]);
    await db.exec("set role service_role");
    await insert("homepage", COLUMN);
    await insert("threads");
    await assert.rejects(insert("threads"), /duplicate key/);
    await assert.rejects(insert("blog"), /check constraint/);
    for (const role of ["anon", "authenticated"]) {
      await db.exec(`reset role; set role ${role}`);
      await assert.rejects(db.query("select * from content_reuse_drafts"), /permission denied/);
    }
    await db.exec("reset role");
    await db.query("delete from column_posts");
    assert.equal((await db.query("select column_id from content_reuse_drafts where channel='homepage'")).rows[0].column_id, null);
    await db.query("delete from content_work_items");
    assert.equal((await db.query("select 1 from content_reuse_drafts")).rows.length, 0);
  } finally {
    await db.close();
  }
});
