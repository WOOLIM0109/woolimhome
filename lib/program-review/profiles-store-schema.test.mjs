import assert from "node:assert/strict";
import test from "node:test";
import { readFile, readdir } from "node:fs/promises";

/**
 * 자사 프로필이 받는 칸 목록이 **세 군데에서 같은지** 대조한다.
 *
 *   1. `profiles-store.ts`  의 `PROFILE_FIELDS`   — 자사 제안을 받는 쪽
 *   2. `customer-profiles.ts` 의 `PROFILE_KEYS`   — 고객사 요건을 받는 쪽
 *   3. 마이그레이션의 `valid_openchat_self_profile_patch` — 저장소가 끝내 막는 쪽
 *
 * 왜 필요한가: 11-03 에 분야 칸(`item_fields`/`item_not_fields`)을 2·3 에만 넣고
 * 1 을 빠뜨렸다. 시험·타입검사·린트가 모두 통과하는데 자사 프로필만 그 칸을
 * 적을 길이 없었다. 반대로 1 에만 넣으면 운영에서 제안 저장이 503 으로 떨어진다.
 * 양쪽 다 조용히 어긋나므로 여기서 이름을 맞대어 본다.
 */

const DIR = new URL("../../supabase/migrations/", import.meta.url);
const FUNCTION = "function public.valid_openchat_self_profile_patch";

/** 그 함수를 마지막으로 정의한 마이그레이션. 뒤에 또 고치면 자동으로 그 파일을 본다. */
async function latestValidatorSource() {
  const names = (await readdir(DIR)).filter(name => name.endsWith(".sql")).sort();
  for (const name of names.reverse()) {
    const text = await readFile(new URL(name, DIR), "utf8");
    if (text.includes(FUNCTION)) return { name, text };
  }
  assert.fail(`${FUNCTION} 를 정의한 마이그레이션이 없다`);
}

/** `item.key not in ('a','b', ...)` 에서 이름만 꺼낸다. */
function sqlKeys(text) {
  const start = text.indexOf(FUNCTION);
  const clause = text.slice(start).match(/item\.key not in \(([^)]*)\)/);
  assert.ok(clause, "허용 칸 목록(item.key not in (...))을 찾지 못했다");
  return [...clause[1].matchAll(/'([^']+)'/g)].map(match => match[1]).sort();
}

/** TypeScript 의 `const 이름 = [...] as const;` 에서 이름만 꺼낸다. 주석은 버린다. */
async function tsKeys(file, name) {
  const text = await readFile(new URL(file, import.meta.url), "utf8");
  const declaration = text.match(new RegExp(`${name} = \\[([\\s\\S]*?)\\] as const;`));
  assert.ok(declaration, `${name} 선언을 찾지 못했다`);
  const body = declaration[1].replace(/\/\/[^\n]*/g, "");
  return [...body.matchAll(/"([^"]+)"/g)].map(match => match[1]).sort();
}

test("자사 제안이 받는 칸과 저장소가 허용하는 칸이 정확히 같다", async () => {
  const { name, text } = await latestValidatorSource();
  const stored = sqlKeys(text);
  const proposed = await tsKeys("./profiles-store.ts", "PROFILE_FIELDS");
  assert.deepEqual(proposed, stored,
    `profiles-store.ts 의 PROFILE_FIELDS 와 ${name} 의 허용 칸이 다르다.`
    + " 한쪽에만 칸을 넣으면 적을 길이 막히거나 운영에서 제안 저장이 503 으로 떨어진다.");
  // 분야 축은 빠지기 쉬운 자리라 이름을 박아 둔다.
  for (const key of ["item_fields", "item_not_fields"]) assert.ok(proposed.includes(key), `${key} 가 빠졌다`);
});

test("자사와 고객사가 같은 칸을 받는다 — 판정 축이 한쪽에만 있으면 안 된다", async () => {
  const proposed = await tsKeys("./profiles-store.ts", "PROFILE_FIELDS");
  const customer = await tsKeys("./customer-profiles.ts", "PROFILE_KEYS");
  assert.deepEqual(proposed, customer,
    "자사(PROFILE_FIELDS)와 고객사(PROFILE_KEYS)가 받는 칸이 다르다."
    + " 같은 판정 규칙을 쓰므로 한쪽에만 있는 축은 그쪽만 걸러진다.");
});
