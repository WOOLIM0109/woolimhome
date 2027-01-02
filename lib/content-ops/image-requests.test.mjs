import assert from "node:assert/strict";
import test from "node:test";
import {
  bodyHeadings, imageRequestPrompt, imageRequestSignature, needsImageRequests, partnerImageRequests, readImageRequests, requestCount,
} from "./image-requests.ts";

const input = {
  title: "중소기업확인서 발급",
  bodyHtml: "<p>처음</p><h2>신청 <strong>자격</strong></h2><p>가</p><h2 class=\"x\">준비 &amp; 서류</h2><p>나</p>",
  sourceUrls: ["https://www.bizinfo.go.kr/a", "javascript:alert(1)"],
  images: [],
};
const stock = (section, more = {}) => ({ kind: "stock", section, what: "상담하는 두 사람", detail: "밝은 사무실", keywords: ["asian office meeting"], source: 0, ...more });
const answer = (requests, placements = []) => JSON.stringify({ requests, placements });

test("소제목은 태그를 걷고 읽는다", () => {
  assert.deepEqual(bodyHeadings(input.bodyHtml), ["신청 자격", "준비 & 서류"]);
});

test("글에 없는 자리와 목록에 없는 출처는 버리고 글 순서로 놓는다", () => {
  const made = readImageRequests(answer([
    stock(2), stock(9), { ...stock(1), kind: "capture", source: 2 },
    { ...stock(1), kind: "capture", source: 1, keywords: [] }, stock(0),
  ]), input);
  assert.deepEqual(made.requests.map((row) => [row.kind, row.heading, row.url]), [
    ["stock", null, null], ["capture", "신청 자격", "https://www.bizinfo.go.kr/a"], ["stock", "준비 & 서류", null],
  ]);
});

test("우리가 올린 이미지만큼 덜 부탁하고 넣을 곳을 적는다", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 10].map(requestCount), [3, 3, 2, 1, 0, 0]);
  const images = ["a", "b", "c", "d"].map((id) => ({ id, fileName: `${id}.png`, reading: null }));
  const made = readImageRequests(answer([stock(1)], [{ image: 1, section: 2 }, { image: 7, section: 1 }]), { ...input, images });
  assert.deepEqual(made, { requests: [], placements: { a: "준비 & 서류" } });
});

test("읽지 못하거나 쓸 것이 없으면 실패로 본다", () => {
  assert.equal(readImageRequests("아님", input), null);
  assert.equal(readImageRequests("null", input), null);
  assert.equal(readImageRequests(answer([stock(1, { keywords: [] })]), input), null);
});

test("글이 그대로면 다시 만들지 않고, 세 번 실패하면 멈춘다", () => {
  const signature = imageRequestSignature(input);
  const record = { signature, status: "ready", attempts: 1, requests: [], placements: {}, createdAt: "" };
  assert.equal(needsImageRequests(undefined, signature), true);
  assert.equal(needsImageRequests(record, signature), false);
  assert.equal(needsImageRequests({ ...record, status: "failed", attempts: 2 }, signature), true);
  assert.equal(needsImageRequests({ ...record, status: "failed", attempts: 3 }, signature), false);
  assert.equal(needsImageRequests(record, imageRequestSignature({ ...input, bodyHtml: "<p>고침</p>" })), true);
});

test("고쳐서 사라진 소제목은 외주 화면에 나가지 않는다", () => {
  const made = readImageRequests(answer([stock(1), stock(2)]), input);
  const record = { signature: "x", status: "ready", attempts: 1, createdAt: "", ...made, placements: { a: "신청 자격", b: "없는 것", c: null } };
  const shown = partnerImageRequests(record, "<h2>신청 자격</h2>");
  assert.deepEqual(shown.requests.map((row) => row.place), ["「신청 자격」 소제목 아래"]);
  assert.deepEqual(shown.places, { a: "「신청 자격」 소제목 아래", c: "글 첫머리, 첫 소제목 바로 위" });
  assert.deepEqual(partnerImageRequests(undefined, input.bodyHtml).requests, []);
});

test("지시문에 웹 주소만 출처로 싣는다", () => {
  const prompt = imageRequestPrompt(input);
  assert.match(prompt, /1\. https:\/\/www\.bizinfo/);
  assert.doesNotMatch(prompt, /javascript:/);
  assert.match(prompt, /프리픽/);
});
