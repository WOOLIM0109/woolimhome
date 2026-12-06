import assert from "node:assert/strict";
import test from "node:test";

/**
 * 네이버 소유 확인 토큰 걸러내기.
 *
 * 왜 테스트가 필요한가 — 이 값은 **운영에서 한 번 넣고 다시 안 보는** 값입니다.
 * 잘못 들어가면 메타태그가 틀린 값으로 조용히 실리고, 네이버 쪽에서는 그냥
 * "소유 확인 실패"로만 보입니다. 실패했다는 사실이 우리 쪽 어디에도 안 남습니다.
 * 그래서 들어오는 모양을 코드에서 거르고, 그 규칙을 여기에 고정합니다.
 *
 * `lib/site-config.ts` 는 모듈을 읽는 시점에 `process.env` 를 한 번만 보기 때문에
 * 같은 프로세스에서 값을 바꿔 다시 불러올 수 없습니다. 그래서 거르는 규칙만
 * 같은 식으로 다시 적어 검사합니다. 규칙을 바꾸면 양쪽을 함께 바꿔야 합니다.
 */
const accept = (raw) => {
  const value = raw?.trim();
  if (!value) return null;
  return /^[a-f0-9]{20,80}$/i.test(value) ? value : null;
};

test("정상 토큰은 그대로 실린다", () => {
  const token = "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0";
  assert.equal(accept(token), token);
  assert.equal(accept(`  ${token}  `), token, "앞뒤 공백은 다듬어 받는다");
});

test("비어 있으면 메타를 내보내지 않는다", () => {
  // 빈 값으로 내보내면 네이버가 「확인 실패」로 읽습니다. 아예 안 싣는 쪽이 맞습니다.
  for (const empty of [undefined, null, "", "   ", "\n"]) {
    assert.equal(accept(empty), null, JSON.stringify(empty));
  }
});

test("환경변수에 흔히 섞여 들어가는 쓰레기는 거른다", () => {
  const token = "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0";
  const bad = [
    `"${token}"`,                         // 따옴표째 붙여넣기
    `'${token}'`,
    `naver-site-verification=${token}`,   // 메타태그 전체를 붙여넣기
    `<meta name="naver-site-verification" content="${token}" />`,
    `${token} ${token}`,                  // 두 개 붙여넣기
    "여기에_토큰_넣으세요",
    "TODO",
    "abc123",                             // 너무 짧다
    "g".repeat(40),                       // 16진수가 아니다
  ];
  for (const value of bad) {
    assert.equal(accept(value), null, value.slice(0, 40));
  }
});
