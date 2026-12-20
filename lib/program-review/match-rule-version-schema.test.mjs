import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { MATCHING_RULE_VERSION } from "./matching.ts";

const MIGRATIONS = path.join(import.meta.dirname, "..", "..", "supabase", "migrations");
const files = readdirSync(MIGRATIONS).filter(name => name.endsWith(".sql")).sort();
const text = (name) => readFileSync(path.join(MIGRATIONS, name), "utf8");

/** 어느 파일이 이 함수를 **마지막으로** 정의하는가. 그 정의가 지금 DB 에 살아 있다. */
function lastDefining(fn) {
  const found = files.filter(name => text(name).includes(`create or replace function public.${fn}(`));
  assert.ok(found.length, `${fn} 을 정의하는 마이그레이션이 없다`);
  return found.at(-1);
}

test("판정 규칙 판은 코드와 SQL 이 같아야 한다 — 어긋나면 아무것도 다시 판정되지 않는다", () => {
  // 코드만 올리고 마이그레이션을 잊으면, 작업목록 함수가 '옛 판 미만' 만 집어
  // 오고 저장 함수가 옛 판으로 다시 적는다. 결과: 다시 판정이 한 건도 돌지 않고,
  // 화면에는 모든 공고가 '다시 판정해야 함' 으로 영원히 남는다. 조용한 고장이다.
  const save = text(lastDefining("save_openchat_program_matches"));
  const written = [...save.matchAll(/matched_rule_version=(\d+)/g)].map(hit => Number(hit[1]));
  assert.deepEqual([...new Set(written)], [MATCHING_RULE_VERSION],
    `저장 함수가 적는 판이 코드의 ${MATCHING_RULE_VERSION} 과 다르다`);

  // ★★ 2026-12-08 2차 검수 5번. 판 숫자가 **세 곳**인데 여기서 두 곳만 보고
  //   있었다. `requirements-runner.ts` 의 것을 잊고 올리면 `matchedRecently()`
  //   가 옛 판 짝을 '끝났다' 로 보고 건너뛰어, **그날 아무것도 다시 판정되지
  //   않는다.** 소리 없이 그렇게 된다.
  const runner = readFileSync(path.join(import.meta.dirname, "requirements-runner.ts"), "utf8");
  const runnerVersion = runner.match(/MATCH_RULE_VERSION\s*=\s*(\d+)/);
  assert.ok(runnerVersion, "requirements-runner.ts 에 MATCH_RULE_VERSION 이 없다");
  assert.equal(Number(runnerVersion[1]), MATCHING_RULE_VERSION,
    `requirements-runner.ts 의 판이 코드의 ${MATCHING_RULE_VERSION} 과 다르다`);

  for (const fn of ["list_openchat_requirement_work", "openchat_review_queue_status"]) {
    const body = text(lastDefining(fn));
    const picked = [...body.matchAll(/r\.matched_rule_version<(\d+)/g)].map(hit => Number(hit[1]));
    assert.ok(picked.length, `${fn} 이 판을 보지 않는다`);
    assert.deepEqual([...new Set(picked)], [MATCHING_RULE_VERSION],
      `${fn} 이 집어 오는 판이 코드의 ${MATCHING_RULE_VERSION} 과 다르다`);
  }
});
