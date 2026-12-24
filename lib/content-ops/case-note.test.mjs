import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { CASE_NOTE_LIMIT, caseNoteProblem, caseNotePrompt, itemNoteRef, validNoteRef } from "./case-note.ts";
import { portfolioWritingFrom, portfolioWritingPrompt } from "./portfolio-writing-rules.ts";

const ITEM = "0d9c8b7a-1234-4abc-8def-0123456789ab";

test("메모가 없으면 글쓰기 지시가 한 글자도 달라지지 않는다", () => {
  for (const empty of [null, undefined, "", "   \n"]) assert.equal(caseNotePrompt(empty), "");
  const before = portfolioWritingPrompt(portfolioWritingFrom("IR자료", null));
  assert.equal(portfolioWritingPrompt(portfolioWritingFrom("IR자료", null, "")), before);
  const after = portfolioWritingPrompt(portfolioWritingFrom("IR자료", null, "발표 2주 전에 의뢰"));
  assert.ok(after.startsWith(before));
  assert.match(after, /발표 2주 전에 의뢰/);
  assert.match(after, /적혀 있지 않은 숫자/);
});

test("연락처와 주민등록번호는 막고, 기간이나 금액은 막지 않는다", () => {
  for (const bad of ["담당 010-1234-5678", "01012345678로 연락", "사무실 051-123-4567", "a.b@example.com", "900101-1234567", "가".repeat(CASE_NOTE_LIMIT + 1)]) {
    assert.ok(caseNoteProblem(bad), bad.slice(0, 20));
  }
  for (const good of ["", "발표 2주 전에 의뢰해서 1주 만에 끝냄", "2026-12-25 납품, 매출 1,200,000,000원", "40쪽을 12쪽으로 줄임"]) {
    assert.equal(caseNoteProblem(good), null, good);
  }
});

test("표는 편성 칸과 작업 항목만 받고, 서버 키만 읽는다", async () => {
  const db = new PGlite();
  try {
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);");
    for (const name of ["20261222150000_planner_writing.sql", "20261225030000_case_notes.sql"]) {
      await db.exec(await readFile(new URL(`../../supabase/migrations/${name}`, import.meta.url), "utf8"));
    }
    const add = (ref) => db.query("insert into content_case_notes(ref,note,updated_by) values($1,'메모','a')", [ref]);
    const image = (ref) => db.query("insert into content_plan_images(topic_id,path,file_name,content_type,size_bytes,uploaded_by) values($1,$1,'a.png','image/png',1,'a')", [ref]);
    for (const ref of ["2026-12-28-naver_consulting", itemNoteRef(ITEM), itemNoteRef(ITEM.toUpperCase())]) {
      assert.ok(validNoteRef(ref));
    }
    for (const ref of ["2026-12-28-naver_consulting", itemNoteRef(ITEM)]) { await add(ref); await image(ref); }
    for (const ref of ["item-1", "2026-12-28-homepage", "../x"]) {
      assert.equal(validNoteRef(ref), false);
      await assert.rejects(add(ref));
      await assert.rejects(image(ref));
    }
    const { rows: [access] } = await db.query(`select has_table_privilege('anon','content_case_notes','select') as anon,
      has_table_privilege('authenticated','content_case_notes','select') as member,
      has_table_privilege('service_role','content_case_notes','update') as server`);
    assert.deepEqual(access, { anon: false, member: false, server: true });
  } finally { await db.close(); }
});
