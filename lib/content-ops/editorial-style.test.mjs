import assert from "node:assert/strict";
import test from "node:test";
import {
  conciseStyleIssues,
  faqAnswerHtml,
  faqQuestionHtml,
  friendlyStyleIssues,
  restoreEscapedStrong,
  safeInlineStrongHtml,
  stripFaqDisplayFormatting,
  stripFaqPrefix,
} from "./editorial-style.ts";
import {
  assertSameNumericFacts,
  lockValue,
  numericFacts,
  restoreLocked,
} from "./protected-markers.ts";

test("FAQ 접두어를 중복 없이 제거한다", () => {
  assert.equal(stripFaqPrefix("Q. 어떤 자료가 필요한가요?"), "어떤 자료가 필요한가요?");
  assert.equal(stripFaqPrefix("A: 결산자료가 필요합니다."), "결산자료가 필요합니다.");
  assert.equal(stripFaqPrefix("<strong>Q. 어떤 자료가 필요한가요?</strong>"), "어떤 자료가 필요한가요?");
  assert.equal(stripFaqPrefix("질문입니다"), "질문입니다");
});

test("복사 HTML에 Q.와 A.를 한 번만 표시한다", () => {
  assert.equal(
    faqQuestionHtml("Q. 어떤 자료가 필요한가요?"),
    "<strong>Q. 어떤 자료가 필요한가요?</strong>",
  );
  assert.equal(
    faqAnswerHtml("A. <strong>결산자료</strong>를 준비하세요."),
    "A. <strong>결산자료</strong>를 준비하세요.",
  );
  assert.equal(
    faqQuestionHtml("Q. R&amp;D 지원 조건은 무엇인가요?"),
    "<strong>Q. R&amp;D 지원 조건은 무엇인가요?</strong>",
  );
  assert.equal(
    faqAnswerHtml("A. R&amp;amp;D 요건을 확인하세요."),
    "A. R&amp;D 요건을 확인하세요.",
  );
});

test("화면용 FAQ의 추가 이스케이프와 줄바꿈만 한 겹 제거한다", () => {
  assert.equal(
    stripFaqDisplayFormatting("<strong>Q. R&amp;amp;D 조건은 무엇인가요?<br><br></strong>"),
    "R&amp;D 조건은 무엇인가요?",
  );
  assert.equal(
    stripFaqDisplayFormatting("A. 기업마당(www.bizinfo.go.kr)에서 확인하세요.<br><br>"),
    "기업마당(www.bizinfo.go.kr)에서 확인하세요.",
  );
});

test("FAQ 인라인 HTML은 strong만 보존한다", () => {
  assert.equal(
    safeInlineStrongHtml('<img src=x onerror=alert(1)><strong>핵심</strong>'),
    "&lt;img src=x onerror=alert(1)&gt;<strong>핵심</strong>",
  );
});

test("본문 볼드 부족과 AI 상투어 반복을 찾는다", () => {
  const issues = friendlyStyleIssues("<p>오늘날 중요합니다.</p><p>빠르게 변화하는 환경이 중요합니다.</p><p>결론적으로 중요합니다.</p>");
  assert.ok(issues.includes("본문 핵심어 볼드가 부족합니다."));
  assert.ok(issues.some((issue) => issue.startsWith("AI 상투 표현이 반복됩니다.")));
});

test("긴 AI 문장과 장황한 FAQ 답변을 검출한다", () => {
  const longSentence = `${"복잡한 설명과 불필요한 수식어를 계속 이어 붙이는 문장입니다 ".repeat(7)}.`;
  const issues = friendlyStyleIssues(
    `<p><strong>핵심</strong>${longSentence}</p><p><strong>기준</strong>${longSentence}</p>`,
    [{ question: "무엇인가요?", answer: `${"같은 답을 길게 반복합니다. ".repeat(12)}` }],
  );
  assert.ok(issues.some((issue) => issue.includes("긴 문장")));
  assert.ok(issues.some((issue) => issue.includes("FAQ 답변")));
});

test("본문에 100자를 넘는 문장이 하나만 있어도 검출한다", () => {
  const longSentence = `${"한 문장에는 하나의 판단만 담아야 한다는 설명을 불필요하게 반복합니다".repeat(5)}.`;
  const issues = conciseStyleIssues(`<p>${longSentence}</p><p>짧은 문장입니다.</p>`);

  assert.ok(issues.some((issue) => issue.includes("100자를 넘는 긴 문장")));
});

test("마침표 없는 소제목과 뒤 문단을 별도 문장으로 센다", () => {
  const heading = "소제목".repeat(20);
  const paragraph = `${"본문 설명".repeat(15)}.`;

  assert.deepEqual(conciseStyleIssues(`<h2>${heading}</h2><p>${paragraph}</p>`), []);
});

test("이미지 설명과 소제목과 문단을 합쳐 긴 문장으로 세지 않는다", () => {
  const bodyHtml = `
<figure><img src="x.jpg"><figcaption>비즈니스 모델 도식화 및 기술 차별점 비교 스펙트럼 장표 설계 목업</figcaption></figure>
<h2>제안서 가독성을 높이는 3가지 핵심 레이아웃 구성안</h2>
<p>방대한 기술 비즈니스 제안서를 제작할 때는 슬라이드마다 개별 디자인을 적용하기보다 전체를 관통하는 통일된 원칙이 존재해야 합니다.</p>
`;

  assert.deepEqual(conciseStyleIssues(bodyHtml), []);
});

test("지정된 블록의 시작과 끝에서 문장을 나눈다", () => {
  const tags = [
    "h1", "h2", "h3", "h4", "h5", "h6", "p", "li", "figcaption",
    "blockquote", "td", "th", "dt", "dd",
  ];
  const text = "가".repeat(60);
  for (const tag of tags) {
    const bodyHtml = `${text}<${tag.toUpperCase()} class="sample">${text}</${tag.toUpperCase()}>${text}`;
    assert.deepEqual(conciseStyleIssues(bodyHtml), [], tag);
  }
  assert.deepEqual(conciseStyleIssues(`<blockquote><p>${text}</p><p>${text}</p></blockquote>`), []);
});

test("블록 안의 문장부호와 공백 제외 100자 기준을 유지한다", () => {
  const bodyHtml = `<p>${"가 ".repeat(100)}. ${"나".repeat(100)}?</p><p>${"다".repeat(101)}.</p>`;

  assert.deepEqual(conciseStyleIssues(bodyHtml), [
    "100자를 넘는 긴 문장이 1개 있습니다. 한 문장에 한 가지 내용만 남겨 나누세요.",
  ]);
});

test("인라인 태그와 줄바꿈은 긴 문장을 나누지 않는다", () => {
  const fragments = [
    `<strong>${"나".repeat(51)}</strong>`,
    `<span>${"나".repeat(51)}</span>`,
    `<a href="https://example.com">${"나".repeat(51)}</a>`,
    `<br>${"나".repeat(51)}`,
    `\n${"나".repeat(51)}`,
    `<p-widget>${"나".repeat(51)}</p-widget>`,
  ];
  for (const fragment of fragments) {
    assert.deepEqual(conciseStyleIssues(`<p>${"가".repeat(50)}${fragment}.</p>`), [
      "100자를 넘는 긴 문장이 1개 있습니다. 한 문장에 한 가지 내용만 남겨 나누세요.",
    ], fragment);
  }
});

test("태그 없는 FAQ의 문장 수와 180자 기준을 유지한다", () => {
  const questionIssue = "FAQ 질문은 하나의 문장으로 작성하세요.";
  const answerIssue = "FAQ 답변은 결론부터 1~2문장, 최대 180자로 작성하세요.";
  const cases = [
    { question: "준비할 자료가 있나요?", answer: "사업계획서를 준비하세요.", expected: [] },
    { question: "준비할 자료", answer: "사업계획서\n재무자료", expected: [] },
    { question: "준비할 자료가 있나요?", answer: "사업계획서를 준비하세요. 수치도 확인하세요.", expected: [] },
    { question: "무엇인가요? 언제인가요?", answer: "자료를 준비하세요.", expected: [questionIssue] },
    { question: "준비할 자료가 있나요?", answer: "하나입니다. 둘입니다. 셋입니다.", expected: [answerIssue] },
    { question: "준비할 자료가 있나요?", answer: "가 ".repeat(180), expected: [] },
    { question: "준비할 자료가 있나요?", answer: "가".repeat(181), expected: [answerIssue] },
    { question: "", answer: "", expected: [questionIssue, answerIssue] },
  ];
  for (const { question, answer, expected } of cases) {
    assert.deepEqual(conciseStyleIssues("", [{ question, answer }]), expected, question);
  }
});

test("FAQ 질문은 한 문장, 답변은 1~2문장과 180자 이하로 제한한다", () => {
  const invalidQuestion = conciseStyleIssues("<p>짧은 본문입니다.</p>", [{
    question: "준비할 자료가 있나요? 언제 제출하나요?",
    answer: "사업계획서를 준비하세요.",
  }]);
  assert.ok(invalidQuestion.some((issue) => issue.includes("FAQ 질문")));

  const tooManyAnswerSentences = conciseStyleIssues("<p>짧은 본문입니다.</p>", [{
    question: "준비할 자료가 있나요?",
    answer: "사업계획서를 준비하세요. 재무자료도 확인하세요. 제출 전 다시 검토하세요.",
  }]);
  assert.ok(tooManyAnswerSentences.some((issue) => issue.includes("FAQ 답변")));

  const tooLongAnswer = conciseStyleIssues("<p>짧은 본문입니다.</p>", [{
    question: "준비할 자료가 있나요?",
    answer: `${"필요한 자료를 확인하고 빠짐없이 준비해 제출하세요".repeat(10)}.`,
  }]);
  assert.ok(tooLongAnswer.some((issue) => issue.includes("FAQ 답변")));

  assert.deepEqual(conciseStyleIssues("<p>짧은 본문입니다.</p>", [{
    question: "준비할 자료가 있나요?",
    answer: "사업계획서를 준비하세요. 제출 전 수치를 다시 확인하세요.",
  }]), []);
});

test("소수점은 문장 종결 마침표로 세지 않는다", () => {
  assert.deepEqual(conciseStyleIssues("<p>짧은 본문입니다.</p>", [{
    question: "연 2.9% 금리는 어떻게 적용되나요?",
    answer: "연 2.9% 조건은 공고문을 기준으로 확인하세요. 신청 전에 최신 조건을 다시 확인하세요.",
  }]), []);
});

test("도메인 내부의 점은 문장 종결 마침표로 세지 않는다", () => {
  assert.deepEqual(conciseStyleIssues("<p>짧은 본문입니다.</p>", [{
    question: "bizinfo.go.kr에서 무엇을 확인하나요?",
    answer: "bizinfo.go.kr에서 신청 기간을 확인하세요. 제출 전 최신 공고를 다시 확인하세요.",
  }]), []);
});

test("명시적인 AI 상투어 한 건과 과도한 볼드를 검출한다", () => {
  const issues = friendlyStyleIssues(
    "<p><strong>오늘날</strong> <strong>기업은</strong> <strong>빠르게 변화하는</strong> 환경을 확인해야 합니다.</p>",
  );

  assert.ok(issues.some((issue) => issue.startsWith("AI 상투 표현이 반복됩니다.")));
  assert.ok(issues.includes("본문 볼드가 너무 많습니다."));
});

test("보호 마커는 원문 문서 순서 그대로 복원된다", () => {
  const source = '<p>2026년 안내입니다.</p><a href="https://example.com">출처</a><figure><img src="x.jpg" /></figure><p>3개월 뒤 확인합니다.</p>';
  const locked = lockValue(source, "BODY", true);
  assert.equal(restoreLocked(locked.value, locked.locks), source);
});

test("소제목 태그의 숫자는 수치로 잠그지 않는다", () => {
  /*
   * <h2> 의 2 를 마커로 바꾸면 태그 이름이 <hWOOLIMLOCKBODYAEND> 가 됩니다.
   * 정리기는 모르는 태그를 통째로 버리므로 마커가 사라지고, 되돌릴 때
   * "누락되거나 중복" 으로 그 구간을 전부 잃었습니다. 본문은 소제목 단위로
   * 잘라 맡기므로 거의 모든 구간이 <h2> 로 시작합니다.
   */
  const source = "<h2>제안 배경</h2><h3>세부</h3><p>계약은 12개월입니다.</p>";
  const locked = lockValue(source, "BODY", true);
  assert.ok(locked.value.includes("<h2>"), "소제목 태그가 깨졌습니다.");
  assert.ok(locked.value.includes("<h3>"), "소제목 태그가 깨졌습니다.");
  assert.ok(!locked.value.includes("12개월"), "사람이 읽는 수치는 잠겨야 합니다.");
  assert.equal(restoreLocked(locked.value, locked.locks), source);
});

test("수치 순서 변경은 허용하지만 링크와 이미지 순서 변경은 막는다", () => {
  const numeric = lockValue("3개월 동안 2회 확인", "NUMBER");
  const reversedNumeric = numeric.value.replace(
    numeric.locks[0].marker,
    "TEMPLOCK",
  ).replace(numeric.locks[1].marker, numeric.locks[0].marker).replace("TEMPLOCK", numeric.locks[1].marker);
  assert.equal(restoreLocked(reversedNumeric, numeric.locks), "2회 동안 3개월 확인");

  const assets = lockValue('<a href="https://example.com">출처</a><figure>이미지</figure>', "ASSET", true);
  const reversedAssets = assets.value.replace(
    assets.locks[0].marker,
    "TEMPLOCK",
  ).replace(assets.locks[1].marker, assets.locks[0].marker).replace("TEMPLOCK", assets.locks[1].marker);
  assert.throws(() => restoreLocked(reversedAssets, assets.locks), /링크·이미지의 순서/);
});

test("문체 수정 전후의 수치는 순서와 무관하게 정확히 대조한다", () => {
  assert.deepEqual(numericFacts("2026년 3개월 동안 2회"), ["2026년", "2회", "3개월"]);
  assert.doesNotThrow(() => assertSameNumericFacts("3개월 동안 2회", "2회 확인하고 3개월 유지"));
  assert.throws(
    () => assertSameNumericFacts("3개월 동안 2회", "3개월 동안 1회"),
    /빠진 수치: 2회; 추가·변경된 수치: 1회/,
  );
});

test("글자로 굳은 굵은 글씨 표시만 되돌리고, 다른 태그는 그대로 둔다", () => {
  assert.equal(restoreEscapedStrong("<p>&lt;strong&gt;90일 이상&lt;/strong&gt; 지나야</p>"), "<p><strong>90일 이상</strong> 지나야</p>");
  const risky = "<p>&lt;script&gt;1&lt;/script&gt; &lt;strong&gt;&lt;img&gt;&lt;/strong&gt; &lt;strong&gt;끝없음</p>";
  assert.equal(restoreEscapedStrong(risky), risky);
});
