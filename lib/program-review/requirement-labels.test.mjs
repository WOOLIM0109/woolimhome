import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

/**
 * 관리자 공고 상세의 '지원 요건' 표에 **영문 키가 그대로 뜨지 않는지** 본다.
 *
 * `label()` 은 이름표가 없으면 키를 그대로 내놓는다. 그래서 요건에 칸을 더하고
 * `fieldNames` 를 안 고치면 화면에 `support_fields · 1` 같은 줄이 뜬다. 눈으로 보기
 * 전에는 모르고, 시험도 통과한다 — 2026-12-22 에 실제로 그럴 뻔했다.
 */

const REQUIREMENTS = new URL("./requirements.ts", import.meta.url);
const PANEL = new URL("../../components/admin/ProgramReviewOperations.tsx", import.meta.url);

async function canonicalKeys() {
  const source = await readFile(REQUIREMENTS, "utf8");
  const block = source.match(/export type Requirements = \{([\s\S]*?)\n\};/);
  assert.ok(block, "Requirements 선언을 찾지 못했다");
  return [...block[1].matchAll(/^  (\w+)\??:/gm)].map(match => match[1]).sort();
}

async function labelKeys() {
  const source = await readFile(PANEL, "utf8");
  const block = source.match(/const fieldNames: Record<string, string> = \{([\s\S]*?)\n\};/);
  assert.ok(block, "fieldNames 선언을 찾지 못했다");
  return [...block[1].matchAll(/(\w+):\s*"/g)].map(match => match[1]);
}

test("요건의 모든 칸에 한국어 이름표가 있다", async () => {
  const canonical = await canonicalKeys();
  const labels = new Set(await labelKeys());
  assert.ok(canonical.length > 10);
  // evidence 는 표에 칸으로 그리지 않고 각 줄의 '원문 근거' 로 쓰므로 이름표가 없어도 된다.
  const missing = canonical.filter(key => key !== "evidence" && !labels.has(key));
  assert.deepEqual(missing, [],
    `이름표 없는 요건 칸: ${missing.join(", ")} — components/admin/ProgramReviewOperations.tsx 의 fieldNames 에 넣어 주세요.`
    + " 없으면 관리자 화면에 영문 키가 그대로 뜹니다.");
});
