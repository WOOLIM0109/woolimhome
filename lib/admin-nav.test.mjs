import assert from "node:assert/strict";
import test from "node:test";
import {
  activeGroupId, favoriteItems, isActive, MAX_FAVORITES, NAV_GROUPS, NAV_ITEMS, parseFavorites, toggleFavorite,
} from "./admin-nav.ts";
import { channelHref, findChannel, parseTab } from "./admin-brands.ts";

test("메뉴는 빠짐없이 한 번씩만 들어 있다", () => {
  const hrefs = NAV_ITEMS.map((item) => item.href);
  assert.equal(hrefs.length, 28);
  assert.equal(new Set(hrefs).size, hrefs.length);
  assert.deepEqual(NAV_GROUPS.map((group) => group.label), ["한눈에", "울림컴퍼니 디자인", "울림컴퍼니 컨설팅", "셀라벤토", "로닛", "함께 쓰는 메뉴"]);
});

test("지금 화면이 든 묶음을 찾는다", () => {
  assert.equal(activeGroupId("/admin"), "overview");
  assert.equal(activeGroupId("/admin/planner"), "shared");
  assert.equal(activeGroupId("/admin/brand/design/instagram"), "design");
  assert.equal(activeGroupId("/partner"), "shared");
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

test("자리를 옮긴 예전 주소는 새 메뉴를 켜고 즐겨찾기도 이어진다", () => {
  assert.equal(activeGroupId("/admin/naver-design"), "design");
  assert.equal(activeGroupId("/admin/columns/edit/abc"), "consulting");
  assert.equal(isActive("/admin/naver-consulting", "/admin/brand/design/blog"), false);
  assert.deepEqual(
    parseFavorites('["/admin/naver-design","/admin/columns","/admin/brand/design/blog","/admin/reuse"]'),
    ["/admin/brand/design/blog", "/admin/brand/consulting/column"],
  );
});

test("브랜드와 채널 주소를 읽고, 없는 조합은 거른다", () => {
  assert.equal(findChannel("design", "column")?.brand.blog, "naver_design");
  assert.equal(findChannel("loneat", "column"), null);
  assert.equal(findChannel("nope", "blog"), null);
  assert.equal(channelHref("design", "threads", "write"), "/admin/brand/design/threads?tab=write");
  assert.equal(parseTab("publish"), "publish");
  assert.equal(parseTab(["write"]), "plan");
});
