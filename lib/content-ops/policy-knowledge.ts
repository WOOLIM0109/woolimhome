import { createAdminClient } from "@/lib/supabase/admin";
import { parsePolicyChanges } from "@/lib/planner/knowledge";
import { POLICY_STATUS_LABELS } from "@/lib/planner/labels";
import type { WritingPlan } from "./category-writing";

/** 지식파일에서 이 글에 넘기는 최대 글자 수. 전부 넘기면 비용만 들고 모델이 엉뚱한 사업을 섞습니다. */
const FACT_EXCERPT_LIMIT = 5_000;

function searchTerms(plan: WritingPlan) {
  const raw = [plan.keyword, ...(plan.title || "").split(/[\s,·]+/)]
    .filter((value): value is string => Boolean(value))
    .map((value) => value.replace(/\s/g, ""))
    .filter((value) => value.length >= 3);
  return [...new Set(raw)];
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
 * 엉뚱한 사업을 준비합니다. 컨설팅 블로그에만 씁니다.
 */
export async function policyKnowledgePrompt(plan: WritingPlan) {
  const { data, error } = await createAdminClient()
    .from("content_knowledge_documents")
    .select("kind,as_of,body")
    .in("kind", ["policy_facts", "policy_changes"]);
  if (error || !data?.length) return "";
  const facts = data.find((row) => row.kind === "policy_facts");
  const changesRow = data.find((row) => row.kind === "policy_changes");
  const changes = changesRow ? parsePolicyChanges(changesRow.body) || [] : [];
  const excerpt = facts ? factExcerpt(facts.body, searchTerms(plan)) : "";
  if (!excerpt && !changes.length) return "";
  return `
[울림 정책 소식지 자료 — 확인 정도를 지켜서 쓴다]
- 「확정」은 사실로 쓰되 기준일을 함께 적는다(예: 2026년 12월 22일 기준).
- 「보도 기준」은 「보도에 따르면」처럼 확정이 아님을 밝히고 쓴다.
- 「미확인」은 본문에 쓰지 않는다.
- 이 자료에 없는 금액·마감·자격은 조사 결과에서 확인된 것만 쓴다.
${changes.length ? `제도 변화 (${changesRow?.as_of} 기준):\n${changes.map((item) => `- [${POLICY_STATUS_LABELS[item.status]}] ${item.title}: ${item.detail} / 쓰는 법: ${item.writing}`).join("\n")}` : ""}
${excerpt ? `지식파일 발췌 (${facts?.as_of} 기준, 안의 표기가 확인 정도다):\n${excerpt}` : ""}`;
}
