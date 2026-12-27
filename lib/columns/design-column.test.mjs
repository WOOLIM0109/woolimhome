import assert from "node:assert/strict";
import test from "node:test";
import { columnFamilies, DESIGN_COLUMN_RULES } from "./brands.ts";
import { columnWritingFrom } from "./column-writing.ts";
import { columnTopicPlanningRules, familyOfPost, underusedFamilies } from "./topic-plan.ts";

const plan = (topicFamily) => ({ topicFamily, primaryTopic: "주제", angle: "관점", audience: "대표", workingTitle: "제목", rationale: "" });

test("디자인 칼럼은 디자인 주제군을 돌려 쓰고, 쓴 주제군을 기억한다", () => {
  const written = { generation_metadata: { topicPlan: { topicFamily: "회사소개서·브로슈어" } }, title: "사업계획서" };
  assert.equal(familyOfPost(written), "회사소개서·브로슈어");
  const families = underusedFamilies([written], 6, columnFamilies("design"));
  assert.equal(families[0], "제안서·기획서");
  assert.ok(!families.includes("회사소개서·브로슈어"));
});

test("디자인 주제마다 디자인 글 순서를 쓴다", () => {
  assert.equal(columnWritingFrom(plan("IR·투자 자료"), "design").name, "IR·피치덱");
  assert.equal(columnWritingFrom(plan("인쇄 규격·재질"), "design").name, "만드는 법");
  assert.equal(columnWritingFrom(null, "design").name, "만드는 법");
  assert.equal(columnWritingFrom(plan("사업계획서·IR")).name, "지원사업·사업계획서");
});

test("디자인 규칙은 디자인 칼럼에만 붙는다", () => {
  const base = { families: [], recent: [], feedTitles: [] };
  assert.ok(columnTopicPlanningRules({ ...base, brandRules: DESIGN_COLUMN_RULES }).includes("디자인 사업부 글"));
  assert.ok(columnTopicPlanningRules({ ...base, topicHint: "회사소개서", brandRules: DESIGN_COLUMN_RULES }).includes("디자인 사업부 글"));
  assert.ok(!columnTopicPlanningRules(base).includes("디자인 사업부 글"));
});
