import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { COLUMN_CATEGORIES, CONSULTING_COLUMN_CATEGORIES, DESIGN_COLUMN_CATEGORY, columnCategory } from "./categories.ts";
import { COLUMN_DRAFT_SCHEMA } from "./draft-schema.ts";
import { COLUMN_TOPIC_FAMILIES } from "./topic-plan.ts";

test("AI 는 아홉 개 중에서만 고른다", () => {
  assert.equal(CONSULTING_COLUMN_CATEGORIES.length, 9);
  assert.deepEqual([...COLUMN_CATEGORIES], [...CONSULTING_COLUMN_CATEGORIES, DESIGN_COLUMN_CATEGORY]);
  // 컨설팅 글이 디자인 분류를 달면 디자인 칼럼으로 잘못 셉니다.
  assert.notEqual(columnCategory(DESIGN_COLUMN_CATEGORY), DESIGN_COLUMN_CATEGORY);
  assert.deepEqual([...COLUMN_DRAFT_SCHEMA.properties.category.enum], [...CONSULTING_COLUMN_CATEGORIES]);
});

test("발행된 글을 묶을 때 쓴 이름과 같다", () => {
  const sql = readFileSync(new URL("../../supabase/migrations/20261222130000_column_categories_cleanup.sql", import.meta.url), "utf8");
  const used = new Set([...sql.matchAll(/^\s*\('[^']+', '([^']+)'\)/gm)].map((match) => match[1]));
  assert.ok(used.size >= 8);
  for (const name of used) assert.ok(COLUMN_CATEGORIES.includes(name), name);
});

test("띄어쓰기나 가운뎃점만 다르면 같은 분류로 본다", () => {
  assert.equal(columnCategory("경영전략 · 조직"), "경영전략·조직");
  assert.equal(columnCategory("사업계획서, IR"), "사업계획서·IR");
});

test("목록에 없거나 비어 있으면 주제군으로 고르고, 그것도 없으면 기본값", () => {
  assert.equal(columnCategory("수출 물류 전략", "수출·해외진출"), "영업·수출");
  assert.equal(columnCategory("", "재무·수익구조"), "재무·자금운용");
  assert.equal(columnCategory(undefined, null), "경영전략·조직");
});

test("모든 주제군에 짝이 되는 분류가 있다", () => {
  const source = readFileSync(new URL("./categories.ts", import.meta.url), "utf8");
  for (const family of COLUMN_TOPIC_FAMILIES) assert.ok(source.includes(`"${family}": "`), family);
});
