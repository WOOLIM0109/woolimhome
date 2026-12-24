#!/usr/bin/env node
/**
 * 분야 트리 옮기기 시험 — 운영에는 아무것도 쓰지 않는다.
 *
 * 시험 문구 49개(field-tree.json `test_cases`)를 운영과 같은 모델·설정으로 옮겨 보고 채점한다.
 * `--subjects <파일>` 을 주면 그 파일의 대상(공고·회사)도 옮겨 결과를 적는다 (채점 없이).
 *
 *   node --env-file=<키 파일> scripts/field-mapping-trial.mjs --out <결과.json> [--subjects <대상.json>] [--cases-only]
 *
 * 키 파일에는 GEMINI_API_KEY 한 줄만 있으면 된다. 키 값은 출력하지 않는다.
 */
import { readFileSync, writeFileSync } from "node:fs";
import {
  FIELD_MAPPING_RESPONSE_MAX_TOKENS, FIELD_MAPPING_RESPONSE_SCHEMA, FIELD_TEST_CASES,
  fieldMappingBatches, fieldMappingPrompt, fieldTestSubject, gradeFieldTestCase, normalizeFieldMappings,
} from "../lib/program-review/field-mapping.ts";

const args = process.argv.slice(2);
const option = (name) => { const at = args.indexOf(name); return at >= 0 ? args[at + 1] : null; };
const out = option("--out");
const subjectsFile = option("--subjects");
const casesOnly = args.includes("--cases-only");
const model = option("--model") || process.env.GEMINI_AUTOMATION_MODEL || "gemini-3.5-flash";
if (!out) { console.error("--out <결과.json> 이 필요합니다."); process.exit(2); }
if (!process.env.GEMINI_API_KEY) { console.error("GEMINI_API_KEY 가 없습니다 (--env-file 로 키 파일을 주세요)."); process.exit(2); }

async function ask(subjects) {
  const started = Date.now();
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: fieldMappingPrompt(subjects) }] }],
      generationConfig: {
        thinkingConfig: { thinkingLevel: option("--thinking") || "low" },
        responseMimeType: "application/json",
        responseJsonSchema: structuredClone(FIELD_MAPPING_RESPONSE_SCHEMA),
        maxOutputTokens: FIELD_MAPPING_RESPONSE_MAX_TOKENS,
      },
    }),
    signal: AbortSignal.timeout(120_000),
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`Gemini ${response.status}: ${body.slice(0, 300)}`);
  const payload = JSON.parse(body);
  const candidate = payload.candidates?.[0];
  const text = (candidate?.content?.parts ?? []).map((part) => part.text ?? "").join("");
  const usage = payload.usageMetadata ?? {};
  return {
    text, finishReason: candidate?.finishReason ?? null, ms: Date.now() - started,
    usage: { input: usage.promptTokenCount ?? 0, output: usage.candidatesTokenCount ?? 0,
      thoughts: usage.thoughtsTokenCount ?? 0, cached: usage.cachedContentTokenCount ?? 0 },
  };
}

async function mapAll(subjects) {
  const mapped = new Map(), calls = [];
  for (const batch of fieldMappingBatches(subjects)) {
    const answer = await ask(batch);
    calls.push({ subjects: batch.length, finishReason: answer.finishReason, ms: answer.ms, usage: answer.usage });
    if (answer.finishReason !== "STOP") throw new Error(`답이 끝까지 오지 않았습니다: ${answer.finishReason}`);
    const { mapped: got, missing } = normalizeFieldMappings(JSON.parse(answer.text), batch);
    if (missing.length) throw new Error(`답이 빠진 대상: ${missing.join(", ")}`);
    for (const [key, value] of got) mapped.set(key, value);
  }
  return { mapped, calls };
}

const report = { model, ran_at: new Date().toISOString(), cases: null, subjects: null };

const caseSubjects = FIELD_TEST_CASES.map((testCase, index) => fieldTestSubject(testCase, `t${index}`));
const { mapped: caseMapped, calls: caseCalls } = await mapAll(caseSubjects);
const graded = FIELD_TEST_CASES.map((testCase, index) => {
  const result = caseMapped.get(`t${index}`).phrases[0];
  return { phrase: testCase.phrase, title: testCase.title, needs_context: Boolean(testCase.needs_context),
    expect: testCase.expect_industry, must_not: testCase.must_not, got: result,
    problems: gradeFieldTestCase(testCase, result) };
});
const failed = graded.filter((row) => row.problems.length);
report.cases = { total: graded.length, passed: graded.length - failed.length, failed: failed.length,
  dropped: [...caseMapped.values()].reduce((sum, value) => sum + value.dropped, 0), calls: caseCalls, rows: graded };
console.log(`시험 문구 ${graded.length}개: 맞음 ${graded.length - failed.length} · 틀림 ${failed.length} · 버린 코드 ${report.cases.dropped}`);
for (const row of failed) console.log(`  ✗ ${row.phrase}${row.needs_context ? " (제목 필요)" : ""} — ${row.problems.join(" / ")} | 받은 것: ${row.got.industry.join(", ") || "-"}`);

if (subjectsFile && !casesOnly) {
  const subjects = JSON.parse(readFileSync(subjectsFile, "utf8"));
  const { mapped, calls } = await mapAll(subjects);
  report.subjects = { total: subjects.length, calls,
    rows: subjects.map((subject) => ({ key: subject.key, kind: subject.kind, title: subject.title, mapping: mapped.get(subject.key) ?? null })) };
  console.log(`대상 ${subjects.length}개를 ${calls.length}번 불러 옮겼습니다.`);
}

const usage = [...caseCalls, ...(report.subjects?.calls ?? [])].reduce((sum, call) => ({
  input: sum.input + call.usage.input, output: sum.output + call.usage.output, thoughts: sum.thoughts + call.usage.thoughts,
}), { input: 0, output: 0, thoughts: 0 });
console.log(`호출 ${caseCalls.length + (report.subjects?.calls.length ?? 0)}번 · 입력 ${usage.input} · 출력 ${usage.output} · 생각 ${usage.thoughts} 토큰`);
writeFileSync(out, JSON.stringify(report, null, 2));
process.exit(failed.length ? 1 : 0);
