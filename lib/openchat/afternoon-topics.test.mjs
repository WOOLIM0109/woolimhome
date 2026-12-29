import assert from "node:assert/strict";
import test from "node:test";

import { AFTERNOON_TOPICS, pickAfternoonTopic, renderAfternoonBody } from "./afternoon-topics.ts";

const 요일들 = [0, 1, 2, 3, 4, 5, 6];

test("요일마다 고를 주제가 여러 개 있다", () => {
  for (const weekday of 요일들) {
    assert.ok((AFTERNOON_TOPICS[weekday] || []).length >= 2, `${weekday} 요일 주제가 하나뿐입니다`);
  }
});

test("주제 제목과 식별자는 전체에서 겹치지 않는다", () => {
  const titles = 요일들.flatMap((weekday) => AFTERNOON_TOPICS[weekday].map((topic) => topic.title));
  const ids = 요일들.flatMap((weekday) => AFTERNOON_TOPICS[weekday].map((topic) => topic.id));
  assert.equal(new Set(titles).size, titles.length);
  assert.equal(new Set(ids).size, ids.length);
});

test("버린 주제는 다시 고르지 않는다", () => {
  const first = pickAfternoonTopic({ weekday: 2 });
  const second = pickAfternoonTopic({ weekday: 2, excludeTitles: [first.topic.title] });
  assert.notEqual(second.topic.title, first.topic.title);
});

test("「다른 주제」를 연달아 눌러도 매번 다른 글이 나온다", () => {
  const seen = [];
  let excludeTitles = [];
  for (let press = 0; press < AFTERNOON_TOPICS[1].length; press += 1) {
    const picked = pickAfternoonTopic({ weekday: 1, excludeTitles });
    seen.push(picked.topic.title);
    excludeTitles = [...excludeTitles, picked.topic.title];
  }
  assert.equal(new Set(seen).size, seen.length);
});

test("한 번도 쓰지 않은 주제를 먼저 고른다", () => {
  const pool = AFTERNOON_TOPICS[3];
  const picked = pickAfternoonTopic({
    weekday: 3,
    usage: [{ title: pool[0].title, usedOn: "2026-12-01" }],
  });
  assert.notEqual(picked.topic.title, pool[0].title);
  assert.equal(picked.reused, false);
});

test("모두 써 봤다면 가장 오래전에 쓴 주제로 돌아간다", () => {
  const pool = AFTERNOON_TOPICS[4];
  const usage = pool.map((topic, index) => ({
    title: topic.title,
    usedOn: `2026-12-${String(10 + index).padStart(2, "0")}`,
  }));
  const picked = pickAfternoonTopic({ weekday: 4, usage });
  assert.equal(picked.topic.title, pool[0].title);
  assert.equal(picked.reused, true);
});

test("요일 주제를 모두 버리면 다른 요일 주제까지 찾는다", () => {
  const excludeTitles = AFTERNOON_TOPICS[5].map((topic) => topic.title);
  const picked = pickAfternoonTopic({ weekday: 5, excludeTitles });
  assert.equal(picked.scope, "all");
  assert.ok(!excludeTitles.includes(picked.topic.title));
});

test("보관함을 다 버려도 글은 나온다", () => {
  const excludeTitles = 요일들.flatMap((weekday) => AFTERNOON_TOPICS[weekday].map((topic) => topic.title));
  const picked = pickAfternoonTopic({ weekday: 6, excludeTitles });
  assert.equal(picked.scope, "forced");
  assert.ok(picked.topic.title);
});

test("본문에 제목과 실무 순서가 모두 들어간다", () => {
  const topic = AFTERNOON_TOPICS[2][0];
  const body = renderAfternoonBody(topic);
  assert.ok(body.includes(`[${topic.title}]`));
  assert.ok(body.includes("실무 적용 순서"));
  topic.steps.forEach((step, index) => assert.ok(body.includes(`${index + 1}. ${step}`)));
  assert.ok(body.includes(topic.tip));
});

test("모든 주제가 화면에 필요한 칸을 갖추고 있다", () => {
  for (const weekday of 요일들) {
    for (const topic of AFTERNOON_TOPICS[weekday]) {
      assert.ok(topic.title && topic.useCase && topic.reason && topic.caution && topic.tip, topic.id);
      assert.ok(topic.steps.length >= 3, `${topic.id} 실무 순서가 부족합니다`);
      assert.ok(topic.keywords.length >= 3, `${topic.id} 키워드가 부족합니다`);
      assert.ok(topic.referenceUrls.every((url) => url.startsWith("https://")), `${topic.id} 참고 링크`);
    }
  }
});
