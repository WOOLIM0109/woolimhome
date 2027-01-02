import assert from "node:assert/strict";
import test from "node:test";
import { matchProgram, rankDailyCandidates, matchVerdictLabel, isConfirmed, MATCHING_RULE_VERSION } from "./matching.ts";
import { normalizeRequirements } from "./requirements.ts";

const NOW = "2026-10-21T09:00:00+09:00";
const quote = (text) => `[source:public-attachment p.3] ${text}`;
function requirements(changes = {}) {
  const value = {
    regions: ["전국"], target_types: ["중소기업"], business_age: null, size: null,
    industries_included: null, industries_excluded: null, required_certifications: null, bonus_points: null,
    support_amount_text: null, self_pay_text: null, deadline_at: "2026-11-20T18:00:00+09:00",
    submission_documents: null, evaluation: null, contact: null, ...changes,
  };
  const evidence = {};
  const visit = (item, path) => {
    if (item === null || item === undefined) return;
    if (typeof item === "object") for (const [key, child] of Object.entries(item)) visit(child, path ? `${path}.${key}` : key);
    else evidence[path] = quote(String(item));
  };
  visit(value, "");
  return { ...value, evidence };
}
function profile(changes = {}) {
  return { targetKind: "customer", targetId: "customer-1", targetName: "검증 고객사", region: "부산광역시",
    foundedOn: "2020-10-21", businessType: "법인", industries: ["디자인업"], employees: 3, revenueKrw: 30_000_000,
    certifications: [], hasSupportHistory: false, missingFields: [], ...changes };
}
const match = (req, target = profile(), options = {}) => matchProgram(req, [target], { now: NOW, ...options })[0];
function conditional(row) {
  assert.equal(row.verdict, "candidate");
  assert.equal(matchVerdictLabel(row), "조건부 후보");
  assert.match(row.reasons.join(" "), /확인 필요/);
}
function age(min, max, asOf = "2026-10-21") {
  return { min_years: min, max_years: max, basis: "사업자등록일 기준", ...(asOf === null ? {} : { as_of: asOf }) };
}

test("confirmed nonrestrictive notice is a candidate while nationwide positives and blank self profiles are explicitly conditional without deductions", () => {
  const req = requirements({ support_amount_text: "지원금 최대 5천만원" });
  const known = profile();
  const missing = profile({ targetKind: "self", targetId: "self-woolim", targetName: "울림컴퍼니",
    region: null, foundedOn: null, industries: null, employees: null, revenueKrw: null, certifications: null,
    missingFields: ["region", "founded_on", "industries", "certifications"] });
  const result = matchProgram(req, [known, missing], { now: NOW });
  assert.equal(result[0].verdict, "candidate"); conditional(result[1]);
  assert.match(result[1].reasons.join(" "), /정보 부족/); assert.equal(result[0].score, result[1].score);
});

test("past deadlines reject every target; document evidence takes priority over an older stored deadline", () => {
  const past = requirements({ deadline_at: "2026-10-21T08:59:59+09:00" });
  assert.ok(matchProgram(past, [profile(), profile({ region: null })], { now: NOW }).every(row => row.verdict === "mismatch"));
  assert.equal(match(requirements(), profile(), { programDeadlineAt: "2026-01-01T00:00:00+09:00" }).verdict, "candidate");
  const noEvidence = requirements({ deadline_at: "2020-01-01T00:00:00+09:00" }); delete noEvidence.evidence.deadline_at;
  conditional(match(noEvidence));
  assert.equal(match(noEvidence, profile(), { programDeadlineAt: "2026-01-01T00:00:00+09:00" }).verdict, "mismatch");
  assert.equal(match(requirements({ deadline_at: NOW })).verdict, "candidate");
});

test("date-only deadline includes the whole KST calendar day and invalid time data cannot reject a target", () => {
  assert.equal(match(requirements({ deadline_at: "2026-10-21" }), profile(), { now: "2026-10-21T23:59:00+09:00" }).verdict, "candidate");
  assert.equal(match(requirements({ deadline_at: "2026-10-20" })).verdict, "mismatch");
  conditional(match(requirements({ deadline_at: "2026-02-30" })));
  conditional(match(requirements({ deadline_at: "2026-10-01T00:00:00" })));
  assert.equal(match(requirements(), profile(), { now: "invalid-date" }).verdict, "unknown");
});

test("only explicitly institution-only targets reject all companies; mixed and affiliated enterprise cases do not", () => {
  assert.equal(match(requirements({ target_types: ["대학교", "정부출연연구기관", "지자체"] })).verdict, "mismatch");
  assert.equal(match(requirements({ target_types: ["대학", "중소기업"] })).verdict, "candidate");
  assert.equal(match(requirements({ target_types: ["대학발 창업기업"] })).verdict, "candidate");
  const mixedEvidence = requirements({ target_types: ["연구기관"] });
  mixedEvidence.evidence["target_types.0"] = quote("연구기관과 공동 참여하는 중소기업");
  conditional(match(mixedEvidence));
  const unproven = requirements({ target_types: ["대학"] }); delete unproven.evidence["target_types.0"];
  conditional(match(unproven));
});

test("regional exclusion requires every target to have a clear broad-region mismatch", () => {
  const req = requirements({ regions: ["경기도"] });
  const known = [profile(), profile({ targetId: "customer-2", region: "서울특별시 강남구" })];
  assert.ok(matchProgram(req, known, { now: NOW }).every(row => row.verdict === "mismatch"));
  const withUnknown = matchProgram(req, [...known, profile({ targetKind: "self", targetId: "self", region: null })], { now: NOW });
  assert.ok(withUnknown.every(row => row.verdict === "unknown"));
  const withMatch = matchProgram(req, [profile(), profile({ targetId: "customer-2", region: "경기도" })], { now: NOW });
  assert.equal(withMatch[0].verdict, "unknown"); assert.equal(withMatch[1].verdict, "candidate");
  assert.equal(match(requirements({ regions: ["부산", "경기"] }), profile({ region: "서울" })).verdict, "unknown");
  assert.equal(match(requirements({ regions: ["전국"] }), profile({ region: "서울" })).verdict, "candidate");
});

test("district restrictions, relocation exceptions, ambiguous place names and missing evidence cannot cause regional rejection", () => {
  for (const regions of [["경기도 성남시"], ["수도권"], ["광주(경기)"]]) {
    assert.equal(match(requirements({ regions })).verdict, "unknown");
  }
  const moving = requirements({ regions: ["서울"] }); moving.evidence["regions.0"] = quote("서울 소재 또는 이전 예정 기업");
  assert.equal(match(moving).verdict, "unknown");
  const unproven = requirements({ regions: ["서울"] }); unproven.evidence["regions.0"] = "출처 없는 서울";
  assert.equal(match(unproven).verdict, "unknown");
  assert.equal(match(requirements({ regions: ["경기"] }), profile({ region: "부산진구" })).verdict, "unknown");
  assert.equal(match(requirements({ regions: ["경기"] }), profile({ region: "광주시" })).verdict, "unknown");
  assert.equal(match(requirements({ regions: ["경기"] }), profile({ region: "광주" })).verdict, "unknown");
  for (const text of ["서울 소재 기업이 아니어도 신청할 수 있다.", "서울 소재와 무관하게 신청할 수 있다.", "서울 소재는 필수 요건이 아니며 신청 가능"]) {
    const unrestricted = requirements({ regions: ["서울"] });
    unrestricted.evidence["regions.0"] = quote(text);
    assert.notEqual(match(unrestricted).verdict, "mismatch");
  }
});

test("business age uses the evidenced notice date and exact anniversaries, never today's date as a substitute", () => {
  const req = requirements({ business_age: age(null, 7, "2025-10-21") });
  assert.equal(match(req, profile({ foundedOn: "2018-10-21" })).verdict, "candidate");
  assert.equal(match(req, profile({ foundedOn: "2018-10-20" })).verdict, "mismatch");
  assert.equal(match(req, profile({ foundedOn: "2018-10-22" })).verdict, "candidate");
  const minimum = requirements({ business_age: age(3, null) });
  assert.equal(match(minimum, profile({ foundedOn: "2023-10-21" })).verdict, "candidate");
  assert.equal(match(minimum, profile({ foundedOn: "2023-10-22" })).verdict, "mismatch");
  const unspecifiedDate = requirements({ business_age: age(null, 7, null) });
  const uncertain = match(unspecifiedDate, profile({ foundedOn: "2000-01-01" }));
  conditional(uncertain); assert.match(uncertain.reasons.join(" "), /원문 기준일/);
  assert.equal(uncertain.score, match(requirements(), profile({ foundedOn: "2000-01-01" })).score);
});

test("age exceptions remain manual conditions even when a separate nationwide criterion is positive", () => {
  for (const business_age of [age(8, 7), age(null, 0.5), { ...age(null, 7), basis: null }]) {
    conditional(match(requirements({ business_age }), profile({ foundedOn: "2000-01-01" })));
  }
  const exception = requirements({ business_age: age(null, 7) });
  exception.evidence["business_age.max_years"] = quote("창업 7년 이내, 다만 신산업은 10년 이내");
  conditional(match(exception, profile({ foundedOn: "2017-01-01" })));
  conditional(match(requirements({ business_age: age(null, 7) }), profile({ foundedOn: "2028-01-01" })));
});

test("strict boundaries and exceptions never become an unconditional age pass at an exact seven-year anniversary", () => {
  for (const [text, basis, evidence] of [
    ["[p.1]\n2026.10.21. 기준 창업 7년 미만 기업", "2026.10.21. 기준", "[source:public p.1] 2026.10.21. 기준 창업 7년 미만 기업"],
    ["[p.1]\n2026.10.21. 기준 창업 7년 이하 기업\n[p.2]\n딥테크 분야 스타트업의 경우 업력 10년 이하", "2026.10.21. 기준", "[source:public p.1] 2026.10.21. 기준 창업 7년 이하 기업"],
  ]) {
    const normalized = normalizeRequirements({ business_age: { min_years: null, max_years: 7, basis, as_of: "2026-10-21" }, evidence: {
      "business_age.max_years": evidence, "business_age.basis": evidence, "business_age.as_of": evidence,
    } }, [{ id: "public", text }]);
    const req = requirements();
    req.business_age = normalized.business_age;
    Object.assign(req.evidence, normalized.evidence);
    for (const foundedOn of ["2019-10-21", "2017-10-21"]) {
      const result = match(req, profile({ foundedOn }));
      conditional(result);
      assert.match(result.reasons.join(" "), /업력.*(?:경계|예외).*정독/);
    }
  }
  const inclusive = requirements({ business_age: age(null, 7) });
  assert.equal(match(inclusive, profile({ foundedOn: "2019-10-21" })).verdict, "candidate");
});

test("age anniversary comparisons handle leap days without silently changing the notice reference date", () => {
  const maximum = requirements({ business_age: age(null, 5, "2024-02-29") });
  assert.equal(match(maximum, profile({ foundedOn: "2019-02-28" })).verdict, "mismatch");
  assert.equal(match(maximum, profile({ foundedOn: "2019-03-01" })).verdict, "candidate");
  const minimum = requirements({ business_age: age(5, null, "2025-02-28") });
  assert.equal(match(minimum, profile({ foundedOn: "2020-02-29" })).verdict, "candidate");
});

test("excluded industries require an evidenced and unambiguous match; partial categories stay unknown", () => {
  const req = requirements({ industries_excluded: ["유흥", "도박"] });
  assert.equal(match(req, profile({ industries: ["일반유흥주점업"] })).verdict, "mismatch");
  assert.equal(match(req, profile({ industries: ["디자인업"] })).verdict, "candidate");
  conditional(match(req, profile({ industries: null })));
  const broad = requirements({ industries_excluded: ["제조업"] });
  conditional(match(broad, profile({ industries: ["가구제조업"] })));
  delete req.evidence["industries_excluded.0"];
  conditional(match(req, profile({ industries: ["일반유흥주점업"] })));
});

test("인증은 맞으면 근거가 되고, 없거나 모르면 '확인 필요' 로만 간다 — 인증으로는 떨어뜨리지 않는다", () => {
  // ★ 규칙 ①② (2026-12-08). 인증 미보유는 **어떤 경우에도 제외 사유가 아니다**
  //   (기획서 v2 §5 등급 C). 2026-12-07 에 '필수 인증 미보유' 로 제외된 231짝을
  //   전수 확인했더니 34개 인증 중 27개가 중소기업확인서·소상공인확인서였고,
  //   근거 문장은 자격 요건이 아니라 **제출서류 표**였다. 게다가 고객사 프로필의
  //   인증 칸은 빈 목록 `[]` — 받아 두지 않았다는 뜻인데 '없음' 으로 읽혔다.
  const req = requirements({ required_certifications: ["여성기업"] });
  assert.equal(match(req, profile({ certifications: ["여성기업확인서"] })).verdict, "candidate");
  // 빈 목록은 '보유 없음' 이 아니라 '아직 안 받아 둠' 이다.
  conditional(match(req, profile({ certifications: [] })));
  conditional(match(req, profile({ certifications: null, hasSupportHistory: true })));
  conditional(match(req, profile({ certifications: [], missingFields: ["certifications"] })));
  // 받아 둔 목록이 완전하다고 적어 두어도 제외하지 않는다 — '확인 필요' 까지만.
  const complete = match(req, profile({ certifications: [], certificationsComplete: true }));
  conditional(complete);
  assert.match(complete.reasons.join(" "), /필수 인증 보유 여부는 정독 확인 필요.*여성기업/);
  assert.ok(!complete.reasons.some(reason => /필수 인증 미보유/.test(reason)));
  delete req.evidence["required_certifications.0"];
  conditional(match(req, profile({ certifications: [] })));
});

test("인증을 묻지 않는 공고는 인증 빈칸 때문에 '조건부 후보' 가 되지 않는다", () => {
  // ★ 2026-12-08 검수에서 잡힌 것. 프로필 만드는 쪽이 인증 목록이 완전하지
  //   않으면 `missingFields` 에 늘 'certifications' 를 담아 보내므로, 더하는
  //   쪽만 막아서는 소용이 없었다 — **빼야** 한다. 막지 않으면 모든 카드가
  //   '조건부 후보' 가 되어 정말 확인할 것이 있는 카드가 묻힌다.
  const 빈칸 = profile({ certifications: [], certificationsComplete: false,
    missingFields: ["certifications"] });
  const row = match(requirements(), 빈칸);
  assert.equal(matchVerdictLabel(row), "후보");
  assert.ok(!row.reasons.some(reason => /정보 부족/.test(reason)), row.reasons.join(" "));
  // 공고가 인증을 물으면 그때는 '확인 필요' 가 붙는다 — 자격으로든 가점으로든.
  for (const asked of [{ required_certifications: ["여성기업"] },
    { bonus_points: [{ item: "벤처기업", points: 2 }] }]) {
    const asking = match(requirements(asked), 빈칸);
    conditional(asking);
    assert.match(asking.reasons.join(" "), /프로필 확인 필요\(정보 부족\): certifications/);
  }
  // 인증이 아닌 다른 빈칸은 공고가 묻지 않아도 그대로 알린다.
  conditional(match(requirements(), profile({ region: null, missingFields: ["region"] })));
});

test("alternative, optional and exempt certificates are not interpreted as mandatory AND conditions", () => {
  for (const text of ["여성기업 또는 벤처기업 중 하나", "여성기업 확인서 보유 시 우대", "해당 시 제출, 창업기업 면제"]) {
    const req = requirements({ required_certifications: ["여성기업", "벤처기업"] });
    req.evidence["required_certifications.0"] = quote(text);
    conditional(match(req, profile({ certifications: ["벤처기업"] })));
  }
});

test("점수는 폐지됐다 — 지원금 액수도, 확인된 칸 수도, 마감도 점수를 만들지 않는다", () => {
  // ★ 규칙 ⑥ (2026-12-08). 점수가 적합도처럼 보였지만 실제로는 '확인된 칸이
  //   몇 개인가' 였다. 2026-12-07 에 커피 가공 회사(카페알트로)의 1순위가
  //   「2027년 마이데이터 중계 인프라 운영 지원사업」이었다 — 맞은 것은
  //   '소상공인이다' 하나인데 40점으로 가장 높았다.
  for (const text of ["지원금 500만원", "기업당 지원금 1,000만원", "지원금 최대 5천만원",
    "사업화자금 최대 1억원", "지원금 1억5천만원", "대출 지원금 최대 1억원", "총 사업비 1억원",
    "최대 1억원", "지원금 A형 1억원, B형 5천만원"]) {
    const req = requirements({ support_amount_text: text, deadline_at: "2026-10-22T09:00:00+09:00" });
    assert.equal(match(req).score, 0, text);
  }
  // 요건이 셋 맞아도 0 이다. 대신 확인된 근거가 줄로 남는다.
  const several = match(requirements({ target_types: ["소상공인"], business_age: age(3, null) }),
    profile({ businessType: "소상공인", foundedOn: "2020-10-21" }));
  assert.equal(several.verdict, "candidate");
  assert.equal(matchVerdictLabel(several), "후보");
  assert.equal(several.score, 0);
  assert.equal(several.reasons.filter(isConfirmed).length, 3);
  // 지어낸 합계 문구는 더 이상 쓰지 않는다.
  assert.ok(!several.reasons.some(reason => /확인된 요건 일치 \d+건/.test(reason)));
  assert.ok(!several.reasons.some(reason => /명시된 지원금 규모/.test(reason)));
});

test("공고가 원문에 적어 둔 가점은 그대로 찾아 적는다 — 점수에는 더하지 않는다", () => {
  const req = requirements({ deadline_at: "2026-10-28T09:00:00+09:00", bonus_points: [{ item: "여성기업", points: 2 }] });
  const row = match(req, profile({ certifications: ["여성기업확인서"], hasSupportHistory: true }));
  assert.equal(row.score, 0);
  assert.match(row.reasons.join(" "), /현재 인증과 일치하는 가점: 여성기업 \+2/);
  // 같은 인증이 두 줄 적혀 있어도 한 번만 적는다.
  const duplicates = requirements({ bonus_points: [{ item: "여성기업", points: 2 }, { item: "여성기업", points: 2 }] });
  const twice = match(duplicates, profile({ certifications: ["여성기업"] }));
  assert.equal(twice.reasons.filter(reason => /현재 인증과 일치하는 가점/.test(reason)).length, 1);
  // 보유하지 않은 인증의 가점은 적지 않는다.
  assert.ok(!match(req, profile({ certifications: [] })).reasons.some(reason => /현재 인증과 일치하는 가점/.test(reason)));
});

test("size and included industries outside automatic exclusion rules stay reviewable instead of becoming new rejection rules", () => {
  const req = requirements({ size: { max_employees: 2, max_revenue_krw: 10_000_000, text: "상한" }, industries_included: ["제조업"] });
  const row = match(req);
  conditional(row); assert.match(row.reasons.join(" "), /정독 확인/);
});

test("matching is pure and mixed target results retain explicit per-target reasons", () => {
  const req = requirements({ required_certifications: ["여성기업"] });
  const profiles = [profile({ certifications: [] }), profile({ targetId: "unknown", certifications: null }),
    profile({ targetId: "matches", certifications: ["여성기업"] })];
  const before = JSON.stringify({ req, profiles });
  const output = matchProgram(req, profiles, { now: new Date(NOW) });
  // 인증으로는 떨어뜨리지 않는다 (규칙 ①) — 빈 목록도 '모름' 이라 조건부 후보다.
  assert.deepEqual(output.map(row => row.verdict), ["candidate", "candidate", "candidate"]);
  conditional(output[0]); conditional(output[1]);
  assert.ok(output.every(row => row.reasons.length && row.targetName && Number.isFinite(row.score)));
  assert.equal(JSON.stringify({ req, profiles }), before);
});

test("daily reading slots put confirmed candidates first, stay unique, include unknowns, cap at eight and have deterministic ties", () => {
  const rows = Array.from({ length: 12 }, (_, index) => ({ ...match(requirements()), programId: `p${String(index).padStart(2, "0")}`,
    score: 0, verdict: index === 11 ? "mismatch" : index % 2 ? "unknown" : "candidate" }));
  rows.push({ ...rows[0], targetId: "second-target" });
  // 확정 후보가 있는 짝수 공고가 먼저, 남은 칸을 확인 필요 공고가 채운다.
  const expected = ["p00", "p02", "p04", "p06", "p08", "p10", "p01", "p03"];
  assert.deepEqual(rankDailyCandidates(rows), expected);
  assert.deepEqual(rankDailyCandidates([...rows].reverse()), expected);
  assert.deepEqual(rankDailyCandidates(rows, 100), expected);
  assert.deepEqual(rankDailyCandidates(rows, 2), expected.slice(0, 2));
  assert.deepEqual(rankDailyCandidates(rows, 0), []);
  assert.deepEqual(rankDailyCandidates([{ ...rows[1], programId: "only-unknown", score: NaN }]), ["only-unknown"]);
});

test("확정 후보가 같으면 **원문에서 확인된 근거가 많은 공고**가 정독 칸을 먼저 받는다", () => {
  // ★ 규칙 ⑥ — 점수로 가리던 자리다. 점수는 이제 늘 0 이라 가름이 되지 않는다.
  const one = match(requirements());
  const three = match(requirements({ target_types: ["소상공인"], business_age: age(3, null) }),
    profile({ businessType: "소상공인", foundedOn: "2020-10-21" }));
  assert.equal(one.reasons.filter(isConfirmed).length, 1);
  assert.equal(three.reasons.filter(isConfirmed).length, 3);
  assert.equal(one.score, three.score);
  const rows = [{ ...one, programId: "근거-하나" }, { ...three, programId: "근거-셋" }];
  assert.deepEqual(rankDailyCandidates(rows, 1), ["근거-셋"]);
  assert.deepEqual(rankDailyCandidates([...rows].reverse(), 1), ["근거-셋"]);
});

test("a confirmed candidate takes the reading slot from a conditional notice that confirms nothing", () => {
  const confirmed = match(requirements());
  assert.equal(matchVerdictLabel(confirmed), "후보");
  const unconfirmed = match(requirements({ support_amount_text: "사업화자금 최대 1억원",
    size: { max_employees: 2, max_revenue_krw: null, text: "상한" } }));
  assert.equal(matchVerdictLabel(unconfirmed), "조건부 후보");
  const rows = [{ ...confirmed, programId: "요건-확정" },
    ...Array.from({ length: 12 }, (_, index) => ({ ...unconfirmed, programId: "조건부", targetId: `t${index}` }))];
  assert.deepEqual(rankDailyCandidates(rows, 1), ["요건-확정"]);
  assert.deepEqual(rankDailyCandidates([...rows].reverse(), 1), ["요건-확정"]);
});

test("known nationwide eligibility is conditional with missing facts, while score and deadline alone never make a positive", () => {
  const unknownProfile = profile({ region: null, foundedOn: null, industries: null, certifications: null,
    missingFields: ["region", "foundedOn", "industries", "certifications"] });
  conditional(match(requirements(), unknownProfile));
  const onlyAmount = requirements({ regions: null, target_types: null, support_amount_text: "지원금 1억원" });
  const row = match(onlyAmount, unknownProfile);
  assert.equal(row.verdict, "unknown");
  assert.equal(matchVerdictLabel(row), "확인 필요");
  // 지원금 액수는 긍정 근거가 아니다. 점수도 만들지 않는다 (규칙 ⑥).
  assert.equal(row.score, 0);
  assert.equal(row.reasons.filter(isConfirmed).length, 0);
  assert.deepEqual(rankDailyCandidates([{ ...row, programId: "needs-review" }]), ["needs-review"]);
});

test("a verified held certificate earns a bonus with an incomplete inventory, but unconfirmed absence cannot reject", () => {
  const req = requirements({ required_certifications: ["여성기업"], bonus_points: [{ item: "연구개발전담부서", points: 2 }] });
  const partial = profile({ certifications: ["연구개발전담부서"], certificationsComplete: false, missingFields: ["certifications"] });
  const result = match(req, partial);
  conditional(result);
  assert.equal(result.score, 0);
  assert.match(result.reasons.join(" "), /현재 인증과 일치.*연구개발전담부서/);
  assert.match(result.reasons.join(" "), /필수 인증.*확인 필요/);
  // 받아 둔 목록이 완전하다고 적혀 있어도 인증으로는 제외하지 않는다 (규칙 ①).
  conditional(match(req, profile({ certifications: [], certificationsComplete: true })));
  const noInventedWomenCertificate = match(requirements({ bonus_points: [{ item: "여성기업", points: 3 }] }), partial);
  assert.ok(!noInventedWomenCertificate.reasons.some(reason => /현재 인증과 일치하는 가점/.test(reason)));
});

test("one confirmed regional mismatch among 469 profiles cannot become conditional because the other regions are unknown", () => {
  const req = requirements({ regions: ["서울"], size: { max_employees: 10, max_revenue_krw: null, text: null } });
  req.evidence["regions.0"] = quote("서울 소재 기업만 신청할 수 있다.");
  const profiles = [profile({ targetId: "known-busan" }), ...Array.from({ length: 468 }, (_, index) => profile({
    targetId: `unknown-${index}`, region: null, employees: null, missingFields: ["region", "employees"],
  }))];
  const result = matchProgram(req, profiles, { now: NOW });
  assert.equal(result[0].verdict, "mismatch");
  assert.equal(matchVerdictLabel(result[0]), "제외");
  assert.match(result[0].reasons.join(" "), /소재지 제한.*불일치/);
  assert.ok(result.slice(1).every(row => row.verdict === "unknown"));
  assert.ok(rankDailyCandidates(result.map(row => ({ ...row, programId: row.targetId }))).every(id => id !== "known-busan"));
  req.evidence["regions.0"] = quote("지역: 서울");
  const metadataOnly = matchProgram(req, profiles, { now: NOW })[0];
  conditional(metadataOnly);
  assert.match(metadataOnly.reasons.join(" "), /지역 요건 추가 확인/);
});

test("confirmed age, industry and certificate exclusions always outrank positive region and missing information", () => {
  for (const [req, target] of [
    [requirements({ business_age: age(null, 7) }), profile({ foundedOn: "2010-01-01", certifications: null, missingFields: ["certifications"] })],
    [requirements({ industries_excluded: ["유흥"] }), profile({ industries: ["일반유흥주점업"], foundedOn: null, missingFields: ["foundedOn"] })],
  ]) {
    const row = match(req, target);
    assert.equal(row.verdict, "mismatch");
    assert.equal(matchVerdictLabel(row), "제외");
    assert.deepEqual(rankDailyCandidates([{ ...row, programId: "excluded" }]), []);
  }
});

// ── 사업자 유형의 포함 관계 ────────────────────────────────────────────
// 소상공인 ⊂ 소기업 ⊂ 중소기업. 소상공인은 중소기업확인서도 받을 수 있다.
// 글자가 똑같을 때만 맞다고 보면 받을 수 있는 공고에서 가점을 못 받는다.

const 유형일치 = (row) => row.reasons.join(" ").includes("사업자 유형 일치");

test("소상공인은 중소기업 공고에서도 사업자 유형이 맞는다", () => {
  assert.ok(유형일치(match(requirements({ target_types: ["중소기업"] }),
    profile({ businessType: "소상공인" }))));
  assert.ok(유형일치(match(requirements({ target_types: ["소기업"] }),
    profile({ businessType: "소상공인" }))));
  assert.ok(유형일치(match(requirements({ target_types: ["소상공인"] }),
    profile({ businessType: "소상공인" }))));
});

test("중기업은 소기업·소상공인이 아니다", () => {
  // '중소기업' 글자 안에 '소기업' 이 들어 있어서 단순 비교로는 둔갑한다.
  assert.ok(유형일치(match(requirements({ target_types: ["중소기업"] }),
    profile({ businessType: "중소기업" }))));
  assert.ok(!유형일치(match(requirements({ target_types: ["소기업"] }),
    profile({ businessType: "중소기업" }))), "중소기업이 소기업으로 둔갑하면 안 된다");
  assert.ok(!유형일치(match(requirements({ target_types: ["소상공인"] }),
    profile({ businessType: "중소기업" }))));
  assert.ok(유형일치(match(requirements({ target_types: ["중소기업"] }),
    profile({ businessType: "중기업" }))));
  assert.ok(!유형일치(match(requirements({ target_types: ["소기업"] }),
    profile({ businessType: "중기업" }))));
});

test("확인서 제목을 그대로 적어도 알아듣는다", () => {
  // 대표님이 확인서에 적힌 대로 옮겨 적는 경우가 많다.
  for (const 적은값 of ["중소기업(소상공인)", "소기업(소상공인)", "중소기업 확인서(중기업)"]) {
    assert.ok(유형일치(match(requirements({ target_types: ["중소기업"] }),
      profile({ businessType: 적은값 }))), `${적은값} → 중소기업`);
  }
  assert.ok(유형일치(match(requirements({ target_types: ["소상공인"] }),
    profile({ businessType: "중소기업(소상공인)" }))));
  assert.ok(!유형일치(match(requirements({ target_types: ["소상공인"] }),
    profile({ businessType: "중소기업 확인서(중기업)" }))));
});

test("유형이 안 맞아도 부적합이 되지는 않는다", () => {
  // 이 칸은 가점일 뿐이다. 틀려도 떨어뜨리지 않는다.
  const row = match(requirements({ target_types: ["사회적기업"] }),
    profile({ businessType: "소상공인" }));
  assert.notEqual(row.verdict, "mismatch");
  assert.ok(!유형일치(row));
});

// ── 분야 축 (결정 0, 규칙 판 4) ───────────────────────────────────────────────
// 자격(누가 낼 수 있나)과 분야(무엇에 관한 사업인가)는 다른 질문이다.
// 실측 2026-11-03: 자격만 보던 규칙이 LGD 공고에 고객사 13곳을 전원 후보로 올렸다.

const LGD = {
  support_fields: ["디스플레이 소재·부품·장비", "마이크로 LED", "AI 기반 공정 자동화"],
  support_field_required: true,
};

test("분야가 확실히 다르면 제외한다 — 공고가 분야를 자격으로 걸었을 때만", () => {
  const row = match(requirements(LGD), profile({
    targetName: "셀라벤토", itemFields: ["GEO", "검색최적화"], itemNotFields: ["디스플레이", "반도체"],
  }));
  assert.equal(row.verdict, "mismatch");
  assert.match(row.reasons.join(" "), /공고 분야와 불일치: 디스플레이 소재·부품·장비/);
});

test("분야가 신청 트랙 구분일 뿐이면 제외하지 않는다", () => {
  const row = match(requirements({ ...LGD, support_field_required: false }), profile({
    itemFields: ["GEO"], itemNotFields: ["디스플레이"],
  }));
  assert.notEqual(row.verdict, "mismatch");
  assert.match(row.reasons.join(" "), /분야 차이 확인 필요/);
});

test("분야가 맞으면 일치 근거가 된다", () => {
  const row = match(requirements(LGD), profile({
    targetName: "파미티", itemFields: ["지능형 CCTV", "AI 기반 공정 자동화"], itemNotFields: [],
  }));
  assert.equal(row.verdict, "candidate");
  assert.match(row.reasons.join(" "), /확인된 분야 일치: AI 기반 공정 자동화/);
});

test("우리 아이템 분야가 비어 있으면 제외하지 않고 확인 필요로 둔다", () => {
  // 1차 수정 때 빈칸을 부적합으로 써서 고객마다 같은 추천이 나왔다. 반복하지 않는다.
  const row = match(requirements(LGD), profile({ itemFields: null, itemNotFields: null }));
  assert.notEqual(row.verdict, "mismatch");
  assert.match(row.reasons.join(" "), /분야 비교 정보 부족/);
});

test("공고가 분야를 안 좁혔으면 분야를 보지 않는다", () => {
  const row = match(requirements(), profile({ itemFields: ["GEO"], itemNotFields: ["디스플레이"] }));
  assert.ok(!row.reasons.some((reason) => reason.includes("분야")));
});

test("분야에 근거가 없으면 분야로 거르지 않는다", () => {
  const value = requirements(LGD);
  delete value.evidence["support_fields.0"];
  delete value.evidence["support_fields.1"];
  delete value.evidence["support_fields.2"];
  const row = match(value, profile({ itemFields: [], itemNotFields: ["디스플레이"] }));
  assert.notEqual(row.verdict, "mismatch");
});

test("분야가 자격이라는 근거가 없으면 제외하지 않는다", () => {
  const value = requirements(LGD);
  delete value.evidence.support_field_required;
  const row = match(value, profile({ itemFields: [], itemNotFields: ["디스플레이"] }));
  assert.notEqual(row.verdict, "mismatch");
  assert.match(row.reasons.join(" "), /분야 차이 확인 필요/);
});

test("짧은 말은 포함으로 보지 않는다 — AI 하나로 분야가 맞다고 하지 않는다", () => {
  // 'AI' 를 포함으로 보면 마케팅 회사가 'AI 기반 공정 자동화' 의 일치 근거를 얻는다.
  // 그것이 지금 고치려는 증상이다.
  const row = match(requirements(LGD), profile({ itemFields: ["AI"], itemNotFields: [] }));
  assert.ok(!row.reasons.some((reason) => reason.startsWith("확인된 분야 일치")));
  assert.match(row.reasons.join(" "), /분야 일치 여부는 정독 확인 필요/);
});

test("공장 설비를 전제하는 사업도 같은 축으로 거른다", () => {
  // 경동: 공장이 위탁이라 스마트공장·뿌리기업·직접생산확인이 지금은 자격 미달이다.
  const row = match(requirements({
    support_fields: ["스마트공장 구축", "자사 생산설비 보유 전제"], support_field_required: true,
  }), profile({ targetName: "경동코퍼레이션", itemFields: ["안전용품"], itemNotFields: ["자사 생산설비 보유 전제"] }));
  assert.equal(row.verdict, "mismatch");
  assert.match(row.reasons.join(" "), /자사 생산설비 보유 전제/);
});

// ── 규칙 ③ 전국 단위 기관 ────────────────────────────────────────────
// 2026-12-07: '공고 지역 요건의 확정 근거 정보 부족' 으로 '확인 필요' 가 된 짝
// 2,298건 중 2,042건(89%)이 중앙부처·전문기관·소상공인 게시판 공고였다.
// 중기부·기업마당·K-Startup 공고에 지역 제한이 없는 것은 정상인데, 우리는
// **없는 조건을 못 찾았다고 사람을 불렀다.**

test("전국 단위 기관 공고에 지역 문장이 없으면 '전국' 으로 본다", () => {
  const noRegion = requirements({ regions: null });
  // 분류가 없으면 예전 그대로 — '확인 필요' 로 남는다.
  const before = match(noRegion);
  assert.equal(before.verdict, "unknown");
  assert.equal(matchVerdictLabel(before), "확인 필요");
  assert.deepEqual(before.reasons, ["공고 지역 요건의 확정 근거 정보 부족"]);
  for (const category of ["중앙부처", "전문기관", "소상공인", " 중앙부처 "]) {
    const row = match(noRegion, profile(), { sourceCategory: category });
    assert.equal(row.verdict, "candidate", category);
    assert.equal(matchVerdictLabel(row), "후보", category);
    // ★ 전달 쪽이 글자로 가린다. 기존 '전국 대상' 문장과 **같아야** 한다 —
    //   다르면 '고객사 지역이 직접 맞았다' 로 읽혀 자동으로 미리 골라진다.
    assert.ok(row.reasons.includes("확인된 지역 일치: 전국 대상"), row.reasons.join(" "));
    assert.ok(!row.reasons.some(reason => /지역 요건의 확정 근거 정보 부족/.test(reason)), category);
  }
  // ★ 제목이 지역을 말하고 있으면 적용하지 않는다 — 'regions 가 비었다' 는
  //   '지역 제한이 없다' 가 아니라 '확정하지 못했다' 이기 때문이다.
  for (const title of ["2026년 충북 IP 디딤돌 프로그램 창업자 후속지원사업 모집 공고"]) {
    const row = match(noRegion, profile(), { sourceCategory: "중앙부처", programTitle: title });
    assert.equal(row.verdict, "unknown", title);
    assert.match(row.reasons.join(" "), /공고 지역 요건의 확정 근거 정보 부족/);
  }
  // 2026-12-28: 제목 앞의 [지역]은 따로 쓴다 — 부산 회사에 경기 공고는 제외 (아래 '제목의 [지역]' 시험).
  const titled = match(noRegion, profile(), { sourceCategory: "중앙부처",
    programTitle: "[경기] 성남시 2026년 Age-Tech 종합지원센터 참여기업 모집 공고" });
  assert.equal(titled.verdict, "mismatch");
  assert.ok(!titled.reasons.includes("확인된 지역 일치: 전국 대상"));
  // ★★ 2차 검수 2번. 공고 줄 자신의 지역 칸에 지역 이름이 있으면 쓰지 않는다.
  //   「하동군 단체 관광객 유치 인센티브」(bizinfo 중앙부처, region_hint 경상남도)
  //   가 '전국' 근거를 받아 부산 고객사 목록에 뜨던 자리다.
  for (const regions of [["경상남도"], ["경기도"], ["전국", "울산광역시"]]) {
    const row = match(noRegion, profile(), { sourceCategory: "중앙부처",
      programTitle: "2026년 하반기 단체 관광객 유치 인센티브 지원 연장 공고", programRegions: regions });
    assert.equal(row.verdict, "unknown", String(regions));
    assert.match(row.reasons.join(" "), /공고 지역 요건의 확정 근거 정보 부족/);
  }
  // 부처 이름이나 '전국' 만 있으면 ③ 을 그대로 쓴다.
  for (const regions of [["중소벤처기업부"], ["전국"], [], null]) {
    const row = match(noRegion, profile(), { sourceCategory: "중앙부처",
      programTitle: "2026년 창업성장기술개발사업 공고", programRegions: regions });
    assert.ok(row.reasons.includes("확인된 지역 일치: 전국 대상"), String(regions));
  }
  // 지역 게시판은 그대로 '확인 필요' 다 — 부울경 공고에 지역 문장이 없으면 모르는 것이다.
  for (const category of ["부울경", "기타지역", "", null, undefined]) {
    assert.equal(match(noRegion, profile(), { sourceCategory: category }).verdict, "unknown", String(category));
  }
});

test("전국 단위 기관이라도 공고에 지역 문장이 있으면 그 문장이 먼저다", () => {
  // 'IP지역지식재산센터'(전문기관)의 대구 공고처럼 원문에 지역이 적힌 것은
  // 여기 해당하지 않는다. 그리고 이 규칙으로는 **아무도 떨어지지 않는다.**
  const seoul = requirements({ regions: ["서울"] });
  seoul.evidence["regions.0"] = quote("서울에 소재한 기업만 신청할 수 있다.");
  const row = match(seoul, profile(), { sourceCategory: "전문기관" });
  assert.equal(row.verdict, "mismatch");
  assert.ok(!row.reasons.some(reason => /전국 단위 기관/.test(reason)));
  // 부산 공고는 부산 회사에 그대로 맞는다.
  const busan = requirements({ regions: ["부산"] });
  assert.equal(match(busan, profile(), { sourceCategory: "중앙부처" }).verdict, "candidate");
});

test("규칙 판이 7 이다", () => {
  // 4 → 5: 같은 대표의 여러 명의를 한 명의로 접는다 (2026-11-06, 결정 4).
  // 5 → 6: 1단계 규칙 ①②③⑥ (2026-12-08). 인증으로 떨어뜨리지 않고, 빈 목록을
  //        '모름' 으로 보고, 전국 단위 기관 공고는 '전국' 으로 보고, 점수를 접었다.
  //        판이 올라가면 예전 판으로 한 판정은 '다시 판정해야 함' 으로 표시된다.
  assert.equal(MATCHING_RULE_VERSION, 7);
});
