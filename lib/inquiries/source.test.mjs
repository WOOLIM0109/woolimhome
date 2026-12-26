import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { cleanInquiry, countInquiries, inquiryOrigin, inquirySourceLine, inquiryUrl } from "./source.ts";
import { contactSectionHtml } from "../content-ops/category-writing.ts";
import { portfolioContactSection, portfolioWritingFrom } from "../content-ops/portfolio-writing-rules.ts";

test("글 표시가 상담 링크에 붙고, 폼에서 그대로 돌아온다", () => {
  const html = contactSectionHtml("fund", { channel: "consulting", key: "2027-01-07-consult-thu" });
  assert.match(html, /woolimcompany\.kr\/contact\?from=2027-01-07-consult-thu/);
  assert.match(portfolioContactSection(portfolioWritingFrom("IR자료", null), "0b7d9f3a-1111-4222-8333-444455556666"), /woolim-site\.woolimcompany\.kr\/\?from=item-0b7d9f3a/);
  assert.doesNotMatch(contactSectionHtml("fund"), /from=/);
  const from = new URL(inquiryUrl("design", "2027-01-06-design-wed")).searchParams.get("from");
  assert.equal(cleanInquiry({ from }, "request_form").source_key, "2027-01-06-design-wed");
});

test("이름·연락처가 와도 담지 않고 이상한 값은 버린다", () => {
  const input = cleanInquiry({ name: "홍길동", phone: "010", heard: "지어낸 곳", from: "<script>", referrerHost: "blog.naver.com", landingPath: "/contact?token=x", category: "정책자금" }, "homepage");
  assert.deepEqual(input, { route: "homepage", heard: null, source_key: null, category: "정책자금", referrer_host: "blog.naver.com", landing_path: "/contact" });
  assert.equal(inquirySourceLine(cleanInquiry(null, "homepage")), "");
  assert.match(inquirySourceLine(input), /\[온 곳\] blog\.naver\.com에서 들어옴/);
});

test("고객이 고른 답이 먼저이고 없으면 들어온 곳으로 짐작한다", () => {
  const base = { heard: null, source_key: null, referrer_host: null };
  assert.equal(inquiryOrigin({ ...base, heard: "지인 소개", source_key: "a" }), "지인 소개");
  assert.equal(inquiryOrigin({ ...base, source_key: "a" }), "네이버 블로그");
  assert.equal(inquiryOrigin({ ...base, referrer_host: "search.naver.com" }), "네이버 검색");
  assert.equal(inquiryOrigin({ ...base, referrer_host: "www.google.com" }), "구글 검색");
  assert.equal(inquiryOrigin(base), "모름");
  assert.deepEqual(countInquiries([{ ...base, source_key: "k", title: "글" }, { ...base, source_key: "k", title: "글" }]).posts, [{ label: "글", count: 2 }]);
});

let db;
before(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    grant usage on schema public to anon,authenticated,service_role;
    alter default privileges in schema public grant all on tables to anon,authenticated;`);
  for (const file of ["20261222090000_content_planner.sql", "20261226010000_inquiries_keywords.sql"]) {
    await db.exec(await readFile(new URL(`../../supabase/migrations/${file}`, import.meta.url), "utf8"));
  }
});
after(() => db.close());

test("새 표는 서버만 읽고 쓰고, 기존 검색량이 첫 기록으로 옮겨진다", async () => {
  const { rows } = await db.query(`select has_table_privilege('anon',c.oid,'select') or has_table_privilege('authenticated',c.oid,'insert') as open,
    c.relrowsecurity as rls from pg_class c where relname in ('content_inquiries','content_keyword_checks','content_keyword_candidates')`);
  assert.equal(rows.length, 3);
  for (const row of rows) assert.deepEqual(row, { open: false, rls: true });
  const { rows: [count] } = await db.query("select (select count(*) from content_keyword_checks)::int as a, (select count(*) from content_keywords)::int as b");
  assert.equal(count.a, count.b);
  await db.exec("set role service_role");
  try {
    const input = cleanInquiry({ from: "2027-01-07-consult-thu", heard: "네이버 블로그" }, "request_form");
    const keys = Object.keys(input);
    await db.query(`insert into content_inquiries(${keys.join(",")}) values(${keys.map((_, i) => `$${i + 1}`).join(",")})`, Object.values(input));
    await assert.rejects(db.query("insert into content_inquiries(route) values('fax')"));
  } finally { await db.exec("reset role"); }
});

test("홈페이지 검색어를 넣어도 이미 조회한 값은 그대로고, 넣은 말은 후보에서 빠진다", async () => {
  await db.query("update content_keywords set monthly_search = 9999 where keyword = 'PPT제작'");
  await db.query(`insert into content_keyword_candidates(channel,keyword,category,monthly_search,found_on) values
    ('naver_consulting','수출바우처','공고 소식',16300,'2026-12-26'), ('naver_design','없는말','만드는 법·양식',100,'2026-12-26')`);
  await db.exec(await readFile(new URL("../../supabase/migrations/20261226120000_keywords_from_homepage.sql", import.meta.url), "utf8"));
  const { rows: [ppt] } = await db.query("select monthly_search, topic from content_keywords where keyword = 'PPT제작'");
  assert.deepEqual(ppt, { monthly_search: 9999, topic: "PPT제작" });
  const { rows } = await db.query("select keyword, status from content_keyword_candidates order by keyword");
  assert.deepEqual(rows, [{ keyword: "수출바우처", status: "added" }, { keyword: "없는말", status: "new" }]);
  const { rows: [count] } = await db.query("select count(*)::int as n, count(topic)::int as grouped from content_keywords");
  assert.equal(count.n, count.grouped);
});
