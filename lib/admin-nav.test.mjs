import assert from "node:assert/strict";
import test from "node:test";
import {
  activeGroupId, favoriteItems, isActive, MAX_FAVORITES, NAV_GROUPS, NAV_ITEMS, parseFavorites, toggleFavorite,
} from "./admin-nav.ts";

test("메뉴는 빠짐없이 한 번씩만 들어 있다", () => {
  const hrefs = NAV_ITEMS.map((item) => item.href);
  assert.equal(hrefs.length, 15);
  assert.equal(new Set(hrefs).size, hrefs.length);
  assert.deepEqual(NAV_GROUPS.map((group) => group.label), ["한눈에", "글 준비", "채널", "확인·발행", "공고·성과", "관리"]);
});

test("지금 화면이 든 묶음을 찾는다", () => {
  assert.equal(activeGroupId("/admin"), "overview");
  assert.equal(activeGroupId("/admin/planner"), "prepare");
  assert.equal(activeGroupId("/admin/columns/abc"), "channels");
  assert.equal(activeGroupId("/partner"), "manage");
  assert.equal(activeGroupId("/somewhere"), null);
});

test("전체 현황은 하위 화면에서 켜지지 않는다", () => {
  assert.equal(isActive("/admin/planner", "/admin"), false);
  assert.equal(isActive("/admin", "/admin"), true);
  // 이름이 앞부분만 같은 주소는 다른 화면이다
  assert.equal(isActive("/admin/planner-preview", "/admin/planner"), false);
});

test("깨진 저장값과 없는 주소는 버린다", () => {
  assert.deepEqual(parseFavorites(null), []);
  assert.deepEqual(parseFavorites("{"), []);
  assert.deepEqual(parseFavorites('{"a":1}'), []);
  assert.deepEqual(parseFavorites('["/admin/planner","/admin/gone","/admin/planner",3]'), ["/admin/planner"]);
});

test("즐겨찾기는 넣고 빼고, 한도를 넘지 않는다", () => {
  let list = toggleFavorite([], "/admin/planner");
  assert.deepEqual(list, ["/admin/planner"]);
  assert.deepEqual(toggleFavorite(list, "/admin/planner"), []);
  list = NAV_ITEMS.slice(0, MAX_FAVORITES).map((item) => item.href);
  assert.equal(toggleFavorite(list, NAV_ITEMS[MAX_FAVORITES].href), list);
  assert.equal(parseFavorites(JSON.stringify(NAV_ITEMS.map((item) => item.href))).length, MAX_FAVORITES);
});

test("즐겨찾기는 고른 순서대로 이름을 붙인다", () => {
  assert.deepEqual(favoriteItems(["/admin/schedule", "/admin"]).map((item) => item.label), ["발행 일정", "전체 현황"]);
});
