import assert from "node:assert/strict";
import test from "node:test";
import { applyManualFaq } from "./manual-faq.ts";

const current = [{ question: "묻는 말", answer: "옛 답" }, { question: "둘째", answer: "그대로" }];

test("고친 답만 바뀌고 나머지는 그대로다", () => {
  const next = applyManualFaq(current, [{ question: "묻는 말", answer: " 새 <strong>답</strong> " }, current[1]]);
  assert.deepEqual(next, [{ question: "묻는 말", answer: "새 <strong>답</strong>" }, current[1]]);
  assert.equal(current[0].answer, "옛 답");
});

test("쓸 수 없는 태그는 지운다", () => {
  const next = applyManualFaq(current.slice(0, 1), [{ question: "묻는 말", answer: '답<script>alert(1)</script><a href="https://x.com">곳</a>' }]);
  assert.ok(!/<script|<a/.test(next[0].answer));
});

test("빈 칸, 다른 개수, 이상한 모양은 받지 않는다", () => {
  for (const input of [
    [current[0]], [], null, "글", [current[0], null],
    [current[0], { question: "둘째", answer: " " }],
    [current[0], { question: "", answer: "그대로" }],
  ]) assert.equal(applyManualFaq(current, input), null);
});
