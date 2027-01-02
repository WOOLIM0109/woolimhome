"use client";

import { useState } from "react";
import { Check, X } from "lucide-react";
import { changedFields, formToProfile, profileToForm } from "@/lib/program-review/profile-form";
import CompanyProfileFields from "./CompanyProfileFields";
import { Notice, button, readJson } from "./ProgramReviewOperations";

/** 셀라벤토·울림컴퍼니의 요건을 화면에서 바로 고칩니다. 바뀐 칸만 보냅니다. */
export default function SelfProfileEditor({ profile, onSaved, onClose }: {
  profile: { id: string; name: string; version: number; profile: Record<string, unknown> };
  onSaved: () => void; onClose: () => void;
}) {
  // 고치기 시작할 때의 값과 버전. 그 사이 다른 사람이 고쳤으면 서버가 거절합니다.
  const [start] = useState(profile);
  const [form, setForm] = useState(() => profileToForm(start.profile));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    const result = formToProfile(form, start.profile);
    if ("error" in result) { setError(result.error); return; }
    const patch = changedFields(start.profile, result.profile);
    if (!Object.keys(patch).length) { setError("바뀐 칸이 없습니다."); return; }
    setBusy(true); setError("");
    try {
      await readJson("/api/admin/program-review/profiles", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(25_000),
        body: JSON.stringify({ profile_id: start.id, expected_version: start.version, patch }),
      });
      onSaved();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "저장하지 못했습니다.");
    } finally { setBusy(false); }
  }

  return <form className="mt-4 space-y-3 rounded-xl border border-orange-200 bg-orange-50/40 p-4"
    onSubmit={(event) => { event.preventDefault(); void save(); }}>
    <p className="text-sm font-bold">{start.name} 요건 고치기</p>
    <p className="text-xs leading-6 text-stone-600">모르는 칸은 <strong>비워 두세요.</strong> 비우면 &lsquo;모른다&rsquo;로 남습니다.</p>
    <CompanyProfileFields form={form} setForm={setForm} />
    {error ? <Notice error>{error}</Notice> : null}
    <div className="flex flex-wrap gap-2">
      <button type="submit" className={`${button} border-orange-300 bg-white`} disabled={busy}>
        <Check size={15} aria-hidden="true" />{busy ? "저장 중" : "저장"}</button>
      <button type="button" className={button} onClick={onClose} disabled={busy}><X size={15} aria-hidden="true" />취소</button>
    </div>
  </form>;
}
