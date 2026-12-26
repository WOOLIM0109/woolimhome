import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { assignKeywords, buildMonthPlan, monthPlanPrompt, monthSlots } from "./next-month.ts";
import { dueMonthlyWork } from "./monthly-work.ts";
import { starterTopics } from "./starter.ts";
import { DEMO_KEYWORDS } from "./demo.ts";
import { KEYWORD_CATEGORIES } from "./keyword-report-rules.ts";
import { clashingIds, submitPlan } from "./board.ts";
import { approvalMail, sendApprovalMail } from "./approval-mail.ts";

const slots = monthSlots("2027-02");
const filled = assignKeywords({ slots, keywords: DEMO_KEYWORDS, history: starterTopics() });
const reply = (skip) => JSON.stringify({ topics: filled.flatMap((slot, index) => (!slot.keyword || index === skip ? []
  : [{ number: index + 1, title: `${slot.keyword.keyword} 새 제목 ${index}`, reason: "이유", materials: ["캡처", "", "사례", "셋"] }])) });

test("2월은 주 7편씩 28편이고 같은 날 같은 블로그에 겹치지 않는다", () => {
  assert.equal(slots.length, 28);
  const plan = buildMonthPlan("2027-02", filled, reply());
  assert.equal(plan.draft.length, 28);
  assert.equal(clashingIds(plan.draft).size, 0);
  assert.equal(plan.draft.filter((topic) => topic.keyword === null).length, 4);
  assert.ok(plan.draft.every((topic) => topic.date.startsWith("2027-02-") && /^\d{4}-\d{2}-\d{2}-naver_(consulting|design)$/.test(topic.id)));
  assert.deepEqual([plan.approved.length, plan.stage], [0, "staff"]);
  assert.deepEqual(plan.draft[0].materials, ["캡처", "사례"]);
});

test("검색어는 분류에 맞게, 오래 안 쓴 것부터, 문의가 온 것을 앞세워 놓는다", () => {
  for (const slot of filled.filter((item) => item.keyword)) assert.equal(slot.keyword.category, slot.category);
  // 1월에 안 쓴 모두의창업이 공고 자리에 가장 먼저 온다.
  assert.equal(filled.find((slot) => slot.category === "공고 소식").keyword.keyword, "모두의창업");
  const asked = assignKeywords({ slots, keywords: DEMO_KEYWORDS, history: starterTopics(), inquiries: { 창업도약패키지: 2 } });
  assert.equal(asked.find((slot) => slot.category === "공고 소식").keyword.keyword, "창업도약패키지");
});

test("AI가 빠뜨리거나 옛 제목을 그대로 쓴 자리는 직원이 적게 남긴다", () => {
  const index = filled.findIndex((slot) => slot.keyword);
  assert.match(buildMonthPlan("2027-02", filled, reply(index)).draft[index].title, /제목을 적어 주세요/);
  const old = filled.findIndex((slot) => slot.earlier.length);
  const copied = JSON.stringify({ topics: [{ number: old + 1, title: filled[old].earlier[0].title }] });
  const topic = buildMonthPlan("2027-02", filled, copied).draft[old];
  assert.match(topic.title, /제목을 적어 주세요/);
  assert.equal(topic.similarPost.title, filled[old].earlier[0].title);
  assert.equal(buildMonthPlan("2027-02", filled, "깨진 답").draft.length, 28);
  assert.match(monthPlanPrompt({ month: "2027-02", today: "2027-01-20", slots: filled, intents: {}, policyChanges: [] }), /이미 쓴 제목/);
});

test("매달 정한 날부터 한 번만 한다", () => {
  assert.equal(dueMonthlyWork("2027-01-17", 18, null), false);
  assert.equal(dueMonthlyWork("2027-01-18", 18, "2026-12-22"), true);
  assert.equal(dueMonthlyWork("2027-01-25", 18, "2027-01-18"), false);
});

test("직원이 올리면 대표에게 무엇을 볼지 적어 보낸다", async () => {
  const draft = buildMonthPlan("2027-02", filled, reply());
  const first = approvalMail("submit-plan", { plan: submitPlan(draft), board: null });
  assert.match(first.subject, /2월 발행 일정 \(글 28편\)/);
  assert.match(first.text, /그 밖에 20개/);
  const approved = { ...draft, approved: draft.draft, draft: draft.draft.slice(1) };
  const next = approvalMail("submit-plan", { plan: submitPlan(approved), board: null });
  assert.match(next.subject, /바뀐 글 1편/);
  assert.match(next.text, /뺌: 1일/);
  assert.equal(approvalMail("edit-topic", { plan: draft, board: null }), null);
  for (const name of ["RESEND_API_KEY", "APPROVAL_MAIL_FROM", "APPROVAL_MAIL_TO"]) delete process.env[name];
  assert.equal(await sendApprovalMail(first), "off");
});

test("같은 묶음의 말은 한 달에 겹치지 않고, 묶음 안에서는 대표부터 돌아가며 쓴다", async () => {
  const sql = await readFile(new URL("../../supabase/migrations/20261226120000_keywords_from_homepage.sql", import.meta.url), "utf8");
  const keywords = [...sql.matchAll(/\('(naver_\w+)','([^']+)','([^']+)','([^']+)',(\d+),/g)]
    .map(([, channel, category, topic, keyword, volume]) => ({ channel, category, topic, keyword, monthlySearch: Number(volume) }));
  assert.ok(keywords.length > 250);
  for (const item of keywords) {
    assert.ok(KEYWORD_CATEGORIES[item.channel].includes(item.category), item.keyword);
    const lead = keywords.find((other) => other.channel === item.channel && other.keyword === item.topic);
    assert.equal(lead?.category, item.category, item.keyword);
  }
  let history = starterTopics();
  for (const month of ["2027-02", "2027-03"]) {
    const plan = assignKeywords({ slots: monthSlots(month), keywords, history });
    const topics = plan.flatMap((slot) => (slot.keyword ? [`${slot.channel}|${slot.keyword.topic}`] : []));
    assert.equal(new Set(topics).size, topics.length, month);
    history = [...history, ...buildMonthPlan(month, plan, "").draft];
  }
  const brochure = keywords.filter((item) => item.topic === "브로슈어제작");
  const slot = { date: "2027-02-03", channel: "naver_design", category: "업체 찾는 키워드" };
  const [first] = assignKeywords({ slots: [slot], keywords: brochure, history: [] });
  assert.equal(first.keyword.keyword, "브로슈어제작");
  const [next] = assignKeywords({ slots: [slot], keywords: brochure, history: [{ ...slot, keyword: "브로슈어제작", title: "옛 글" }] });
  assert.notEqual(next.keyword.keyword, "브로슈어제작");
  assert.equal(next.earlier[0].title, "옛 글");
});
