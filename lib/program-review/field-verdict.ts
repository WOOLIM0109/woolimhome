import type { SupabaseClient } from "@supabase/supabase-js";
import tree from "./field-tree.json" with { type: "json" };
import { fieldMappingInputHash, type FieldMapping, type FieldPhrase, type FieldSubject } from "./field-mapping.ts";

/**
 * 분야 축을 트리 코드로 가린다 (2026-12-28, 2단계: 판정 반영).
 *
 * 1단계(12-25)에서 공고와 회사의 분야 문구를 트리 코드로 옮겨 `openchat_field_mappings` 에 저장했다.
 * 여기서는 그 코드끼리 맞댄다. 낱말끼리 맞대던 예전 방식은 '디자인' 한 낱말로 소공인 센터가 걸리고,
 * '해양자원' 이 '양자' 에 걸렸다. 12-25 고객사별 비교표(9곳 × 504건)로 대표님 검수를 거친 규칙이다.
 *
 * 규칙 (비교표 `compare.py` 와 같다, 2026-12-29 고침)
 *   - 일치: 회사의 산업 잎(업종·아이템 분야) 과 공고의 산업 잎(분야 칸·업종 칸)이 하나라도 겹친다.
 *   - 제외: 아래가 **모두** 맞을 때.
 *       · 공고가 분야를 자격으로 걸었다 (support_field_required = true, 근거 있음, 분야 칸 전부 근거 있음)
 *       · 회사에 옮겨진 분야(잎 또는 뿌리)가 있고, 공고 분야와 **하나도 겹치지 않는다**
 *       · 어느 쪽 뿌리(넓은 말)도 상대 잎을 품지 않고, 같은 뿌리를 함께 갖지도 않는다
 *       · 분야 칸에 '기타…' 로 시작하는 문구가 없다 (기타는 열린 칸이다)
 *     12-28 첫 규칙은 공고 잎이 **전부** 회사의 '안 하는 분야' 일 때만 뺐다. 안 하는 분야는 대여섯 개뿐이라
 *     양자·백신·자동차부품처럼 거기 안 적힌 분야가 다 통과했다 (12-29 비교표, 대표님 검수에서 걸림).
 *   - 확인 필요: 그 밖에 겹치지 않는 경우.
 *   - 공고에 산업 잎도 뿌리도 없으면 null — 분야로 가리지 않는다. 옮기기가 '업종이 아니다' 라고 본
 *     문구다 (외국인력 E-7 직종 목록, 지원내용만 적힌 칸). 낱말 맞대기로 돌리면 '하드웨어' 같은 낱말로 다시 틀리게 걸린다.
 *
 * 옮긴 값이 **지금 문구와 같을 때만** 쓴다 (input_hash 로 가린다). 옮기기는 평일 10시대에 돌고
 * 판정은 8~10시에 돌아서, 새 공고는 다음 날부터 이 규칙을 탄다. 그 전에는 예전 낱말 맞대기를 쓴다.
 */

type Leaf = { id: string; name: string };
type Root = { id: string; name: string; leaves: Leaf[] };
const NAMES = new Map<string, string>();
for (const branch of tree.branches as unknown as Array<{ roots: Root[] }>) {
  for (const root of branch.roots) {
    NAMES.set(root.id, root.name);
    for (const leaf of root.leaves) NAMES.set(leaf.id, leaf.name);
  }
}
export function fieldCodeName(code: string) { return NAMES.get(code) ?? code; }

function texts(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim() !== "") : [];
}

/** 공고 하나를 옮길 때 넘기는 것. 옮기기 단계와 판정이 **같은 것**을 만들어야 hash 가 맞는다. */
export function programFieldSubject(id: string, title: string | null,
  requirements: { support_fields?: unknown; industries_included?: unknown } | null | undefined): FieldSubject {
  const phrases: FieldPhrase[] = [
    ...texts(requirements?.support_fields).map((text) => ({ text, source: "support_fields" as const })),
    ...texts(requirements?.industries_included).map((text) => ({ text, source: "industries_included" as const })),
  ];
  return { key: id, kind: "program", title, phrases };
}

/** 회사(자사·고객사 사업자) 하나를 옮길 때 넘기는 것. */
export function companyFieldSubject(profile: {
  targetId: string; industries?: readonly string[] | null; itemFields?: readonly string[] | null;
  itemNotFields?: readonly string[] | null;
}): FieldSubject {
  return { key: String(profile.targetId ?? ""), kind: "company", title: null, phrases: [
    ...texts(profile.industries).map((text) => ({ text, source: "industries" as const })),
    ...texts(profile.itemFields).map((text) => ({ text, source: "item_fields" as const })),
    ...texts(profile.itemNotFields).map((text) => ({ text, source: "item_not_fields" as const })),
  ] };
}

export type StoredFieldMapping = { input_hash: string; mapping: FieldMapping };
/** `kind:id` → 옮긴 결과. 옮기다 실패한 줄은 담지 않는다. */
export type FieldMappingStore = ReadonlyMap<string, StoredFieldMapping>;

/** 저장된 결과가 지금 문구로 옮긴 것일 때만 돌려준다. 문구가 바뀌었으면 null — 예전 방식으로 가린다. */
export function currentFieldMapping(store: FieldMappingStore | null | undefined, kind: "program" | "self" | "customer",
  subject: FieldSubject): FieldMapping | null {
  if (!store || !subject.key) return null;
  const stored = store.get(`${kind}:${subject.key}`);
  if (!stored || stored.input_hash !== fieldMappingInputHash(subject)) return null;
  return Array.isArray(stored.mapping?.phrases) ? stored.mapping : null;
}

export type FieldVerdict =
  | { kind: "hit"; codes: string[] }
  | { kind: "excluded"; codes: string[] }
  | { kind: "check"; codes: string[] }
  | { kind: "no_company_fields"; codes: string[] };

const under = (roots: ReadonlySet<string>, leaves: Iterable<string>) =>
  [...leaves].some((leaf) => roots.has(leaf.split(".")[0]));

/**
 * 공고와 회사의 옮긴 결과를 맞댄다. 공고에 산업 잎도 뿌리도 없으면 null (분야로 가리지 않는다).
 * `required` 는 '공고가 분야를 자격으로 걸었고 근거가 있다' 이다 — matching.ts 가 가린다.
 */
export function fieldVerdict(program: FieldMapping, company: FieldMapping, required: boolean): FieldVerdict | null {
  const support = new Set<string>(), included = new Set<string>(), programRoots = new Set<string>();
  let openEnded = false;
  for (const phrase of program.phrases) {
    if (phrase.source === "support_fields") {
      phrase.industry.forEach((code) => support.add(code));
      if (phrase.text.trim().startsWith("기타")) openEnded = true;
    } else phrase.industry.forEach((code) => included.add(code));
    phrase.roots.forEach((code) => programRoots.add(code));
  }
  const programLeaves = new Set([...support, ...included]);
  if (!programLeaves.size && !programRoots.size) return null;
  const ours = new Set<string>(), ourRoots = new Set<string>(), notOurs = new Set<string>();
  for (const phrase of company.phrases) {
    if (phrase.source === "item_not_fields") phrase.industry.forEach((code) => notOurs.add(code));
    else {
      phrase.industry.forEach((code) => ours.add(code));
      phrase.roots.forEach((code) => ourRoots.add(code));
    }
  }
  const hit = [...ours].filter((code) => programLeaves.has(code)).sort();
  if (hit.length) return { kind: "hit", codes: hit };
  const wide = under(programRoots, ours) || under(ourRoots, programLeaves)
    || [...programRoots].some((root) => ourRoots.has(root));
  const codes = (programLeaves.size ? [...programLeaves] : [...programRoots]).sort();
  const companyKnown = ours.size > 0 || ourRoots.size > 0;
  if (required && !wide && !openEnded) {
    if (companyKnown) return { kind: "excluded", codes };
    // 회사가 하는 분야는 안 옮겨졌지만 공고 분야가 전부 '안 하는 분야' 면 뺀다 (12-28 규칙 그대로).
    if (support.size && [...support].every((code) => notOurs.has(code))) return { kind: "excluded", codes: [...support].sort() };
  }
  return companyKnown ? { kind: "check", codes } : { kind: "no_company_fields", codes };
}

const PAGE = 1000;
/**
 * 옮긴 결과를 모두 읽는다 (판정 한 번에 한 번). 공고 60일 창이라 수천 줄을 넘지 않는다.
 * 읽기에 실패하면 던진다 — 부르는 쪽이 '예전 방식으로 판정' 으로 받는다.
 */
export async function loadFieldMappingStore(admin: Pick<SupabaseClient, "from">): Promise<FieldMappingStore> {
  const out = new Map<string, StoredFieldMapping>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin.from("openchat_field_mappings")
      .select("subject_kind,subject_id,input_hash,mapping").eq("status", "mapped")
      .order("subject_kind").order("subject_id").range(from, from + PAGE - 1);
    if (error) throw new Error("옮긴 분야 조회 실패");
    const rows = (data ?? []) as Array<{ subject_kind: string; subject_id: string; input_hash: string; mapping: FieldMapping }>;
    for (const row of rows) out.set(`${row.subject_kind}:${row.subject_id}`, { input_hash: row.input_hash, mapping: row.mapping });
    if (rows.length < PAGE) return out;
  }
}

/** 판정에 넘길 꾸러미. 회사 것은 미리 한 번만 가린다. */
export function fieldMappingsForRun(store: FieldMappingStore | null, profiles: ReadonlyArray<{
  targetKind: string; targetId: string; industries?: readonly string[] | null;
  itemFields?: readonly string[] | null; itemNotFields?: readonly string[] | null;
}>) {
  const companies = new Map<string, FieldMapping | null>();
  for (const profile of profiles) {
    const kind = profile.targetKind === "self" ? "self" : "customer";
    companies.set(`${kind}:${profile.targetId}`, currentFieldMapping(store, kind, companyFieldSubject(profile)));
  }
  return (programId: string, title: string | null,
    requirements: { support_fields?: unknown; industries_included?: unknown } | null | undefined) => {
    if (!store) return null;
    const program = currentFieldMapping(store, "program", programFieldSubject(programId, title, requirements));
    if (!program) return null;
    return {
      program,
      company: (profile: { targetKind: string; targetId: string }) =>
        companies.get(`${profile.targetKind === "self" ? "self" : "customer"}:${profile.targetId}`) ?? null,
    };
  };
}
