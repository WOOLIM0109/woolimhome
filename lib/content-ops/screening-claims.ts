// 테스트가 이 파일을 그대로 실행합니다. @/ 별칭 대신 상대 경로를 씁니다.

/**
 * 공고에 없는 심사 방식과 가점을 막습니다.
 *
 * 2026-12-27 시험 칼럼 두 편이, 공고에 없는 「멘토링 PT 심사」를 있는 절차로 쓰고
 * 「월 60시간 이상 근로자를 채용하면 고용 가점」이라고 안내했습니다. 앞의 것은 주제를
 * 정할 때 AI 가 전제로 깔았고, 뒤의 것은 아직 공식 확인 전인 노하우 카드에서 왔습니다.
 * 숫자만 보는 확인은 둘 다 통과시켰습니다.
 */
const SCREENING_TERMS: { label: string; pattern: RegExp }[] = [
  { label: "가점·감점", pattern: /가산점|감점|(?<![평추국])가점(?![검유])/ },
  { label: "발표(PT) 심사", pattern: /(?<![A-Za-z])PT(?![A-Za-z])|(?:발표|대면|면접)\s*(?:평가|심사)|발표장/ },
  { label: "멘토링", pattern: /멘토링/ },
  { label: "현장 점검", pattern: /현장\s*(?:점검|실사|평가|심사)/ },
  { label: "심의위원회", pattern: /심의\s*위원회/ },
];
/** 「월 60시간」처럼 고용이나 근무 조건으로 쓰는 시간. */
const WORK_HOURS = /(?:월|주)\s*\d+\s*시간/g;

/** 노하우 카드에서 아직 공식 자료로 확인하지 않은 내용 뒤에 붙는 표시. */
export const UNVERIFIED_MARK = "〔공식 확인 전〕";

export function withoutUnverifiedMark(value: string) {
  return value.replace(new RegExp(`\\s*${UNVERIFIED_MARK}`, "g"), "");
}

/** 글감, 조사, 글쓰기에 똑같이 붙이는 규칙. */
export const SCREENING_RULE = `- 심사 방식(발표 평가, 면접, 멘토링, 현장 점검, 심의위원회 등)과 가점·감점·우대 조건은 이 사업의 올해 공고나 [공식 확인 완료]에 있는 것만 쓴다.
  지난해에 그랬거나 다른 사업이 그렇다고 이 사업도 그렇다고 쓰지 않는다. 심사위원이 무엇을 가장 먼저 보는지, 무엇을 하면 합격하거나 감점되는지도 근거 없이 단정하지 않는다.
  확인되지 않았으면 그 말을 제목, 본문, 표, 도식 어디에도 쓰지 않고, 확인된 절차까지만 쓴 뒤 「심사 방식은 모집 공고에서 확인해야 합니다」라고 적는다.
- 원천자료의 ${UNVERIFIED_MARK} 표시는 바로 앞 내용이 아직 확인되지 않았다는 뜻이다. 같은 내용이 [공식 확인 완료]나 소식지 자료에 있을 때만 쓴다. 표시는 글에 옮기지 않는다.`;

/** 「확인 못 함」·「글과 다름」 칸에 적힌 것은 근거가 아닙니다. */
export function confirmedFacts(facts: string) {
  return facts.replace(/\[(?:공식자료 미확인|외부 조사 불가|글과 다른 내용)[^\]]*\][\s\S]*?(?=\n[#*\s]*\[|$)/g, " ");
}

/** 글에 있는데 공식 자료에는 없는 심사 방식·가점. 한 낱말에 한 문장씩 돌려줍니다. */
export function unsupportedScreening(sentences: string[], officialFacts: string) {
  const official = confirmedFacts(officialFacts);
  const flat = official.replace(/\s/g, "");
  const found = new Map<string, string>();
  for (const sentence of sentences) {
    for (const { label, pattern } of SCREENING_TERMS) {
      if (!found.has(label) && pattern.test(sentence) && !pattern.test(official)) found.set(label, sentence);
    }
    for (const hours of sentence.match(WORK_HOURS) || []) {
      const value = hours.replace(/\s/g, "");
      if (!found.has(value) && !flat.includes(value)) found.set(value, sentence);
    }
  }
  return [...found].map(([label, sentence]) => ({ label, sentence }));
}

/** 정해 둔 질문이 확인되지 않은 심사 방식을 전제로 하면, 글을 쓰기 전에 알려 줍니다. */
export function unsupportedPremisePrompt(question: string[], officialFacts: string) {
  const labels = unsupportedScreening(question, officialFacts).map((item) => item.label);
  return labels.length ? `
[질문에 확인되지 않은 전제가 있다]
- 「${labels.join(", ")}」은 조사에서 확인되지 않았다. 질문과 꼭 답할 것에 들어 있어도 이 사업에 있는 것처럼 쓰지 않는다.
- 가제에 들어 있으면 그 말을 뺀 제목으로 바꾼다. 확인된 절차와 준비할 것으로 답한다.` : "";
}
