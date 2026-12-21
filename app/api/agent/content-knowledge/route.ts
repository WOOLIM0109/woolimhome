import { contentAdmin } from "@/lib/content-ops/data";
import { KNOWLEDGE_KINDS, parsePolicyChanges, type KnowledgeKind } from "@/lib/planner/knowledge";
import { ProgramApiError, agentError, agentJson, readAgentJson } from "@/lib/program-review/agent-auth";
import { authorizeReportAgent } from "@/lib/report-agent-auth";

export const dynamic = "force-dynamic";

/** 대표 PC의 소식지 자료를 받습니다. 이 자격으로는 이 경로에 쓰는 것만 됩니다. */
export async function POST(request: Request) {
  try {
    // 값이 없을 때 기본값(GEO_REPORT_TOKEN)으로 넘어가지 않게 빈 문자열을 줍니다.
    if (!authorizeReportAgent(request, process.env.CONTENT_KNOWLEDGE_TOKEN ?? "")) {
      throw new ProgramApiError(401, "UNAUTHORIZED");
    }
    const input = await readAgentJson(request);
    const kind = input.kind as KnowledgeKind;
    const asOf = input.asOf;
    const body = input.body;
    if (!KNOWLEDGE_KINDS.includes(kind) || typeof asOf !== "string" || !/^20\d{2}-\d{2}-\d{2}$/.test(asOf)
      || Number.isNaN(Date.parse(`${asOf}T00:00:00Z`)) || typeof body !== "string" || !body.trim() || body.length > 60_000
      || (kind === "policy_changes" && !parsePolicyChanges(body))) {
      throw new ProgramApiError(400, "INVALID_BODY");
    }
    const db = contentAdmin();
    const current = await db.from("content_knowledge_documents").select("as_of").eq("kind", kind).maybeSingle();
    if (current.error) throw new Error(current.error.message);
    // 옛 파일이 새 자료를 덮어쓰면 글이 지난 제도로 되돌아갑니다.
    if (current.data && current.data.as_of > asOf) throw new ProgramApiError(409, "OLDER_THAN_STORED");
    const { error } = await db.from("content_knowledge_documents")
      .upsert({ kind, as_of: asOf, body, uploaded_at: new Date().toISOString() });
    if (error) throw new Error(error.message);
    return agentJson({ ok: true, kind, asOf });
  } catch (error) {
    return agentError(error);
  }
}
