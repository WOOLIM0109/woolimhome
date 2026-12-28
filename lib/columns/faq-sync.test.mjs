import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { faqsFromContent } from "./faq-sync.ts";

test("본문의 질문과 답을 순서대로 뽑는다", () => {
  const html = '<p>본문</p><h3>본문 소제목</h3><section class="column-faq"><h2>자주 묻는 질문</h2>'
    + "<h3><strong>R&amp;D 공고는?</strong></h3><p>2월 <strong>예정</strong>입니다.</p>"
    + '<h3>양식은?</h3><p>공고문에</p><p>있습니다.</p></section><section class="column-sources"><h2>참고자료</h2></section>';
  assert.deepEqual(faqsFromContent(html), [
    { question: "R&D 공고는?", answer: "2월 예정입니다." },
    { question: "양식은?", answer: "공고문에 있습니다." },
  ]);
});

test("질문 칸이 없거나 비면 있던 목록을 건드리지 않게 null 을 준다", () => {
  assert.equal(faqsFromContent("<p>본문</p>"), null);
  assert.equal(faqsFromContent('<section class="column-faq"><h2>자주 묻는 질문</h2></section>'), null);
});

test("칼럼을 고쳐 저장하면 질문·답 목록도 함께 저장한다", () => {
  const route = readFileSync(new URL("../../app/api/admin/columns/[id]/route.ts", import.meta.url), "utf8");
  assert.match(route, /generation_metadata: faqs \? \{ \.\.\.existing\.generation_metadata, faqs \}/);
});
