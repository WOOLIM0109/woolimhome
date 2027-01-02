import assert from "node:assert/strict";
import test from "node:test";
import { changedFields, companyColumnText, formToProfile, profileToForm } from "./profile-form.ts";
import { parseProfile } from "./customer-profiles.ts";

const 저장값 = { region: "부산 북구", founded_on: "2021-03-02", business_type: null, industries: ["소프트웨어(AI, 빅데이터)"], employees: 2,
  revenue_krw: 0, revenue_band: "1억 미만", certifications: [], certifications_complete: true, has_support_history: false, notes: "메모",
  item_fields: ["앱"], item_not_fields: null, rep_youth: "some", make_types: ["OEM"], export_usd: 0, unwanted_support: ["융자"],
  prior_benefits: [{ name: "가상사업", detail: null, status: "ongoing", ends_on: "2028-03-31" }], product_summary: "설명" };

test("열었다가 그대로 저장하면 한 칸도 바뀌지 않는다", () => {
  const out = formToProfile(profileToForm(저장값), 저장값);
  assert.ok("profile" in out);
  assert.deepEqual(parseProfile(out.profile), 저장값);
  assert.deepEqual(changedFields(저장값, out.profile), {});
  // 아무것도 적지 않은 회사도 마찬가지다.
  assert.deepEqual(changedFields({}, formToProfile(profileToForm({}), {}).profile), {});
});

test("자사 저장은 바뀐 칸만 보낸다. 비우면 모름(null)이다", () => {
  const form = profileToForm(저장값);
  form.text.export_usd = "1,200"; form.youth = ""; form.benefits = []; form.noBenefits = true;
  const patch = changedFields(저장값, formToProfile(form, 저장값).profile);
  assert.deepEqual(patch, { export_usd: 1200, rep_youth: null, prior_benefits: [] });
});

test("잘못 적은 칸은 저장하지 않고 알려 준다. 빈 줄은 버린다", () => {
  const 고침 = (fn) => { const form = profileToForm(저장값); fn(form); return formToProfile(form, 저장값); };
  assert.match(고침(form => { form.text.export_usd = "많음"; }).error, /수출액/);
  assert.match(고침(form => { form.benefits[0].name = ""; }).error, /사업 이름/);
  assert.match(고침(form => { form.benefits[0].ends_on = "내년"; }).error, /날짜/);
  assert.equal(고침(form => { form.benefits.push({ name: "", detail: "", status: "ongoing", ends_on: "" }); }).profile.prior_benefits.length, 1);
});

test("화면 글", () => {
  assert.equal(companyColumnText("prior_benefits", []), "없음 (확인함)");
  assert.equal(companyColumnText("prior_benefits", 저장값.prior_benefits), "가상사업 (수행 중, 2028-03-31)");
  assert.equal(companyColumnText("rep_youth", null), null);
});
