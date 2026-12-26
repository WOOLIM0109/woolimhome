export const FRIENDLY_EDITORIAL_STYLE_RULES = `
공통 문체와 강조 규칙:
- 비개발자 기업 담당자에게 옆에서 설명하듯 친근하고 자연스러운 한국어로 쓴다.
- 사실과 공식 조건은 차분하게 설명하고, 실무 조언에는 "확인해 보세요", "좋습니다", "괜찮아요" 같은 표현을 자연스럽게 섞는다.
- 글 전체에서 느낌표는 1~4회, 독자에게 말을 거는 짧은 질문은 1~3회만 사용한다. 이모지는 사용하지 않는다.
- "오늘날", "빠르게 변화하는", "살펴보겠습니다", "결론적으로", "단순한 A를 넘어 B", "A가 아니라 B입니다"처럼 AI가 반복해서 쓰는 상투적 문장을 피한다.
- "중요합니다", "필수적입니다", "기대할 수 있습니다" 같은 추상적 종결을 연속으로 사용하지 않는다.
- 독자의 이해에 필요하지 않은 비유, 수식어, 감탄, 같은 뜻의 반복 설명을 빼고 결론부터 쓴다.
- 한 문장에는 한 가지 판단이나 행동만 담는다. 가능하면 35~70자 안에서 끝내고, 100자를 넘기기 전에 두 문장으로 나눈다.
- 짧은 문장과 보통 길이 문장을 섞어 속도감 있게 쓴다. 모든 문장을 같은 길이와 문형으로 맞추지 않는다.
- 본문과 FAQ에 <br>을 직접 넣지 않는다. 화면과 복사 시스템이 ., ?, !, 。, ？, ！ 뒤에 빈 한 줄을 자동으로 적용한다.
- 의미 없는 도입과 요약을 줄이고, 구체적인 상황·판단 기준·실행 순서가 바로 드러나게 쓴다.
- 글마다 숫자를 앞세운 목록 문단을 최소 한 번 넣는다. "확인할 세 가지", "준비 순서 다섯 단계"처럼 소제목에 숫자를 쓰고 ol 또는 ul 로 항목을 나눈다.
- 독자에게 말을 거는 질문과 느낌표를 실제로 사용한다. 규칙에 적힌 횟수는 권고가 아니라 최소 기준이다.
- 읽는 사람이 다음 문장을 궁금해하도록 쓴다. 첫 문단에서 독자가 겪는 상황을 먼저 짚고 들어간다.
- 각 본문 문단에서 독자가 찾아야 할 핵심어 1~2개만 <strong>으로 강조한다. 문장 전체나 문단 전체는 굵게 만들지 않는다.
- FAQ 질문과 답변 데이터에는 Q. 또는 A. 접두어를 직접 넣지 않는다. 화면과 복사 원고에서 시스템이 한 번만 붙인다.
- FAQ 답변에서도 꼭 필요한 핵심어만 <strong>으로 강조할 수 있다.
- FAQ 질문은 한 문장으로 묻고, 답변은 결론부터 1~2문장으로 끝낸다. 예외나 주의사항이 꼭 필요할 때만 한 문장을 더한다.
- FAQ 답변 하나는 공백 제외 180자를 넘기지 않는다.
`;

/**
 * 새 글쓰기 기준(2026-12-22)의 문체 규칙.
 *
 * 위 규칙에서 「최소 횟수」를 뺀 것입니다. 질문·느낌표·숫자 목록을 몇 번 이상
 * 넣으라고 하면 모델이 필요 없는 곳에도 끼워 넣어 글이 들뜹니다.
 */
export const NEW_EDITORIAL_STYLE_RULES = FRIENDLY_EDITORIAL_STYLE_RULES
  .split("\n")
  .filter((line) => !line.includes("숫자를 앞세운 목록 문단을 최소")
    && !line.includes("규칙에 적힌 횟수는 권고가 아니라 최소 기준")
    && !line.includes("느낌표는 1~4회"))
  .concat("- 느낌표와 독자에게 묻는 질문은 꼭 필요할 때만 쓴다. 각각 4회를 넘기지 않는다. 이모지는 쓰지 않는다.")
  .join("\n");

const FAQ_PREFIX = /^\s*(?:<strong>\s*)?[QA]\s*[.．:：]\s*(?:<\/strong>\s*)?/i;

export function stripFaqPrefix(value: string) {
  const source = String(value || "").trim();
  const fullyWrapped = source.match(/^<strong>\s*[QA]\s*[.．:：]\s*([\s\S]*?)<\/strong>$/i);
  if (fullyWrapped) return fullyWrapped[1].trim();
  return source.replace(FAQ_PREFIX, "").trim();
}

export function stripFaqDisplayFormatting(value: string) {
  return stripFaqPrefix(value)
    .replace(/&amp;/gi, "&")
    .replace(/(?:\s*<br\s*\/?\s*>\s*)+/gi, " ")
    .trim();
}

function escapeHtml(value: string) {
  const entities: Record<string, string> = {
    "&nbsp;": " ",
    "&amp;": "&",
    "&lt;": "<",
    "&gt;": ">",
    "&quot;": '"',
    "&apos;": "'",
    "&#39;": "'",
    "&#x27;": "'",
  };
  let decoded = value;
  for (let pass = 0; pass < 3; pass += 1) {
    const next = decoded.replace(/&(?:nbsp|amp|lt|gt|quot|apos|#39|#x27);/gi, (entity) => (
      entities[entity.toLowerCase()] || entity
    ));
    if (next === decoded) break;
    decoded = next;
  }
  return decoded
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** 글자로 굳어 버린 굵은 글씨 표시(&lt;strong&gt;)를 되돌립니다. 다른 태그는 되살리지 않습니다. */
export function restoreEscapedStrong(html: string) {
  return html.replace(/&lt;strong&gt;((?:(?!&lt;)[^<])*)&lt;\/strong&gt;/gi, "<strong>$1</strong>");
}

export function safeInlineStrongHtml(value: string) {
  const source = stripFaqPrefix(value);
  const parts: string[] = [];
  let cursor = 0;
  const strongPattern = /<strong>([\s\S]*?)<\/strong>/gi;
  for (const match of source.matchAll(strongPattern)) {
    const index = match.index || 0;
    parts.push(escapeHtml(source.slice(cursor, index)));
    parts.push(`<strong>${escapeHtml(match[1].replace(/<[^>]+>/g, ""))}</strong>`);
    cursor = index + match[0].length;
  }
  parts.push(escapeHtml(source.slice(cursor)));
  return parts.join("");
}

export function faqQuestionHtml(value: string) {
  const plain = stripFaqPrefix(value).replace(/<[^>]+>/g, "");
  return `<strong>Q. ${escapeHtml(plain)}</strong>`;
}

export function faqAnswerHtml(value: string) {
  return `A. ${safeInlineStrongHtml(value)}`;
}

function visibleText(value: string) {
  return value
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(?:nbsp|amp|lt|gt|quot|#39);/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function sentenceLengths(value: string) {
  return value
    .split(/<\/?(?:h[1-6]|p|li|figcaption|blockquote|td|th|dt|dd)(?=[\s/>])[^>]*>/gi)
    .map(visibleText)
    .flatMap((text) => text.split(/(?:(?<![\p{L}\p{N}])\.|\.(?![\p{L}\p{N}])|[!?。？！])+(?:["'”’」』)\]]*)?\s*/u))
    .map((sentence) => sentence.replace(/\s/g, "").length)
    .filter((length) => length > 0);
}

export function conciseStyleIssues(
  bodyHtml: string,
  faq: { question?: string; answer?: string }[] = [],
) {
  const lengths = sentenceLengths(bodyHtml);
  const longSentences = lengths.filter((length) => length > 100).length;
  const issues: string[] = [];
  if (longSentences) {
    issues.push(`100자를 넘는 긴 문장이 ${longSentences}개 있습니다. 한 문장에 한 가지 내용만 남겨 나누세요.`);
  }
  const invalidFaqQuestions = faq.filter((item) => {
    const question = visibleText(stripFaqPrefix(item.question || ""));
    return sentenceLengths(question).length !== 1;
  });
  if (invalidFaqQuestions.length) {
    issues.push("FAQ 질문은 하나의 문장으로 작성하세요.");
  }
  const invalidFaqAnswers = faq.filter((item) => {
    const answer = visibleText(stripFaqPrefix(item.answer || ""));
    const answerSentenceCount = sentenceLengths(answer).length;
    return answer.replace(/\s/g, "").length > 180
      || answerSentenceCount < 1
      || answerSentenceCount > 2;
  });
  if (invalidFaqAnswers.length) {
    issues.push("FAQ 답변은 결론부터 1~2문장, 최대 180자로 작성하세요.");
  }
  return issues;
}

export function friendlyStyleIssues(
  bodyHtml: string,
  faq: { question?: string; answer?: string }[] = [],
  /**
   * 질문·느낌표·숫자 목록을 실제로 썼는지도 확인할지 여부.
   * 글로 읽히는 원고에만 적용하고, 이미지 중심인 포트폴리오에는 적용하지 않습니다.
   */
  options: { requireLiveliness?: boolean; minimumEmphasis?: boolean } = {},
) {
  const paragraphCount = (bodyHtml.match(/<p[\s>]/gi) || []).length;
  const strongCount = (bodyHtml.match(/<strong[\s>]/gi) || []).length;
  const plain = bodyHtml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  // 어떤 표현이 걸렸는지 함께 알려 줍니다.
  // 문구를 알려 주지 않으면 다시 쓸 때도 같은 말을 그대로 씁니다.
  const clicheSamples: string[] = [];
  const explicitClicheCount = [
    /오늘날/g,
    /빠르게 변화하는/g,
    /살펴보겠습니다/g,
    /결론적으로/g,
    /단순(?:한|히).{0,24}넘어/g,
    // AI 글에서 반복해서 나오는 표현을 더 잡아냅니다.
    /알아보겠습니다/g,
    /정리해 보았습니다/g,
    /도움이 되(?:셨|시)길/g,
    /무엇보다도/g,
    /점점 더/g,
    /다양한 (?:방법|측면|요소)/g,
    /핵심은 바로/g,
    /이러한 (?:점|부분)에서/g,
  ].reduce((total, pattern) => {
    const matches = plain.match(pattern) || [];
    for (const match of matches) {
      if (clicheSamples.length < 5 && !clicheSamples.includes(match)) clicheSamples.push(match);
    }
    return total + matches.length;
  }, 0);

  // 규칙에 적힌 기호와 목록이 실제로 쓰였는지 확인합니다.
  // 검사가 없으면 규칙이 권고에 그쳐 밋밋한 글이 그대로 통과합니다.
  const exclamationCount = (plain.match(/[!！]/g) || []).length;
  const questionCount = (plain.match(/[?？]/g) || []).length;
  const listCount = (bodyHtml.match(/<(?:ol|ul)[\s>]/gi) || []).length;
  const numberedHeadingCount = (bodyHtml.match(
    /<h[23][^>]*>[^<]*(?:[1-9][0-9]?\s*(?:가지|단계|개|곳|축)|하나|둘|셋|넷|다섯|세 가지|네 가지|다섯 가지)[^<]*<\/h[23]>/gi,
  ) || []).length;
  const abstractEndingCount = [
    /중요합니다/g,
    /필수적입니다/g,
    /기대할 수 있습니다/g,
  ].reduce((total, pattern) => {
    const matches = plain.match(pattern) || [];
    const first = matches[0];
    if (first && matches.length > 2 && clicheSamples.length < 5 && !clicheSamples.includes(first)) {
      clicheSamples.push(`${first}(${matches.length}회)`);
    }
    return total + matches.length;
  }, 0);
  const issues: string[] = [];
  // 새 글쓰기 기준(2026-12-22)은 볼드 최소 횟수를 없앴습니다. 많은 쪽만 막습니다.
  if (options.minimumEmphasis !== false
    && strongCount < Math.min(5, Math.max(3, Math.floor(paragraphCount / 3)))) {
    issues.push("본문 핵심어 볼드가 부족합니다.");
  }
  if (paragraphCount && strongCount > paragraphCount * 2) {
    issues.push("본문 볼드가 너무 많습니다.");
  }
  if (explicitClicheCount || abstractEndingCount > 2) {
    issues.push(clicheSamples.length
      ? `AI 상투 표현이 반복됩니다. (${clicheSamples.join(", ")})`
      : "AI 상투 표현이 반복됩니다.");
  }
  if (options.requireLiveliness && exclamationCount === 0 && questionCount === 0) {
    issues.push("독자에게 말을 거는 질문이나 느낌표가 한 번도 없습니다. 규칙대로 자연스럽게 섞어 주세요.");
  }
  if (exclamationCount > 4) {
    issues.push(`느낌표가 ${exclamationCount}회입니다. 4회 이하로 줄여 주세요.`);
  }
  if (questionCount > 6) {
    issues.push(`질문이 ${questionCount}회입니다. 3회 안팎으로 줄여 주세요.`);
  }
  if (options.requireLiveliness && listCount === 0 && numberedHeadingCount === 0) {
    issues.push("숫자를 앞세운 목록 문단이 없습니다. '확인할 세 가지'처럼 소제목에 숫자를 쓰고 항목을 나눠 주세요.");
  }
  issues.push(...conciseStyleIssues(bodyHtml, faq));
  return issues;
}

/**
 * 지적을 "발행을 막는 것"과 "다듬으면 좋은 것"으로 가릅니다.
 *
 * 화면에 상자를 둘로 나눠 보여 주는데, 위 상자에 전부를 넣었더니 아래 상자와
 * 같은 문장이 두 번 나왔습니다. 무엇을 꼭 해야 하는지 다시 헷갈립니다.
 *
 * 지키는 것은 하나입니다. 모든 지적은 두 곳 중 정확히 한 곳에만 들어갑니다.
 * 어느 쪽에도 없으면 사람이 못 보고 지나갑니다.
 */
export function splitPublicationIssues(issues: string[], styleIssues: string[]) {
  const style = new Set(styleIssues);
  const styleWarnings = issues.filter((issue) => style.has(issue));
  const blockingIssues = issues.filter((issue) => !style.has(issue));
  return { styleWarnings, blockingIssues, blocked: blockingIssues.length > 0 };
}
