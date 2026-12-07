import assert from "node:assert/strict";
import test from "node:test";
import { CITATION_BOT_NAMES, isCitationBot } from "./citation-bots.ts";
import { BOT_PATTERNS, detectBot } from "./bot-detection.ts";

/**
 * 이 파일이 지키는 것은 세 가지입니다.
 *
 *  1. 인용 목록의 이름이 `bot-detection.ts` 가 실제로 붙이는 이름과 **글자까지 같은지**.
 *     한 글자라도 다르면 그 봇은 영원히 0건으로 집계되고, 아무도 눈치채지 못합니다.
 *     로닛에서 `OAI-SearchBot` 이 목록에 없어 2026-09부터 인용 집계가 통째로 샌 적이 있습니다.
 *  2. 학습 크롤러가 인용으로 섞여 들어가지 않는지.
 *  3. 로닛이 검토해서 뺀 것들이 다시 들어오지 않았는지.
 */
test("인용 목록의 이름이 실제로 붙는 봇 이름과 같다", () => {
  const detectable = new Set(BOT_PATTERNS.map((entry) => entry.name));
  for (const name of CITATION_BOT_NAMES) {
    assert.ok(detectable.has(name), `${name} 은 bot-detection.ts 가 붙이는 이름이 아니다`);
  }
});

test("실물 user-agent 가 인용으로 잡힌다", () => {
  const agents = [
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36; compatible; OAI-SearchBot/1.4; +https://openai.com/searchbot",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-User/1.0; +claude-user@anthropic.com)",
    "Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)",
    // 2026-12-07 추가. Exa 가 「사용자가 물을 때 그 자리에서 가져가는」 용으로 쓴다고 밝힌 봇.
    "Mozilla/5.0 (compatible; ExaUser/1.0; +https://exauser.crawler.exa.ai)",
  ];
  for (const agent of agents) {
    assert.ok(isCitationBot(detectBot(agent).name), agent);
  }
});

test("학습 크롤러는 인용이 아니다", () => {
  const trainers = [
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)",
    "CCBot/2.0 (https://commoncrawl.org/faq/)",
    "Mozilla/5.0 (compatible; Google-Extended)",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)",
  ];
  for (const agent of trainers) {
    assert.equal(isCitationBot(detectBot(agent).name), false, agent);
  }
});

/**
 * 아래는 로닛이 2026-10 ~ 2026-11-23 사이에 재 보고 **뺀** 것들입니다.
 * 이름이 그럴듯해서 다시 넣고 싶어지는 것들이라 못을 박아 둡니다.
 */
test("로닛이 검토해서 뺀 것들은 인용에 들어오지 않는다", () => {
  const excluded = [
    ["meta-webindexer", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36 (compatible; meta-webindexer/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler))"],
    ["Claude-SearchBot", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-SearchBot/1.0; +claudebot@anthropic.com)"],
    ["Reflectionbot", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Reflectionbot/1.0; +https://reflection.ai/bot) Chrome/151.0.0.0 Safari/537.36"],
    // Exa 는 봇이 둘이다. 훑는 쪽(ExaSearchBot)은 빼고 인출하는 쪽(ExaUser)만 넣는다.
    // 이름이 비슷해 한쪽을 지우거나 둘을 묶기 쉬우므로 양방향으로 못을 박는다.
    ["ExaSearchBot", "Mozilla/5.0 (compatible; ExaSearchBot/1.0; +https://crawler.exa.ai/)"],
  ];
  for (const [label, agent] of excluded) {
    assert.equal(isCitationBot(detectBot(agent).name), false, label);
  }
});

test("빈 값과 모르는 이름은 인용이 아니다", () => {
  assert.equal(isCitationBot(null), false);
  assert.equal(isCitationBot(""), false);
  assert.equal(isCitationBot("unknown-bot"), false);
  assert.equal(isCitationBot("Automated tool"), false);
});

/**
 * Exa 의 두 봇을 가르는 못. `ExaUser` 를 넣을 때 정규식이 `ExaSearchBot` 까지
 * 함께 잡아 버리면(예: /Exa/i) 훑기 183건이 인용으로 올라가 숫자가 2.5배 부풀어 오릅니다.
 * 2026-12-07 운영 실측으로 `ExaUser` 53건 / `ExaSearchBot` 183건입니다.
 */
test("Exa 의 인출봇과 훑기봇이 서로 섞이지 않는다", () => {
  const exaUser = detectBot("Mozilla/5.0 (compatible; ExaUser/1.0; +https://exauser.crawler.exa.ai)");
  const exaBot = detectBot("Mozilla/5.0 (compatible; ExaSearchBot/1.0; +https://crawler.exa.ai/)");
  assert.equal(exaUser.name, "ExaUser");
  assert.equal(exaBot.name, "ExaSearchBot");
  assert.equal(isCitationBot(exaUser.name), true, "ExaUser 는 인용이어야 한다");
  assert.equal(isCitationBot(exaBot.name), false, "ExaSearchBot 은 인용이 아니어야 한다");
});

/**
 * Exa 는 봇이 셋이다. 이미지는 `ExaUser-Images` 라는 별도 이름으로 가져간다
 * (Exa 공식 문서 exauser.crawler.exa.ai, 2026-11-02: "Images are fetched as ExaUser-Images").
 *
 * `/ExaUser/i` 는 `"ExaUser-Images"` 도 잡는다. `detectBot` 이 먼저 맞는 것을 쓰므로
 * `BOT_PATTERNS` 에서 `ExaUser-Images` 가 `ExaUser` **앞에** 있어야 한다. 순서가 뒤집히면
 * 이미지 가져간 것이 `ExaUser` 로 접혀 인용 수가 조용히 부푼다 — 이미지를 받아 간 것은
 * 「AI 가 우리 글을 가져갔다」가 아니다.
 *
 * 2026-12-07 로닛 로그 전수(400건)에 `-Images` 는 0건이다. 아직 오지 않았을 뿐이므로
 * 미리 갈라 두고, 순서가 바뀌면 여기서 깨지게 한다.
 */
test("ExaUser-Images 는 ExaUser 와 갈라지고 인용이 아니다", () => {
  const images = detectBot("Mozilla/5.0 (compatible; ExaUser-Images/1.0; +https://exauser.crawler.exa.ai)");
  assert.equal(images.name, "ExaUser-Images", "ExaUser 로 접히면 안 된다 — BOT_PATTERNS 순서를 확인할 것");
  assert.equal(isCitationBot(images.name), false, "이미지 인출은 인용이 아니다");
  assert.equal(CITATION_BOT_NAMES.includes("ExaUser-Images"), false, "인용 목록에 들어가면 안 된다");
});
