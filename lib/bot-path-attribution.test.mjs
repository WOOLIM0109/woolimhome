import assert from "node:assert/strict";
import test from "node:test";
import { attributeBotPath, resolveImagePath } from "./bot-path-attribution.ts";

/**
 * 이 파일이 지키는 것은 한 가지입니다 — **지금 서비스되는 주소**가
 * `other` 로 떨어지지 않는 것.
 *
 * 예전 코드는 `projects`·`cases` 만 알고 있었습니다. 그런데 `next.config.ts` 가
 * 그 둘을 `/portfolio/*`·`/success/*` 로 308 이동시키므로 봇이 실제로 받아 가는
 * 주소는 뒤쪽입니다. 그래서 30일 봇 방문 4,371건 가운데 1,461건(33%)이
 * 「기타」로 쌓였습니다. 아래 표가 그 회귀를 막습니다.
 */
test("지금 서비스되는 주소가 각자 제 종류로 묶인다", () => {
  const cases = [
    ["/", "home", null],
    ["/about", "company", null],
    ["/services/consulting", "service", "consulting"],
    ["/portfolio", "portfolio", null],
    ["/portfolio/ppt", "portfolio", "ppt"],
    ["/portfolio/business-ir", "portfolio", "business-ir"],
    ["/success", "success", null],
    ["/success/funding", "success", "funding"],
    ["/columns", "column", null],
    ["/columns/b2b-cold-outbound-3steps", "column", "b2b-cold-outbound-3steps"],
    ["/news", "news", null],
    ["/contact", "contact", null],
  ];
  for (const [path, pageKind, entitySlug] of cases) {
    assert.deepEqual(attributeBotPath(path), { pageKind, entitySlug }, path);
  }
});

test("308로 이동당하는 옛 주소는 목적지와 같은 종류로 묶인다", () => {
  assert.deepEqual(attributeBotPath("/projects/design"), { pageKind: "portfolio", entitySlug: "design" });
  assert.deepEqual(attributeBotPath("/cases/ppt"), { pageKind: "success", entitySlug: "ppt" });
});

test("모르는 첫 칸만 기타로 떨어진다", () => {
  assert.deepEqual(attributeBotPath("/index.html"), { pageKind: "other", entitySlug: null });
  assert.deepEqual(attributeBotPath("/wp-login.php"), { pageKind: "other", entitySlug: null });
  assert.deepEqual(attributeBotPath("/sitemap.xml"), { pageKind: "other", entitySlug: null });
});

test("경로 끝 빗금과 한글 주소를 견딘다", () => {
  assert.deepEqual(attributeBotPath("/portfolio/ppt/"), { pageKind: "portfolio", entitySlug: "ppt" });
  assert.deepEqual(attributeBotPath("//about//"), { pageKind: "company", entitySlug: null });
  assert.deepEqual(attributeBotPath("/columns/%EC%B9%BC%EB%9F%BC"), { pageKind: "column", entitySlug: "칼럼" });
  // 깨진 퍼센트 인코딩이 와도 던지지 않고 원문을 그대로 둔다.
  assert.deepEqual(attributeBotPath("/columns/%E0%A4%A"), { pageKind: "column", entitySlug: "%E0%A4%A" });
});

test("슬러그를 쓰지 않는 종류는 뒷조각을 읽지 않는다", () => {
  assert.equal(attributeBotPath("/about/ceo").entitySlug, null);
  assert.equal(attributeBotPath("/contact/pricing").entitySlug, null);
});

/**
 * 이미지 인출(2026-12-07 추가).
 *
 * 2026-12-07 까지 `middleware.ts` 의 matcher 가 이미지 요청을 통째로 빼고
 * 있었습니다. 그래서 「이미지봇 0건」은 **안 왔다는 뜻이 아니라 안 적었다는
 * 뜻**이었습니다. 이제 적되, 글을 읽은 건수와 **반드시 갈라** 둡니다 —
 * 그림 한 장 받아 간 것이 「AI 가 우리 글을 읽었다」로 올라가면 안 됩니다.
 */
test("이미지는 asset 으로 갈라지고, 담긴 폴더가 슬러그가 된다", () => {
  // 포트폴리오 작업 이미지. 어느 작업의 그림인지가 슬러그로 보여야 한다.
  assert.deepEqual(
    attributeBotPath("/images/projects/aekyung/thumbnail.webp"),
    { pageKind: "asset", entitySlug: "aekyung" },
  );
  assert.deepEqual(
    attributeBotPath("/images/brand/woolim-brand-system-v2.webp"),
    { pageKind: "asset", entitySlug: "brand" },
  );
  assert.deepEqual(
    attributeBotPath("/logos/aekyung.png"),
    { pageKind: "asset", entitySlug: "logos" },
  );
  // next/image 의 `url` 을 못 읽었을 때 남는 경로도 이미지로 묶인다.
  assert.equal(attributeBotPath("/_next/image").pageKind, "asset");
});

/**
 * 못 1 — **확장자로만** 판정해야 한다.
 *
 * `public/portfolio/` 와 `/portfolio` 페이지가 같은 앞자리를 쓴다. 폴더
 * 이름으로 판정하면 포트폴리오 **페이지 방문이 이미지로 떨어져** 「어느
 * 페이지가 읽혔나」가 망가진다.
 */
test("이미지처럼 생긴 페이지 주소를 이미지로 오해하지 않는다", () => {
  assert.equal(attributeBotPath("/portfolio").pageKind, "portfolio");
  assert.equal(attributeBotPath("/portfolio/ppt").pageKind, "portfolio");
  assert.equal(attributeBotPath("/portfolio/mockup-templates").pageKind, "portfolio");
  // 확장자가 있어야 이미지다. 이건 실제로 그림 파일이므로 갈라져야 한다.
  assert.equal(attributeBotPath("/portfolio/mockup-templates/a.png").pageKind, "asset");
  // 이미지가 아닌 파일은 이미지로 묶지 않는다.
  assert.equal(attributeBotPath("/portfolio/manual/guide.pdf").pageKind, "portfolio");
  assert.equal(attributeBotPath("/sitemap.xml").pageKind, "other");
});

/** 못 2 — asset 은 어떤 글 종류로도 새어 나가서는 안 된다. */
test("이미지가 글 페이지 종류로 새지 않는다", () => {
  const assetPaths = [
    "/images/ceo/portrait.jpg",
    "/images/woolim-logo.png",
    "/images/design-portfolio/x.svg",
    "/images/proof/y.avif",
    "/icon.png",
    "/favicon.ico",
    "/images/projects/foo/01.JPEG",
  ];
  for (const path of assetPaths) {
    assert.equal(attributeBotPath(path).pageKind, "asset", path);
  }
});

/**
 * next/image 되돌리기. 이 값은 **요청에 실려 온 것**이라 믿지 않습니다.
 */
/**
 * 되돌리지 못한 `/_next/image` 의 슬러그.
 *
 * 폴더 이름을 그대로 쓰면 "_next" 가 슬러그로 남아, 「_next 작업의 그림」이라는
 * 있지도 않은 줄이 집계에 생긴다. 모르는 것은 null 로 둔다.
 */
test("되돌리지 못한 /_next/image 는 슬러그를 지어내지 않는다", () => {
  const r = attributeBotPath("/_next/image");
  assert.equal(r.pageKind, "asset");
  assert.equal(r.entitySlug, null, '"_next" 를 작업 이름처럼 적으면 안 된다');
});

test("next/image 의 url 을 원래 파일 경로로 되돌린다", () => {
  assert.equal(
    resolveImagePath("/_next/image", "/images/projects/aekyung/thumbnail.webp"),
    "/images/projects/aekyung/thumbnail.webp",
  );
  // 크기·품질은 버린다. 같은 그림이 크기별로 흩어지면 세는 뜻이 없다.
  assert.equal(
    resolveImagePath("/_next/image", "/images/brand/a.webp?w=640&q=75"),
    "/images/brand/a.webp",
  );
  // 이미지가 아닌 경로는 손대지 않는다.
  assert.equal(resolveImagePath("/columns/abc", "/images/x.png"), "/columns/abc");
});

test("밖에서 온 url 값을 믿지 않는다", () => {
  const untrusted = [
    "//evil.example/x.png",          // 다른 사이트
    "https://evil.example/x.png",    // 절대 주소
    String.raw`\\evil.example\x.png`,  // 역빗금
    "../../etc/passwd",              // 상대경로 거슬러 올라가기
    "",                              // 빈 값
    null,                            // 없음
  ];
  for (const value of untrusted) {
    assert.equal(
      resolveImagePath("/_next/image", value),
      "/_next/image",
      `받아들이면 안 되는 값: ${JSON.stringify(value)}`,
    );
  }
});
