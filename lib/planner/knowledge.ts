import type { PolicyChange } from "./types.ts";

export const KNOWLEDGE_KINDS = ["policy_facts", "policy_flow", "policy_changes"] as const;
export type KnowledgeKind = (typeof KNOWLEDGE_KINDS)[number];

const STATUSES = new Set<unknown>(["confirmed", "reported", "unknown"]);

function line(value: unknown, maximum: number) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maximum ? value.trim() : null;
}

/**
 * 소식지가 보낸 제도 변화를 읽습니다. 하나라도 모양이 틀리면 전부 받지 않습니다.
 *
 * 확인 정도가 빠진 항목을 조용히 넘기면 「보도 기준」이 확정처럼 글에 들어갑니다.
 */
export function parsePolicyChanges(raw: string): PolicyChange[] | null {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return null; }
  if (!Array.isArray(value) || value.length > 20) return null;
  const changes: PolicyChange[] = [];
  for (const item of value as Record<string, unknown>[]) {
    if (!item || typeof item !== "object") return null;
    const id = line(item.id, 60);
    const title = line(item.title, 120);
    const detail = line(item.detail, 600);
    const writing = line(item.writing, 400);
    if (!id || !/^[a-z0-9-]+$/.test(id) || changes.some((change) => change.id === id)) return null;
    if (!title || !detail || !writing || !STATUSES.has(item.status)) return null;
    const change: PolicyChange = { id, title, detail, writing, status: item.status as PolicyChange["status"] };
    if (item.suggestion !== undefined) {
      const source = item.suggestion as Record<string, unknown> | null;
      const keyword = line(source?.keyword, 60);
      const suggested = line(source?.title, 200);
      const reason = line(source?.reason, 300);
      if (!keyword || !suggested || !reason) return null;
      change.suggestion = { keyword, title: suggested, reason };
    }
    changes.push(change);
  }
  return changes;
}
