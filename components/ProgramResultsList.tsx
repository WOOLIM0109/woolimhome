"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import type { ProgramResultCompany, ProgramResultItem } from "@/lib/program-results/public-results";

type Props = {
  companies: ProgramResultCompany[];
  others: ProgramResultItem[];
  rowsPerCompany?: number;
  updatedAt?: string | null;
  footnote?: string;
};

/**
 * 이름 대신 업종을 앞에 세웁니다.
 *
 * 「W사」만 적으면 누구 실적인지도, 어떤 회사인지도 안 보여서 숫자만 떠
 * 있습니다. 「데이터·AI 기업」이라고 적으면 이름을 밝히지 않고도 어떤 회사의
 * 실적인지 읽힙니다. 머리글자는 같은 업종이 여럿일 때 구분하는 꼬리표로
 * 내립니다. 업종을 아직 안 적은 회사만 머리글자가 제목이 됩니다.
 */
function heading(company: ProgramResultCompany): { title: string; sub: string } {
  const tail = [company.label, company.region].filter(Boolean).join(" · ");
  if (!company.industry) return { title: company.label, sub: company.region ?? "" };
  return { title: `${company.industry} 기업`, sub: tail };
}

function Row({ item }: { item: ProgramResultItem }) {
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-[var(--line)] py-3 first:border-t-0">
      <span className="flex min-w-0 items-baseline gap-2">
        <span className="shrink-0 text-[14px] font-bold text-[#777777]">{item.year}</span>
        <span className="text-base lg:text-[17px] leading-7 text-[#333333]">{item.programName}</span>
      </span>
      <span className="flex shrink-0 items-baseline gap-3">
        <span className="rounded-full bg-[#f6f6f4] px-2.5 py-0.5 text-[13px] font-bold text-[#eb6826]">{item.result}</span>
        {item.amountText ? (
          <span className="text-base lg:text-[17px] font-bold text-[#333333]">{item.amountText}</span>
        ) : null}
      </span>
    </li>
  );
}

function CompanyCard({ company, rowsPerCompany }: { company: ProgramResultCompany; rowsPerCompany: number }) {
  const [open, setOpen] = useState(false);
  const { title, sub } = heading(company);
  const shown = open ? company.items : company.items.slice(0, rowsPerCompany);
  const hidden = Math.max(0, company.items.length - rowsPerCompany);

  return (
    <article className="border border-[var(--line)] bg-white p-6">
      <header className="flex items-baseline justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-xl font-bold text-[#171717]">{title}</h3>
          {sub ? <p className="mt-1 text-[14px] text-[var(--muted)]">{sub}</p> : null}
        </div>
        <p className="shrink-0 text-[14px] font-bold text-[#777777]">{company.total}건</p>
      </header>

      <ul className="mt-5">
        {shown.map((item) => (
          <Row key={`${item.year}-${item.programName}`} item={item} />
        ))}
      </ul>

      {hidden > 0 ? (
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          className="mt-4 flex w-full items-center justify-center gap-2 border-t border-[var(--line)] pt-4 text-base lg:text-[17px] font-bold text-[#eb6826]"
        >
          {open ? "접기" : `같은 기업 추가 선정 ${hidden}건`}
          <ChevronDown size={17} aria-hidden="true" className={open ? "rotate-180 transition" : "transition"} />
        </button>
      ) : null}
    </article>
  );
}

export default function ProgramResultsList({ companies, others, rowsPerCompany = 3, updatedAt, footnote }: Props) {
  if (!companies.length && !others.length) return null;

  return (
    <div className="mt-10">
      <div className="grid gap-5 md:grid-cols-2">
        {companies.map((company) => (
          <CompanyCard key={company.label} company={company} rowsPerCompany={rowsPerCompany} />
        ))}
      </div>

      {others.length ? (
        <section className="mt-5 border border-[var(--line)] bg-white p-6">
          <h3 className="text-xl font-bold text-[#171717]">그 밖의 성과</h3>
          <ul className="mt-5">
            {others.map((item) => (
              <Row key={`${item.year}-${item.programName}`} item={item} />
            ))}
          </ul>
        </section>
      ) : null}

      <p className="mt-8 text-center text-base lg:text-[17px] leading-7 text-[var(--muted)]">
        {footnote ?? "기업 보호를 위해 고객사명은 영문 머리글자로 표기합니다."}
        {updatedAt ? ` · ${new Date(updatedAt).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" })} 기준` : ""}
      </p>
    </div>
  );
}
