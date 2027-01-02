"use client";

import type { Dispatch, SetStateAction } from "react";
import { MAKE_TYPES, REP_YOUTH, UNWANTED_SUPPORT } from "@/lib/program-review/company-columns";
import { PROFILE_TEXT_FIELDS, YOUTH_LABELS, type BenefitForm, type ProfileForm } from "@/lib/program-review/profile-form";

/** 회사 요건 입력칸. 고객사 화면과 자사 화면이 같이 씁니다. */
const input = "mt-1 min-h-10 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm";
const caption = "text-xs font-semibold text-stone-600";
const small = "min-h-9 rounded-lg border border-stone-200 bg-white px-3 text-xs font-semibold hover:border-orange-300";

function Choices({ title, hint, options, value, onChange }: {
  title: string; hint: string; options: readonly string[]; value: string[]; onChange: (next: string[]) => void;
}) {
  return <fieldset>
    <legend className={caption}>{title} <span className="font-normal text-stone-500">{hint}</span></legend>
    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-2 text-sm">{options.map((option) => <label key={option} className="flex items-center gap-1.5">
      <input type="checkbox" checked={value.includes(option)}
        onChange={(event) => onChange(options.filter((item) => item === option ? event.target.checked : value.includes(item)))} />
      {option}</label>)}</div>
  </fieldset>;
}

export default function CompanyProfileFields({ form, setForm }: {
  form: ProfileForm; setForm: Dispatch<SetStateAction<ProfileForm>>;
}) {
  const set = (patch: Partial<ProfileForm>) => setForm((previous) => ({ ...previous, ...patch }));
  const write = (key: string, value: string) => setForm((previous) => ({ ...previous, text: { ...previous.text, [key]: value } }));
  const benefit = (index: number, patch: Partial<BenefitForm>) => setForm((previous) => ({ ...previous,
    benefits: previous.benefits.map((row, at) => at === index ? { ...row, ...patch } : row) }));
  return <>
    <div className="grid gap-3 sm:grid-cols-2">
      {PROFILE_TEXT_FIELDS.map(([key, text, hint]) => <label key={key} className={caption}>{text}
        <input type="text" className={input} placeholder={hint} value={form.text[key] ?? ""}
          onChange={(event) => write(key, event.target.value)} />
      </label>)}
      <label className={caption}>청년 대표 (만 39세 이하)
        <select className={input} value={form.youth} onChange={(event) => set({ youth: event.target.value })}>
          <option value="">모름</option>
          {REP_YOUTH.map((key) => <option key={key} value={key}>{YOUTH_LABELS[key]}</option>)}
        </select>
        <span className="mt-1 block font-normal text-stone-500">해마다 한 번 다시 확인해 주세요. 생년월일은 적지 않습니다.</span>
      </label>
    </div>
    <label className="flex flex-wrap items-center gap-2 text-sm">
      <input type="checkbox" checked={form.certificationsComplete}
        onChange={(event) => set({ certificationsComplete: event.target.checked })} />
      위 인증이 <strong>전부</strong>입니다
      <span className="text-xs text-stone-500">
        (체크해야 &lsquo;필수 인증&rsquo; 공고를 판정합니다. 안 하면 계속 &lsquo;확인 필요&rsquo;로 남습니다)
      </span>
    </label>
    <Choices title="만드는 방식" hint="(여러 개 고를 수 있습니다)" options={MAKE_TYPES} value={form.makeTypes}
      onChange={(makeTypes) => set({ makeTypes })} />
    <Choices title="원하지 않는 지원" hint="(공고의 지원이 전부 여기에 들면 추천에서 뺍니다)" options={UNWANTED_SUPPORT} value={form.unwanted}
      onChange={(unwanted) => set({ unwanted })} />
    <fieldset className="space-y-2">
      <legend className={caption}>받은 지원사업 <span className="font-normal text-stone-500">(공고의 중복 제한과 겹치는지 알려 줍니다)</span></legend>
      {form.benefits.map((row, index) => <div key={index} className="grid gap-2 rounded-xl border border-stone-200 bg-white p-3 sm:grid-cols-2">
        <label className={caption}>사업 이름
          <input type="text" className={input} value={row.name} onChange={(event) => benefit(index, { name: event.target.value })} /></label>
        <label className={caption}>내용
          <input type="text" className={input} value={row.detail} onChange={(event) => benefit(index, { detail: event.target.value })} /></label>
        <label className={caption}>상태
          <select className={input} value={row.status} onChange={(event) => benefit(index, { status: event.target.value as BenefitForm["status"] })}>
            <option value="ongoing">수행 중</option><option value="ended">종료</option></select></label>
        <label className={caption}>{row.status === "ongoing" ? "끝나는 날" : "끝난 날"}
          <input type="text" className={input} placeholder="2028-03-31" value={row.ends_on}
            onChange={(event) => benefit(index, { ends_on: event.target.value })} /></label>
        <button type="button" className={`${small} justify-self-start`}
          onClick={() => set({ benefits: form.benefits.filter((_, at) => at !== index) })}>이 줄 빼기</button>
      </div>)}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={small} disabled={form.benefits.length >= 50}
          onClick={() => set({ benefits: [...form.benefits, { name: "", detail: "", status: "ongoing", ends_on: "" }], noBenefits: false })}>지원사업 추가</button>
        {!form.benefits.length ? <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.noBenefits} onChange={(event) => set({ noBenefits: event.target.checked })} />
          받은 적 없음을 확인했습니다</label> : null}
      </div>
    </fieldset>
    <label className={`block ${caption}`}>제품 설명 <span className="font-normal text-stone-500">(2~3문장. 판정에는 쓰지 않습니다)</span>
      <textarea className="mt-1 w-full rounded-xl border border-stone-200 bg-white p-3 text-sm" rows={3} maxLength={1000}
        value={form.text.product_summary ?? ""} onChange={(event) => write("product_summary", event.target.value)} />
    </label>
    <label className={`block ${caption}`}>메모
      <textarea className="mt-1 w-full rounded-xl border border-stone-200 bg-white p-3 text-sm" rows={2}
        value={form.text.notes ?? ""} onChange={(event) => write("notes", event.target.value)} />
    </label>
  </>;
}
