import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { COMPANY_COLUMN_KEYS, MAKE_TYPES, UNWANTED_SUPPORT, parseCompanyColumn } from "./company-columns.ts";
import { saveSelfProfile } from "./profiles-store.ts";

const read = (name) => readFile(new URL(`../../supabase/migrations/${name}`, import.meta.url), "utf8");

test("화면이 받는 값과 저장소가 받는 값이 같다", async () => {
  const sql = await read("20270103090000_openchat_company_columns.sql");
  const start = sql.indexOf("create or replace function public.valid_openchat_self_profile_patch");
  const db = new PGlite();
  try {
    await db.exec(sql.slice(start, sql.indexOf("$$;", start) + 3));
    const 받나 = async (patch) => (await db.query("select public.valid_openchat_self_profile_patch($1) as ok", [JSON.stringify(patch)])).rows[0].ok;
    const 줄 = { name: "가", detail: null, status: "ongoing", ends_on: null };
    const 표본 = {
      rep_youth: ["all", "some", "no", "yes", 1, []],
      make_types: [[...MAKE_TYPES], [], ["공장"], "OEM", [1]],
      unwanted_support: [[...UNWANTED_SUPPORT], [], ["보조금"]],
      export_usd: [0, 63140, -1, 1.5, "100"],
      product_summary: ["가".repeat(1000), "가".repeat(1001), 3],
      prior_benefits: [[], [줄], [{ ...줄, detail: "나", ends_on: "2028-03-31" }], [{ ...줄, name: "" }], [{ ...줄, status: "x" }],
        [{ ...줄, ends_on: "내년" }], [{ ...줄, money: 1 }], [{ name: "가" }], ["글자"], [null], [[]], {}, Array(51).fill(줄)],
    };
    assert.deepEqual(Object.keys(표본).sort(), [...COMPANY_COLUMN_KEYS].sort());
    for (const [key, values] of Object.entries(표본)) for (const value of [...values, null]) {
      assert.equal(await 받나({ [key]: value }), parseCompanyColumn(key, value).ok, `${key} ${JSON.stringify(value).slice(0, 80)}`);
    }
    // 예전 칸은 그대로다.
    assert.equal(await 받나({ region: "부산", employees: 3, certifications_complete: true, notes: "가".repeat(4000), item_fields: ["앱"] }), true);
    for (const 나쁨 of [{ 없는칸: 1 }, { employees: -1 }, { founded_on: "2021" }, { certifications_complete: null }]) assert.equal(await 받나(나쁨), false);
  } finally { await db.close(); }
});

test("옮겨 적은 세 함수는 판 숫자 말고는 예전과 글자까지 같다", async () => {
  const before = (await read("20261221060000_openchat_stage1_rules.sql")).replace(/\r\n/g, "\n");
  const after = (await read("20270103090000_openchat_company_columns.sql")).replace(/\r\n/g, "\n");
  const head = "-- 판이 올라간 공고는 **추출을 다시 하지 않고";
  assert.equal(after.slice(after.indexOf(head)), before.slice(before.indexOf(head)).replace(/(matched_rule_version[=<])6/g, "$17"));
});

/** 제안을 적고 승인하는 길만 흉내 낸다. */
function 가짜({ version = 3, applyError = null } = {}) {
  const calls = [];
  const rows = ["cellavento", "woolim-company"].map(id => ({ id, name: id, aliases: [], profile: {}, version, updated_at: "2027-01-03" }));
  return { calls, from(table) {
    if (table === "openchat_program_self_profiles") return { select: () => ({ in: () => ({ order: async () => ({ data: rows, error: null }) }) }) };
    return { insert(row) { calls.push(["insert", row]); return { select: () => ({ single: async () => ({ data: { id: "p1" }, error: null }) }) }; } };
  }, async rpc(name, args) { calls.push([name, args.p_approve]); return args.p_approve && applyError ? { data: null, error: applyError } : { data: { status: "approved" }, error: null }; } };
}

test("자사 요건 저장: 버전이 맞을 때만 바뀐 칸을 적고, 실패하면 제안을 닫는다", async () => {
  const body = { profile_id: "cellavento", expected_version: 3, patch: { rep_youth: "all" } };
  const ok = 가짜();
  await saveSelfProfile(ok, body, "a@example.com");
  assert.deepEqual(ok.calls.map(row => row[0]), ["insert", "apply_openchat_program_profile_proposal"]);
  assert.equal(ok.calls[0][1].submitted_by, "a@example.com");
  for (const 나쁨 of [{ ...body, expected_version: 2 }, { ...body, profile_id: "other" }, { ...body, patch: {} },
    { ...body, patch: { rep_youth: "yes" } }, { ...body, extra: 1 }]) {
    const admin = 가짜();
    await assert.rejects(saveSelfProfile(admin, 나쁨, "a"));
    assert.deepEqual(admin.calls, [], "틀린 요청은 아무것도 적지 않는다");
  }
  const 충돌 = 가짜({ applyError: { code: "40001" } });
  await assert.rejects(saveSelfProfile(충돌, body, "a"), { status: 409 });
  assert.deepEqual(충돌.calls.at(-1), ["apply_openchat_program_profile_proposal", false]);
});
