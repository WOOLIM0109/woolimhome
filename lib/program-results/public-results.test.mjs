import assert from "node:assert/strict";
import test from "node:test";
import { fundingHeadline, ledgerCaption, selectByCategory } from "./public-results.ts";

function payload() {
  return {
    companies: [
      {
        label: "W사",
        total: 4,
        moreCount: 1,
        industry: "데이터·AI",
        region: "대구",
        items: [
          { year: 2026, category: "지원사업", programName: "TIPS", result: "선정", amountText: "8억 원" },
          { year: 2025, category: "지원사업", programName: "초기창업패키지", result: "선정", amountText: "7,000만 원" },
          { year: 2025, category: "지원사업", programName: "수출바우처", result: "선정", amountText: "3,000만 원" },
          { year: 2024, category: "입점", programName: "더현대 팝업", result: "확정" },
        ],
      },
      {
        label: "D사",
        total: 1,
        moreCount: 0,
        items: [{ year: 2024, category: "입찰", programName: "시민의 날 용역", result: "낙찰", amountText: "1억 원" }],
      },
    ],
    others: [
      { year: 2024, category: "입찰", programName: "광양 행사 용역", result: "낙찰" },
      { year: 2023, category: "지원사업", programName: "소상공인 지원", result: "선정" },
    ],
    counts: { public: 6, companies: 2, anonymous: 2, withoutInitial: 0 },
    funding: { rows: 3, totalManwon: 210921, text: "21억 921만 원" },
    rowsPerCompany: 3,
    updatedAt: "2026-12-07T17:44:09.115Z",
  };
}

test("쪽마다 보여 줄 구분만 고른다", () => {
  const funding = selectByCategory(payload(), ["지원사업"]);
  assert.deepEqual(funding.companies.map((company) => company.label), ["W사"]);
  assert.equal(funding.companies[0].items.length, 3);
  assert.equal(funding.others.length, 1);
  assert.equal(funding.total, 4);
});

test("고르고 난 뒤에 「추가 N건」을 센다", () => {
  const bidding = selectByCategory(payload(), ["입찰", "입점"]);
  const w = bidding.companies.find((company) => company.label === "W사");
  // 입점 1건만 남으므로 접을 것이 없다. 창구가 보낸 moreCount 1을 그대로 쓰면 틀린다.
  assert.equal(w.total, 1);
  assert.equal(w.moreCount, 0);
});

test("해당 구분이 없는 회사는 빠진다", () => {
  const certs = selectByCategory(payload(), ["인증"]);
  assert.equal(certs.companies.length, 0);
  assert.equal(certs.total, 0);
});

test("표를 못 읽으면 빈 목록을 준다", () => {
  const none = selectByCategory(null, ["지원사업"]);
  assert.deepEqual(none, { companies: [], others: [], total: 0, years: null });
});

test("누적 지원금은 억 단위로 줄여 적는다", () => {
  assert.equal(fundingHeadline(210921), "21억+");
  assert.equal(fundingHeadline(9999), "9,000만+");
  assert.equal(fundingHeadline(0), "0원");
});

test("몇 해에 걸친 실적인지 적는다", () => {
  const funding = selectByCategory(payload(), ["지원사업"]);
  assert.deepEqual(funding.years, { from: 2023, to: 2026 });
  assert.equal(ledgerCaption(funding.years, 1, 4), "2023~2026년 · 1개 기업 · 4건");
  assert.equal(ledgerCaption({ from: 2026, to: 2026 }, 2, 3), "2026년 · 2개 기업 · 3건");
  assert.equal(ledgerCaption(null, 0, 0), "0건");
});
