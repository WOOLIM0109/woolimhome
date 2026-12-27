"use client";

import { useEffect, useState } from "react";
import { CalendarDays, Clock3 } from "lucide-react";
import { columnBrandForWeekday, type ColumnBrand } from "@/lib/columns/brands";

type ScheduleItem = { key: string; date: string; type: string; description: string };

function koreaNow() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    date: new Date(Date.UTC(Number(value.year), Number(value.month) - 1, Number(value.day))),
    hour: Number(value.hour),
  };
}

/** 앞으로 4주. 컨설팅은 화요일, 디자인은 목요일입니다(lib/columns/brands.ts). */
function upcomingSchedule(brand: ColumnBrand, hasKnowledge: boolean): ScheduleItem[] {
  const now = koreaNow();
  const items: ScheduleItem[] = [];
  for (let offset = 0; items.length < 4; offset += 1) {
    const date = new Date(now.date);
    date.setUTCDate(date.getUTCDate() + offset);
    if (columnBrandForWeekday(date.getUTCDay()) !== brand) continue;
    if (offset === 0 && now.hour >= 10) continue;
    const label = new Intl.DateTimeFormat("ko-KR", {
      timeZone: "UTC", month: "long", day: "numeric", weekday: "short",
    }).format(date);
    items.push({
      key: date.toISOString(),
      date: `${label} 오전 10시`,
      type: brand === "design" ? "디자인 칼럼" : "컨설팅 칼럼",
      description: hasKnowledge
        ? "주제에 맞는 자료를 찾아 쓰고, 맞는 울림 노하우가 있으면 함께 넣습니다."
        : "승인된 노하우가 없어 찾은 자료만으로 씁니다.",
    });
  }
  return items;
}

export default function EditorialSchedule({ brand, hasKnowledge }: { brand: ColumnBrand; hasKnowledge: boolean }) {
  const [items, setItems] = useState<ScheduleItem[]>([]);
  useEffect(() => {
    const timer = window.setTimeout(() => setItems(upcomingSchedule(brand, hasKnowledge)), 0);
    return () => window.clearTimeout(timer);
  }, [brand, hasKnowledge]);

  return (
    <section className="mt-8 overflow-hidden rounded-sm border border-[var(--line)] bg-white">
      <div className="flex flex-col gap-3 border-b border-[var(--line)] bg-[var(--surface-strong)] px-5 py-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <CalendarDays className="mt-0.5 shrink-0 text-[var(--primary)]" />
          <div>
            <h2 className="text-xl font-bold">앞으로 4주 동안 쓰는 날</h2>
            <p className="mt-1 text-sm text-[var(--muted)]">날짜가 지나면 다음 일정이 자동으로 채워집니다.</p>
          </div>
        </div>
        <p className="inline-flex items-center gap-2 text-sm font-bold text-[#666]">
          <Clock3 size={16} /> 매주 {brand === "design" ? "목요일" : "화요일"} 한 편 · 비공개로 저장
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead>
            <tr className="bg-[#fff]">
              <th className="px-5 py-3">일정</th><th className="px-5 py-3">글 유형</th><th className="px-5 py-3">생성 방식</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.key} className="border-t border-[var(--line)]">
                <td className="whitespace-nowrap px-5 py-4 font-bold">{item.date}</td>
                <td className="whitespace-nowrap px-5 py-4">{item.type}</td>
                <td className="px-5 py-4 leading-6 text-[var(--muted)]">{item.description}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
