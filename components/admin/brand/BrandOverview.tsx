"use client";

import Link from "next/link";
import { BRANDS, CHANNEL_LABELS, channelHref, type ChannelId } from "@/lib/admin-brands";
import useChannelCounts from "./useChannelCounts";

const CHANNELS = Object.keys(CHANNEL_LABELS) as ChannelId[];

/** 전체 현황 맨 위의 표. 브랜드마다 지금 사람이 볼 글이 몇 개인지 보여 줍니다. */
export default function BrandOverview() {
  const counts = useChannelCounts();
  return (
    <section className="mt-9">
      <h2 className="text-2xl font-bold">브랜드별 현황</h2>
      {counts === null && <p className="mt-3 text-sm font-semibold text-red-700" role="alert">숫자를 불러오지 못했습니다. 메뉴는 그대로 쓸 수 있습니다.</p>}
      <div className="mt-4 border-t border-[#262626]">
        {BRANDS.map((brand) => (
          <div key={brand.id} className="grid gap-x-6 gap-y-3 border-b border-[var(--line)] py-5 lg:grid-cols-[190px_minmax(0,1fr)]">
            <h3 className="text-[17px] font-bold">{brand.label}</h3>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
              {CHANNELS.map((channel) => {
                if (!brand.channels.includes(channel)) return <span key={channel} className="hidden sm:block" />;
                const count = counts?.[`${brand.id}/${channel}`];
                const text = !brand.open ? "준비 중"
                  : counts === undefined ? "읽는 중"
                    : !count ? "-"
                      : count.made !== undefined ? `만들어 둔 글 ${count.made}개`
                        : count.review ? `확인할 글 ${count.review}개` : "확인할 글 없음";
                return (
                  <Link key={channel} href={channelHref(brand.id, channel, brand.open ? "write" : undefined)} className="group block">
                    <span className="block font-semibold group-hover:text-[#eb6826] group-hover:underline">{CHANNEL_LABELS[channel]}</span>
                    <span className={`mt-0.5 block text-sm ${count?.review ? "font-bold text-[#c2571a]" : "text-[var(--muted)]"}`}>{text}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
