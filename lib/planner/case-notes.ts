import { contentAdmin } from "@/lib/content-ops/data";
import { type CaseMaterial, caseNoteProblem, validNoteRef } from "@/lib/content-ops/case-note";

export class CaseNoteError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export async function loadCaseNotes(refs: string[]) {
  const keys = [...new Set(refs.filter(validNoteRef))].slice(0, 120);
  const notes: Record<string, string> = {};
  if (!keys.length) return notes;
  const { data, error } = await contentAdmin().from("content_case_notes").select("ref,note").in("ref", keys);
  if (error) throw new Error(error.message);
  for (const row of data || []) if (row.note) notes[row.ref as string] = row.note as string;
  return notes;
}

/**
 * 글을 쓸 때 넣을 재료. 직원 메모와, 올린 이미지에서 읽은 내용입니다.
 * 못 불러와도 글은 씁니다. 재료 없이 지금처럼 쓰게 됩니다.
 */
export async function loadCaseMaterial(ref: string | null | undefined): Promise<CaseMaterial | null> {
  if (!validNoteRef(ref)) return null;
  try {
    const [notes, images] = await Promise.all([
      loadCaseNotes([ref]),
      contentAdmin().from("content_plan_images").select("reading").eq("topic_id", ref).order("created_at"),
    ]);
    if (images.error) throw new Error(images.error.message);
    const readings = (images.data || []).flatMap((row) => (row.reading ? [row.reading as string] : []));
    return notes[ref] || readings.length ? { note: notes[ref] || "", readings } : null;
  } catch (error) {
    console.error("[사례 메모]", error instanceof Error ? error.message : error);
    return null;
  }
}

/** 비워서 저장하면 메모가 없는 것과 같습니다. */
export async function saveCaseNote(ref: unknown, value: unknown, actor: string) {
  if (!validNoteRef(ref)) throw new CaseNoteError("어느 글의 메모인지 알아볼 수 없습니다.");
  if (typeof value !== "string") throw new CaseNoteError("메모를 확인해 주세요.");
  const note = value.trim();
  const problem = caseNoteProblem(note);
  if (problem) throw new CaseNoteError(problem);
  const { error } = await contentAdmin().from("content_case_notes").upsert({
    ref, note, updated_by: actor, updated_at: new Date().toISOString(),
  }, { onConflict: "ref" });
  if (error) throw new Error(error.message);
  return note;
}
