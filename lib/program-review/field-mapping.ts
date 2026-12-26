import { createHash } from "node:crypto";
import tree from "./field-tree.json" with { type: "json" };

/**
 * 분야 트리로 옮기기 (2026-12-23).
 *
 * 공고의 분야 문구와 회사의 업종·아이템 문구를 **같은 코드**로 옮긴다. 낱말끼리 맞대면
 * '해양자원' 이 '양자' 에, '선적 전 검사료' 가 '사료' 에 걸린다 (12-22 실측 17건).
 * 트리와 규칙은 `field-tree.json` 하나에 있다 — 수집기 저장소의 `data/bunya/tree.json` 확정판을 그대로 옮긴 것.
 *
 * 이 파일은 돈이 드는 호출을 하지 않는다. 지시문을 만들고, 받은 답을 검사해 다듬는 일만 한다.
 *
 * 지켜야 할 것 (tree.json `scope` · `attach_rules`)
 * - 공고 분야 칸(support_fields)만 산업·지원내용 두 가지로 옮긴다. 나머지 칸은 산업 가지로만.
 * - 회사의 '확실히 아닌 분야'(item_not_fields)는 **산업 잎** 단위로만 둔다 (뿌리째 막지 않는다).
 * - 뿌리 코드는 넓은 말로 **직접** 붙은 경우에만 남긴다.
 * - 트리에 없는 코드, 칸에 허락되지 않은 가지의 코드는 버린다. 버린 수는 세어 둔다.
 * - 틀림이 확실한 짝(tree.json `hard_drops`)은 AI 답과 상관없이 코드가 떼어 낸다 (12-27).
 */

export const FIELD_TREE_VERSION: string = tree.version;
/** 지시문이나 다듬는 규칙을 바꾸면 올린다. 올리면 옮겨 둔 것을 다시 옮긴다. */
export const FIELD_MAPPING_PROMPT_VERSION = "field-mapping-v4";
export const FIELD_MAPPING_RESPONSE_MAX_TOKENS = 16_000;
/** 한 번 부를 때 넘기는 대상 수와 문구 수의 상한. 넘치면 다음 호출로 나눈다. */
export const FIELD_MAPPING_BATCH_SUBJECTS = 20;
export const FIELD_MAPPING_BATCH_PHRASES = 60;
const PHRASE_MAX_CHARS = 200;
const TITLE_MAX_CHARS = 200;

export type FieldSource = "support_fields" | "industries_included" | "industries" | "item_fields" | "item_not_fields";
export const FIELD_SOURCES: readonly FieldSource[] = [
  "support_fields", "industries_included", "industries", "item_fields", "item_not_fields",
];

export type FieldPhrase = { text: string; source: FieldSource };
export type FieldSubject = {
  /** 이 호출 안에서만 쓰는 이름. 답을 제자리에 돌려놓는 데 쓴다. */
  key: string;
  kind: "program" | "company";
  title: string | null;
  phrases: FieldPhrase[];
};
export type MappedPhrase = {
  text: string;
  source: FieldSource;
  industry: string[];
  support: string[];
  roots: string[];
};
export type FieldMapping = {
  tree_version: string;
  prompt_version: string;
  phrases: MappedPhrase[];
  /** 트리에 없거나 칸에 허락되지 않아 버린 코드 수. 0 이 아니면 지시문을 의심한다. */
  dropped: number;
};

type Leaf = { id: string; name: string; examples?: string[]; avoid?: string[]; rare_in_fields?: boolean };
type Root = { id: string; name: string; root_examples?: string[]; root_avoid?: string[]; leaves: Leaf[] };
type Branch = { id: string; name: string; question: string; roots: Root[] };

const branches = tree.branches as unknown as Branch[];
const industryBranch = branches.find((branch) => branch.id === "industry");
const supportBranch = branches.find((branch) => branch.id === "support");
if (!industryBranch || !supportBranch) throw new Error("field-tree.json 에 산업·지원내용 가지가 없습니다.");

const INDUSTRY_LEAVES = new Set(industryBranch.roots.flatMap((root) => root.leaves.map((leaf) => leaf.id)));
const SUPPORT_LEAVES = new Set(supportBranch.roots.flatMap((root) => root.leaves.map((leaf) => leaf.id)));
const INDUSTRY_ROOTS = new Set(industryBranch.roots.map((root) => root.id));
const SUPPORT_ROOTS = new Set(supportBranch.roots.map((root) => root.id));

/** 칸마다 붙일 수 있는 것. tree.json `scope` 를 코드로 옮긴 것. */
const ALLOWED: Record<FieldSource, { support: boolean; industryRoots: boolean; supportRoots: boolean }> = {
  support_fields: { support: true, industryRoots: true, supportRoots: true },
  industries_included: { support: false, industryRoots: true, supportRoots: false },
  industries: { support: false, industryRoots: true, supportRoots: false },
  item_fields: { support: false, industryRoots: true, supportRoots: false },
  // '확실히 아닌 분야' 는 산업 잎 단위로만 적는다 (12-22 결정). 뿌리째 막으면 엉뚱한 공고까지 걸러진다.
  item_not_fields: { support: false, industryRoots: false, supportRoots: false },
};

type HardDrop = { when_any: string[]; unless_any: string[]; drop: string[] };
const HARD_DROPS = (tree.hard_drops as { rules: HardDrop[] }).rules;
for (const rule of HARD_DROPS) {
  for (const code of rule.drop) {
    if (![INDUSTRY_LEAVES, SUPPORT_LEAVES, INDUSTRY_ROOTS, SUPPORT_ROOTS].some((set) => set.has(code))) {
      throw new Error(`field-tree.json hard_drops 에 트리에 없는 코드: ${code}`);
    }
  }
}
const squeeze = (text: string) => text.replace(/\s+/g, "");

/**
 * 문구에 붙으면 안 되는 코드 (tree.json `hard_drops`). `avoid` 는 AI 에게 주는 참고라 무시될 때가 있다
 * (12-25 '스마트공장 구축' 이 소프트웨어에 붙어 제조사가 제외됨). 띄어쓰기는 무시하고 맞댄다.
 */
export function hardDroppedCodes(text: string) {
  const plain = squeeze(text);
  const has = (words: string[]) => words.some((word) => plain.includes(squeeze(word)));
  return new Set(HARD_DROPS.filter((rule) => has(rule.when_any) && !has(rule.unless_any)).flatMap((rule) => rule.drop));
}

export function fieldLeafIds() { return { industry: [...INDUSTRY_LEAVES], support: [...SUPPORT_LEAVES] }; }
export function fieldRootIds() { return { industry: [...INDUSTRY_ROOTS], support: [...SUPPORT_ROOTS] }; }

function clean(value: unknown, max: number) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

/** 같은 대상을 같은 글자로 만든다. 중복 문구는 하나만, 빈 문구는 뺀다. */
export function cleanSubject(subject: FieldSubject): FieldSubject {
  const seen = new Set<string>();
  const phrases: FieldPhrase[] = [];
  for (const phrase of subject.phrases) {
    const text = clean(phrase.text, PHRASE_MAX_CHARS);
    if (!text || !FIELD_SOURCES.includes(phrase.source)) continue;
    const id = `${phrase.source}\u0000${text}`;
    if (seen.has(id)) continue;
    seen.add(id);
    phrases.push({ text, source: phrase.source });
  }
  return { key: subject.key, kind: subject.kind, title: clean(subject.title, TITLE_MAX_CHARS) || null, phrases };
}

/** 옮긴 결과를 다시 쓸 수 있는지 가리는 값. 트리·지시문·제목·문구 중 하나라도 바뀌면 달라진다. */
export function fieldMappingInputHash(subject: FieldSubject) {
  const cleaned = cleanSubject(subject);
  return createHash("sha256").update(JSON.stringify([
    FIELD_TREE_VERSION, FIELD_MAPPING_PROMPT_VERSION, cleaned.kind, cleaned.title,
    cleaned.phrases.map((phrase) => [phrase.source, phrase.text]),
  ])).digest("hex");
}

function quoted(values: readonly string[] | undefined) {
  return (values ?? []).filter((value) => typeof value === "string" && value.trim()).map((value) => `"${value}"`).join(", ");
}

function treeText() {
  const lines: string[] = [];
  for (const branch of [industryBranch!, supportBranch!]) {
    lines.push(`## ${branch.name} 가지 (${branch.question})`);
    for (const root of branch.roots) {
      const broad = quoted(root.root_examples);
      const rootAvoid = quoted(root.root_avoid);
      lines.push(`- 뿌리 ${root.id} ${root.name}${broad ? ` | 넓은 말: ${broad}` : ""}${rootAvoid ? ` | 붙이지 말 것: ${rootAvoid}` : ""}`);
      for (const leaf of root.leaves) {
        const examples = quoted(leaf.examples);
        const avoid = quoted(leaf.avoid);
        lines.push(`  - 잎 ${leaf.id} ${leaf.name}${examples ? ` | 보기: ${examples}` : ""}${avoid ? ` | 붙이지 말 것: ${avoid}` : ""}`);
      }
    }
  }
  return lines.join("\n");
}

function outsideText() {
  const outside = tree.outside as { not_a_field?: Record<string, string[]> };
  return Object.entries(outside.not_a_field ?? {})
    .map(([name, values]) => `- ${name}: ${quoted(values)}`).join("\n");
}

const SOURCE_LABEL: Record<FieldSource, string> = {
  support_fields: "공고 분야 칸 — 산업 잎, 지원내용 잎, 뿌리 모두 붙일 수 있다",
  industries_included: "공고 업종 칸 — 산업 가지로만 붙인다",
  industries: "회사 업종 — 산업 가지로만 붙인다",
  item_fields: "회사 아이템 분야 — 산업 가지로만 붙인다",
  item_not_fields: "회사가 '확실히 아니다' 라고 적은 분야 — 산업 잎으로만 붙인다 (뿌리 없음)",
};

/**
 * 모델에게 줄 붙이는 규칙. tree.json 의 규칙 가운데 **저장·호출 방식**을 적은 두 줄
 * (근거 문구를 남긴다 · 호출에 제목을 넘긴다)은 우리 쪽 일이라 빼고, 나머지는 그대로 준다.
 * 근거는 문구 하나하나를 따로 옮기므로 그 문구 자체다.
 */
function attachRules() {
  return (tree.attach_rules as string[]).filter((rule) => !/근거가 된 원문 문구|옮기는 호출에는/.test(rule));
}

/** 트리 부분은 호출마다 같다. 앞에 두어 캐시가 걸리게 한다. */
export function fieldMappingInstructions() {
  return [
    "너는 한국 정부 지원사업 공고의 분야 문구와 회사의 업종 문구를 정해진 분야 트리의 코드로 옮긴다.",
    "",
    "# 붙이는 규칙",
    ...attachRules().map((rule, index) => `${index + 1}. ${rule}`),
    "",
    "# 덧붙임",
    "- 잎의 '보기' 는 예시일 뿐이다. 보기에 없는 말도 뜻이 맞으면 붙이고, 보기 낱말이 글자로 들어 있어도 뜻이 다르면 붙이지 않는다.",
    "- '붙이지 말 것' 에 적힌 문구나 그와 같은 뜻의 문구는 그 잎·뿌리에 붙이지 않는다.",
    "- 문구마다 칸이 적혀 있다. 칸이 허락하지 않는 가지의 코드는 넣지 않는다.",
    "- 한 문구에 여러 잎이 맞으면 모두 넣는다. 맞는 것이 없으면 세 목록을 모두 비운다.",
    "- 회사 문구는 그 회사가 하는 업이다. 공고 제목이 없다.",
    // 2026-12-25 첫 시험에서 틀린 3개가 모두 이 종류였다 (해 주는 일을 업종으로 읽음).
    "- 공고가 **해 주는 일**(시제품·금형 제작, 시험·인증, 장비 구매, 컨설팅)이나 회사가 **바꾸어 갈 방향**(탄소중립·디지털 전환, 사업재편)은 지원내용이다. 그 일 자체를 가리키는 낱말('시제품'·'금형'·'핵심부품'·'탄소중립')로는 산업 잎을 붙이지 않는다. 그러나 문구에 **그 지원을 받는 쪽의 업**이 나오면 그 산업 잎은 붙인다 (예: '식량작물 재배를 위한 기계장비 지원' → 농수축산, '가공식품 개발 지원' → 식품·외식, '음식물류 폐기물 감량기 지원' → 받는 쪽이 음식점이면 식품·외식). 그 일을 업으로 하는 회사를 찾는다고 분명히 적혀 있을 때도 산업 잎을 붙인다.",
    "- 다만 '○○ 도입·보급·활용' 처럼 신청 회사가 기술을 **들여오는** 것이면 지원내용만 붙이고, '○○ 솔루션 적용·운영·공급' 처럼 신청 회사가 그 기술을 **가지고** 하는 일이면 그 기술의 산업 잎(예: AI)도 붙인다. 어느 쪽인지는 제목(예: 'AI 유망기업')을 보고 가린다.",
    "- 제목은 문구의 뜻을 가리는 데만 쓴다. 문구에 없는 업종을 제목에서 가져와 붙이지 않는다 (제목이 '신발산업 물류 지원' 이어도 문구 '수출품 물류비 지원' 에는 산업 잎을 붙이지 않는다).",
    "- 수산·농산·축산 식품(가공식품 포함)은 식품·외식 잎과 농수축산 잎을 함께 붙인다.",
    "- 납품처·조달처(군, 공공기관, 대기업)를 적은 문구는 산업이 아니다. 무엇을 만드는 회사인지가 문구에 정해져 있지 않으면 산업 잎을 비운다.",
    "- 잎의 '붙이지 말 것' 에 적힌 말이 문구 안에 그대로 들어 있으면, 다른 근거가 분명하지 않는 한 그 잎을 붙이지 않는다.",
    "",
    "# 분야가 아닌 말 (모두 비운다)",
    outsideText(),
    "",
    "# 분야 트리",
    treeText(),
    "",
    "# 답 모양",
    "문구마다 하나씩 {\"ref\": 문구 번호, \"industry\": [산업 잎 코드], \"support\": [지원내용 잎 코드], \"roots\": [넓은 말로 직접 붙은 뿌리 코드]} 를 results 에 넣는다.",
    "모든 문구 번호가 정확히 한 번씩 나와야 한다. 코드는 트리에 적힌 것만 쓴다.",
  ].join("\n");
}

/** 대상 여럿을 한 번에 넘긴다. 문구 번호는 `대상키#순번`. */
export function fieldMappingPrompt(subjects: readonly FieldSubject[]) {
  const body: string[] = ["# 옮길 문구"];
  for (const raw of subjects) {
    const subject = cleanSubject(raw);
    body.push("", subject.kind === "program"
      ? `## 공고 ${subject.key} — 제목: ${subject.title ?? "(제목 없음)"}`
      : `## 회사 ${subject.key}`);
    subject.phrases.forEach((phrase, index) => {
      body.push(`- [${subject.key}#${index}] (${SOURCE_LABEL[phrase.source]}) ${phrase.text}`);
    });
  }
  return `${fieldMappingInstructions()}\n\n${body.join("\n")}`;
}

/**
 * 대상을 호출 단위로 나눈다. 문구가 많은 대상 하나는 혼자 한 묶음이 된다.
 * 한 번 실패했던 대상은 `limits` 로 작게 묶어 다시 부른다 — 같이 실패한 대상끼리 또 한 묶음이 되지 않게.
 */
export function fieldMappingBatches(subjects: readonly FieldSubject[],
  limits: { subjects: number; phrases: number } = { subjects: FIELD_MAPPING_BATCH_SUBJECTS, phrases: FIELD_MAPPING_BATCH_PHRASES }) {
  const batches: FieldSubject[][] = [];
  let current: FieldSubject[] = [], phrases = 0;
  for (const raw of subjects) {
    const subject = cleanSubject(raw);
    if (!subject.phrases.length) continue;
    if (current.length && (current.length >= limits.subjects
      || phrases + subject.phrases.length > limits.phrases)) {
      batches.push(current); current = []; phrases = 0;
    }
    current.push(subject);
    phrases += subject.phrases.length;
  }
  if (current.length) batches.push(current);
  return batches;
}

const codeList = { type: "array", items: { type: "string" } };
/** 요건 스키마와 같은 원칙: 참조·조건부 없이 단순하게. */
export const FIELD_MAPPING_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    results: {
      type: "array",
      items: {
        type: "object",
        properties: { ref: { type: "string" }, industry: codeList, support: codeList, roots: codeList },
        required: ["ref", "industry", "support", "roots"],
        additionalProperties: false,
      },
    },
  },
  required: ["results"],
  additionalProperties: false,
};

export class FieldMappingInvalid extends Error {
  readonly code: "FIELD_MAPPING_SHAPE";
  constructor(code: "FIELD_MAPPING_SHAPE") {
    super(code);
    this.code = code;
  }
}

function codes(value: unknown) {
  return Array.isArray(value) ? value.filter((code): code is string => typeof code === "string").map((code) => code.trim()) : [];
}

/**
 * 받은 답을 대상마다 다듬는다.
 *
 * - 문구 번호가 하나라도 빠진 **대상**은 옮기지 못한 것으로 본다 (`missing`). 빠진 문구를 '분야 없음' 으로
 *   읽으면 '산업 잎 0개 → 제외 안 함' 으로 조용히 넘어가 버린다. 같은 묶음의 다른 대상은 그대로 쓴다.
 * - 답 모양부터 틀리면 묶음 전체를 쓸 수 없다 (`FIELD_MAPPING_SHAPE`).
 * - 트리에 없는 코드, 칸에 허락되지 않은 코드는 버리고 센다.
 */
export function normalizeFieldMappings(parsed: unknown, subjects: readonly FieldSubject[]):
  { mapped: Map<string, FieldMapping>; missing: string[] } {
  const results = parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? (parsed as { results?: unknown }).results : undefined;
  if (!Array.isArray(results)) throw new FieldMappingInvalid("FIELD_MAPPING_SHAPE");
  const byRef = new Map<string, Record<string, unknown>>();
  for (const item of results) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const ref = clean((item as { ref?: unknown }).ref, 80).replace(/^\[|\]$/g, "");
    if (ref && !byRef.has(ref)) byRef.set(ref, item as Record<string, unknown>);
  }
  const out = new Map<string, FieldMapping>();
  const missing: string[] = [];
  for (const raw of subjects) {
    const subject = cleanSubject(raw);
    if (subject.phrases.some((_, index) => !byRef.has(`${subject.key}#${index}`))) { missing.push(subject.key); continue; }
    let dropped = 0;
    const phrases = subject.phrases.map((phrase, index) => {
      const answer = byRef.get(`${subject.key}#${index}`)!;
      const allowed = ALLOWED[phrase.source];
      const banned = hardDroppedCodes(phrase.text);
      // 규칙으로 떼어 낸 코드는 '버린 수' 에 넣지 않는다 — 그 수는 지시문을 의심할 때 쓴다.
      const keep = (list: string[], ok: (code: string) => boolean) => {
        const kept = [...new Set(list.filter(ok))];
        dropped += list.length - list.filter(ok).length;
        return kept.filter((code) => !banned.has(code)).sort();
      };
      return {
        text: phrase.text,
        source: phrase.source,
        industry: keep(codes(answer.industry), (code) => INDUSTRY_LEAVES.has(code)),
        support: keep(codes(answer.support), (code) => allowed.support && SUPPORT_LEAVES.has(code)),
        roots: keep(codes(answer.roots), (code) => (allowed.industryRoots && INDUSTRY_ROOTS.has(code))
          || (allowed.supportRoots && SUPPORT_ROOTS.has(code))),
      };
    });
    out.set(subject.key, { tree_version: FIELD_TREE_VERSION, prompt_version: FIELD_MAPPING_PROMPT_VERSION, phrases, dropped });
  }
  return { mapped: out, missing };
}

export type FieldTestCase = {
  phrase: string; title?: string; source: string;
  expect_industry: string[]; must_not: string[]; no_industry?: boolean; needs_context?: boolean; note?: string;
  expect_root?: string;
};
export const FIELD_TEST_CASES = (tree.test_cases as { cases: FieldTestCase[] }).cases;

/** 시험 문구 하나를 옮긴 결과로 채점한다. 틀린 까닭을 돌려주고, 맞으면 빈 목록. */
export function gradeFieldTestCase(testCase: FieldTestCase, mapped: Pick<MappedPhrase, "industry" | "roots">) {
  const problems: string[] = [];
  const got = new Set(mapped.industry);
  for (const code of testCase.expect_industry) if (!got.has(code)) problems.push(`빠짐 ${code}`);
  for (const code of testCase.must_not) if (got.has(code) || mapped.roots.includes(code)) problems.push(`붙으면 안 됨 ${code}`);
  if (testCase.expect_root && !mapped.roots.includes(testCase.expect_root)) problems.push(`뿌리 빠짐 ${testCase.expect_root}`);
  if (testCase.no_industry && mapped.industry.length) problems.push(`산업 잎이 없어야 함 (붙음: ${mapped.industry.join(", ")})`);
  return problems;
}

/** 시험 문구의 칸 이름을 옮기기 칸으로 바꾼다. 시험 문구에는 공고 칸만 있다. */
export function fieldTestSubject(testCase: FieldTestCase, key: string): FieldSubject {
  const source: FieldSource = testCase.source === "industries_included" ? "industries_included" : "support_fields";
  return { key, kind: "program", title: testCase.title ?? null, phrases: [{ text: testCase.phrase, source }] };
}
