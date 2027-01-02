import assert from "node:assert/strict";
import test from "node:test";

import { slidesToKeepLoaded } from "./slide-preload.ts";

test("보고 있는 장과 앞뒤 한 장을 준비한다", () => {
  assert.deepEqual(slidesToKeepLoaded(2, 5), [2, 3, 1]);
});

test("맨 끝에서는 처음으로 돌아간다", () => {
  assert.deepEqual(slidesToKeepLoaded(4, 5), [4, 0, 3]);
  assert.deepEqual(slidesToKeepLoaded(0, 5), [0, 1, 4]);
});

test("사진이 한 장뿐이면 그 한 장만 준비한다", () => {
  assert.deepEqual(slidesToKeepLoaded(0, 1), [0]);
});

test("사진이 두 장이면 같은 장을 두 번 세지 않는다", () => {
  assert.deepEqual(slidesToKeepLoaded(0, 2), [0, 1]);
  assert.deepEqual(slidesToKeepLoaded(1, 2), [1, 0]);
});

test("사진이 없으면 아무것도 준비하지 않는다", () => {
  assert.deepEqual(slidesToKeepLoaded(0, 0), []);
  assert.deepEqual(slidesToKeepLoaded(3, -1), []);
});

test("범위를 벗어난 번호가 들어와도 버티게 한다", () => {
  assert.deepEqual(slidesToKeepLoaded(7, 5), [2, 3, 1]);
  assert.deepEqual(slidesToKeepLoaded(-1, 5), [4, 0, 3]);
});

test("준비하는 장은 언제나 세 장을 넘지 않는다", () => {
  for (let total = 1; total <= 12; total += 1) {
    for (let active = 0; active < total; active += 1) {
      const slides = slidesToKeepLoaded(active, total);
      assert.ok(slides.length <= 3, `${total}장 중 ${active}번에서 ${slides.length}장을 준비했습니다`);
      assert.ok(slides.includes(active), "보고 있는 장이 빠졌습니다");
      assert.equal(new Set(slides).size, slides.length, "같은 장이 겹쳤습니다");
      assert.ok(slides.every((index) => index >= 0 && index < total), "없는 장을 준비했습니다");
    }
  }
});
