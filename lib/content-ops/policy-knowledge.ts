import { createAdminClient } from "@/lib/supabase/admin";
import { parsePolicyChanges } from "@/lib/planner/knowledge";
import { POLICY_STATUS_LABELS } from "@/lib/planner/labels";
import type { WritingPlan } from "./category-writing";

/** 지식파일에서 이 글에 넘기는 최대 글자 수. 전부 넘기면 비용만 들고 모델이 엉뚱한 사업을 섞습니다. */
const FACT_EXCERPT_LIMIT = 5_000;

/*
 * 검색어로만 고릅니다. 예전에는 제목 낱말까지 넣어 「사업계획서 작성법」 글에
 * 창업 예산 숫자가 딸려 들어갔습니다(2026-12-22 시험 글). 독자가 물은 것과
 * 상관없는 숫자는 글을 흐리고, 틀리면 책임만 늘어납니다.
 */
export function searchTerms(plan: Pick<WritingPlan, "keyword">) {
  const keyword = (plan.keyword || "").replace(/\s/g, "");
  return keyword.length >= 2 ? [keyword] : [];
}

/**
 * 검색어가 속한 사업의 정식 이름. 소식지에는 정식 이름만 적혀 있습니다.
 *
 * 「청년창업자금대출」로 쓴 칼럼이 「청년전용창업자금」 자료를 못 찾아 지난해 한도를 썼습니다
 * (2026-12-27). 「정책자금」처럼 넓은 묶음 이름은 상관없는 문단까지 끌어오므로 쓰지 않습니다.
 */
export function programName(row: { category?: string | null; topic?: string | null } | null | undefined) {
  const topic = (row?.topic || "").replace(/\s/g, "");
  return ["공고 소식", "정책자금"].includes(row?.category || "") && topic.length >= 5 ? topic : null;
}

/** 제도 변화 중 이 검색어를 직접 다루는 것만 고릅니다. */
export function relevantChanges<T extends { title: string; detail: string; suggestion?: { keyword: string } }>(
  changes: T[],
  terms: string[],
) {
  if (!terms.length) return [];
  return changes.filter((item) => {
    const flat = `${item.title}${item.detail}${item.suggestion?.keyword || ""}`.replace(/\s/g, "");
    const suggested = (item.suggestion?.keyword || "").replace(/\s/g, "");
    return terms.some((term) => flat.includes(term) || (suggested.length >= 2 && term.includes(suggested)));
  });
}

/** 검색어가 나오는 문단만 골라 냅니다. */
export function factExcerpt(body: string, terms: string[], limit = FACT_EXCERPT_LIMIT) {
  if (!terms.length) return "";
  const blocks = body.split(/\n{2,}/);
  const picked: string[] = [];
  let size = 0;
  for (const block of blocks) {
    const flat = block.replace(/\s/g, "");
    if (!terms.some((term) => flat.includes(term))) continue;
    if (size + block.length > limit) break;
    picked.push(block.trim());
    size += block.length;
  }
  return picked.join("\n\n");
}

/**
 * 정책 소식지에서 이 글에 맞는 사실을 꺼내 넘깁니다.
 *
 * 확인 정도를 꼭 같이 넘깁니다. 보도만 나온 예산을 확정처럼 쓰면 읽은 사람이
 * 엉뚱한 사업을 준비합니다. 컨설팅 블로그와 홈페이지 칼럼에 씁니다.
 */
export async function policyKnowledgePrompt(plan: Pick<WritingPlan, "keyword">) {
  const db = createAdminClient();
  const terms = searchTerms(plan);
  const [{ data, error }, group] = await Promise.all([
    db.from("content_knowledge_documents")
      .select("kind,as_of,body")
      .in("kind", ["policy_facts", "policy_changes"]),
    terms.length
      ? db.from("content_keywords").select("category,topic").eq("channel", "naver_consulting").eq("keyword", terms[0]).maybeSingle()
      : { data: null },
  ]);
  const program = programName(group.data);
  if (program && !terms.includes(program)) terms.push(program);
  if (error || !data?.length) return "";
  const facts = data.find((row) => row.kind === "policy_facts");
  const changesRow = data.find((row) => row.kind === "policy_changes");
  const changes = relevantChanges(changesRow ? parsePolicyChanges(changesRow.body) || [] : [], terms);
  const excerpt = facts ? factExcerpt(facts.body, terms) : "";
  if (!excerpt && !changes.length) return "";
  return `
[울림 정책 소식지 자료 — 확인 정도를 지켜서 쓴다]
- 「확정」은 사실로 쓰되 기준일을 함께 적는다(예: 2026년 12월 22일 기준).
- 「보도 기준」은 「보도에 따르면」처럼 확정이 아님을 밝히고 쓴다.
- 「미확인」은 본문에 쓰지 않는다.
- 이 자료에 없는 금액·마감·자격은 조사 결과에서 확인된 것만 쓴다.
- 독자의 질문에 답하는 데 필요할 때만 쓴다. 예산 규모 같은 숫자를 분위기를 띄우려고 끼워 넣지 않는다.
${changes.length ? `제도 변화 (${changesRow?.as_of} 기준):\n${changes.map((item) => `- [${POLICY_STATUS_LABELS[item.status]}] ${item.title}: ${item.detail} / 쓰는 법: ${item.writing}`).join("\n")}` : ""}
${excerpt ? `지식파일 발췌 (${facts?.as_of} 기준, 안의 표기가 확인 정도다):\n${excerpt}` : ""}`;
}
