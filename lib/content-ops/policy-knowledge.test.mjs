import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

// policy-knowledge.ts 는 DB 를 부르므로 발췌 규칙만 같은 코드로 따로 확인합니다.
const source = readFileSync(new URL("./policy-knowledge.ts", import.meta.url), "utf8");

test("소식지 자료는 확인 정도를 지켜 쓰라고 지시한다", () => {
  assert.match(source, /「미확인」은 본문에 쓰지 않는다/);
  assert.match(source, /「보도 기준」은/);
});

test("디자인 글에는 소식지 자료를 넘기지 않는다", () => {
  const generate = readFileSync(new URL("./generate.ts", import.meta.url), "utf8");
  assert.match(generate, /slot\.channel === "naver_consulting" \? await policyKnowledgePrompt/);
});
