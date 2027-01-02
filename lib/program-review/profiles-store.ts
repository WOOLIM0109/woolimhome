import type { SupabaseClient } from "@supabase/supabase-js";
import { ProgramApiError } from "./agent-auth.ts";
import { isCompanyColumn, parseCompanyColumn } from "./company-columns.ts";

export const SELF_PROFILE_IDS = ["woolim-company", "cellavento"] as const;
export const PROFILE_FIELDS = ["region", "founded_on", "business_type", "industries", "employees", "revenue_krw", "revenue_band",
  "certifications", "certifications_complete", "has_support_history", "notes",
  // 분야 축. 저장소(valid_openchat_self_profile_patch)와 고객사 쪽(customer-profiles.ts)은 11-03 부터
  // 이 두 칸을 받는데 여기만 빠져 있어서, 자사 프로필은 아이템 분야를 적을 길이 없었다.
  //   item_fields     : 무엇을 만들고 파는지
  //   item_not_fields : 확실히 아닌 분야. 애매하면 비운다
  "item_fields", "item_not_fields",
  // 회사 칸 6개 (`company-columns.ts`).
  "rep_youth", "prior_benefits", "make_types", "export_usd", "unwanted_support", "product_summary"] as const;
export type ApprovedSelfProfile = { id: string; name: string; aliases: string[]; profile: Record<string, unknown>; version: number; updated_at: string };

export function profileKey(value: string) {
  if (!(SELF_PROFILE_IDS as readonly string[]).includes(value)) throw new ProgramApiError(404, "PROFILE_NOT_FOUND");
  return value;
}
export function strictKeys(value: Record<string, unknown>, keys: readonly string[]) {
  if (Object.keys(value).some(key => !keys.includes(key))) throw new ProgramApiError(400, "UNKNOWN_FIELD");
}
export function boundedText(value: unknown, maximum: number, nullable = false): string | null {
  if (nullable && value === null) return null;
  if (typeof value !== "string" || !value.trim() || value.length > maximum || value.includes("\u0000")) throw new ProgramApiError(400, "INVALID_FIELD");
  return value.trim();
}
export function stringList(value: unknown, maximum = 100, itemLength = 1000): string[] {
  if (!Array.isArray(value) || value.length > maximum) throw new ProgramApiError(400, "INVALID_FIELD");
  return value.map(item => boundedText(item, itemLength) as string);
}
export function validateProfilePatch(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value) || !Object.keys(value).length) throw new ProgramApiError(400, "INVALID_PATCH");
  const patch = value as Record<string, unknown>; strictKeys(patch, PROFILE_FIELDS);
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(patch)) {
    if (["certifications_complete", "has_support_history"].includes(key)) {
      if (typeof item !== "boolean") throw new ProgramApiError(400, "INVALID_FIELD");
      result[key] = item;
    } else if (item === null) result[key] = null;
    else if (isCompanyColumn(key)) {
      const parsed = parseCompanyColumn(key, item);
      if (!parsed.ok) throw new ProgramApiError(400, "INVALID_FIELD");
      result[key] = parsed.value;
    }
    else if (["industries", "certifications", "item_fields", "item_not_fields"].includes(key)) result[key] = stringList(item, 100, 200);
    else if (["employees", "revenue_krw"].includes(key)) {
      if (typeof item !== "number" || !Number.isSafeInteger(item) || item < 0) throw new ProgramApiError(400, "INVALID_FIELD");
      result[key] = item;
    } else if (key === "founded_on") {
      if (typeof item !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(item)
        || !Number.isFinite(Date.parse(item)) || new Date(item).toISOString().slice(0, 10) !== item) throw new ProgramApiError(400, "INVALID_FIELD");
      result[key] = item;
    } else result[key] = boundedText(item, key === "notes" ? 4000 : 200);
  }
  return result;
}

export async function readApprovedSelfProfiles(admin: SupabaseClient): Promise<ApprovedSelfProfile[]> {
  const { data, error } = await admin.from("openchat_program_self_profiles")
    .select("id,name,aliases,profile,version,updated_at").in("id", [...SELF_PROFILE_IDS]).order("id");
  if (error || !data || data.length !== 2) throw new ProgramApiError(503, "PROFILES_UNAVAILABLE");
  return data.map(row => ({ id: row.id, name: row.name, aliases: row.aliases,
    profile: Object.fromEntries(PROFILE_FIELDS.map(key => [key, row.profile?.[key] ?? null])), version: row.version, updated_at: row.updated_at }));
}

/** Called only after cookie administrator authentication by the admin route. */
export async function applySelfProfileProposal(admin: SupabaseClient, proposalId: string, expectedVersion: number, actor: string, approve: boolean) {
  const { data, error } = await admin.rpc("apply_openchat_program_profile_proposal", {
    p_proposal_id: proposalId, p_expected_version: expectedVersion, p_actor: actor, p_approve: approve,
  });
  if (error) throw new ProgramApiError(error.code === "40001" || error.code === "P0001" ? 409 : 500, "PROPOSAL_CONFLICT");
  return data;
}

/**
 * 관리자가 자사 요건을 화면에서 직접 고친다. 제안을 적고 바로 승인하는 길이라, 버전 확인·이력·재매칭이
 * AI 제안과 똑같이 돈다. 그 사이 누가 먼저 고쳤으면 409 로 거절하고 제안은 반려로 닫는다.
 * 쿠키 관리자 확인을 마친 경로에서만 부른다.
 */
export async function saveSelfProfile(admin: SupabaseClient, body: Record<string, unknown> | undefined, actor: string) {
  if (!body) throw new ProgramApiError(400, "INVALID_PROFILE");
  strictKeys(body, ["profile_id", "expected_version", "patch"]);
  if (typeof body.profile_id !== "string") throw new ProgramApiError(400, "INVALID_PROFILE");
  const id = profileKey(body.profile_id), version = body.expected_version;
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) throw new ProgramApiError(400, "INVALID_VERSION");
  const patch = validateProfilePatch(body.patch), by = actor.slice(0, 200) || "admin";
  const current = (await readApprovedSelfProfiles(admin)).find(row => row.id === id);
  if (current?.version !== version) throw new ProgramApiError(409, "PROFILE_VERSION_CONFLICT");
  const { data, error } = await admin.from("openchat_program_profile_proposals")
    .insert({ profile_id: id, base_version: version, patch, reason: "관리자가 화면에서 직접 수정", status: "pending", submitted_by: by })
    .select("id").single();
  if (error || !data) throw new ProgramApiError(503, "DATA_UNAVAILABLE");
  try {
    return { proposal: await applySelfProfileProposal(admin, String(data.id), version, by, true) };
  } catch (failure) {
    // 승인 대기 목록에 남지 않게 닫는다. 이것까지 실패하면 목록에 보이니 사람이 반려하면 된다.
    await applySelfProfileProposal(admin, String(data.id), version, by, false).catch(() => {});
    throw failure;
  }
}
