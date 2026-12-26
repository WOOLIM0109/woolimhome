import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { createElement } from "react";
import * as runtime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import * as check from "../../lib/content-ops/consistency-check.ts";

const { outputText } = ts.transpileModule(
  readFileSync(new URL("./ConsistencyPanel.tsx", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } },
);
const exports = {};
vm.runInNewContext(outputText, { exports, require: (name) => (name === "react/jsx-runtime" ? runtime : check) });
const generated = { bodyHtml: "<p>핵심 조건은 아래와 같습니다.</p>", faq: [] };
const show = (record) => renderToStaticMarkup(createElement(exports.ConsistencyPanel, { record: { status: "checked", fixed: [], open: [], ...record }, generated }))
  .replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const item = { kind: "missing", quote: "핵심 조건은 아래와 같습니다.", fix: "", why: "[꼭 답할 것]인 모집 유형 안내가 빠졌습니다." };

test("못 고친 곳은 직원이 할 일을 적고, 지시문 제목은 보이지 않는다", () => {
  const text = show({ open: [item] });
  assert.match(text, /직접 고쳐 주세요/);
  assert.match(text, /할 일 · 공고나 자료에서 확인해/);
  assert.ok(!text.includes("[꼭 답할 것]"));
  assert.ok(!text.includes("하실 일 없음"));
  assert.match(show({ open: [{ ...item, kind: "timing" }] }), /맞는지 확인한 뒤/);
  assert.match(show({ open: [{ ...item, fix: "새 문장입니다." }] }), /이 문장으로 바꾸기: 「새 문장입니다.」/);
});

test("이미 고친 곳은 할 일이 없다고 적는다", () => {
  const text = show({ fixed: [{ ...item, fix: "새 문장입니다." }] });
  assert.match(text, /이미 고쳤습니다/);
  assert.match(text, /하실 일 없음/);
  assert.ok(!text.includes("직접 고쳐 주세요"));
});

test("확인을 못 했으면 직접 봐 달라고 한다", () => {
  assert.match(show({ status: "skipped", reason: "시간이 다 됐습니다." }), /앞뒤 확인을 못 했습니다 .*시간이 다 됐습니다/);
});
