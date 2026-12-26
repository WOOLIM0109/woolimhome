import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";

// policy-knowledge.ts 는 DB 를 부르므로, 고르는 함수 두 개만 떼어 실행합니다.
const source = readFileSync(new URL("./policy-knowledge.ts", import.meta.url), "utf8");
const pick = (name) => source.slice(source.indexOf(`export function ${name}`), source.indexOf("\n}\n", source.indexOf(`export function ${name}`)) + 2);
const js = ts.transpileModule(`const FACT_EXCERPT_LIMIT = 5000;\n${pick("searchTerms")}\n${pick("programName")}\n${pick("relevantChanges")}\n${pick("factExcerpt")}`, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const { programName, searchTerms, relevantChanges, factExcerpt } = await import(`data:text/javascript,${encodeURIComponent(js)}`);

const changes = [
  { title: "모두의 창업 예산 확정", detail: "4,411억", suggestion: { keyword: "모두의창업" } },
  { title: "초기창업패키지 469억(정부안)", detail: "예산 감소" },
];

test("제목 낱말은 쓰지 않고 검색어로만 고른다 (12/22 사업계획서 글에 예산 숫자가 섞였다)", () => {
  assert.deepEqual(searchTerms({ keyword: "사업계획서 작성법" }), ["사업계획서작성법"]);
  assert.deepEqual(relevantChanges(changes, searchTerms({ keyword: "사업계획서작성법" })), []);
  assert.deepEqual(searchTerms({ keyword: null }), []);
});

test("검색어를 직접 다루는 제도 변화만 넘긴다", () => {
  assert.equal(relevantChanges(changes, ["모두의창업"]).length, 1);
  assert.equal(relevantChanges(changes, ["초기창업패키지"]).length, 1);
});

test("지식파일은 검색어가 나오는 문단만 발췌한다", () => {
  const body = "부산 정책자금은 이렇다.\n\n모두의 창업 예산은 4,411억.\n\n부산정책자금 접수처.";
  const excerpt = factExcerpt(body, ["부산정책자금"]);
  assert.match(excerpt, /접수처/);
  assert.doesNotMatch(excerpt, /4,411/);
});

test("검색어가 속한 사업의 정식 이름으로도 찾고, 넓은 묶음 이름은 쓰지 않는다", () => {
  assert.equal(programName({ category: "정책자금", topic: "청년전용창업자금" }), "청년전용창업자금");
  assert.equal(programName({ category: "정책자금", topic: "정책자금" }), null);
  assert.equal(programName({ category: "지원사업·사업계획서", topic: "사업계획서작성" }), null);
  assert.equal(programName(null), null);
});
