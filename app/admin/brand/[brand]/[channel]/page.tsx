import Link from "next/link";
import { notFound } from "next/navigation";
import AdminPortal from "@/components/admin/AdminPortal";
import { ChannelPanel, ClosedBrand } from "@/components/admin/brand/ChannelPanels";
import { CHANNEL_LABELS, CHANNEL_TABS, channelHref, findChannel, parseTab } from "@/lib/admin-brands";

export default async function BrandChannelPage({ params, searchParams }: {
  params: Promise<{ brand: string; channel: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [path, query] = await Promise.all([params, searchParams]);
  const found = findChannel(path.brand, path.channel);
  if (!found) notFound();
  const { brand, channel } = found;
  const tab = parseTab(query.tab);

  return (
    <AdminPortal eyebrow={brand.label} title={CHANNEL_LABELS[channel]}>
      {brand.open ? (
        <>
          <nav className="mt-6 flex border-b border-[#262626]" aria-label={`${CHANNEL_LABELS[channel]} 단계`}>
            {CHANNEL_TABS.map((item) => (
              <Link key={item.id} href={channelHref(brand.id, channel, item.id)} aria-current={tab === item.id ? "page" : undefined}
                className={`-mb-px flex-1 border-b-[3px] px-2 pb-3 pt-2 text-center text-[17px] font-bold sm:flex-none sm:px-6 ${tab === item.id ? "border-[#eb6826] text-[#eb6826]" : "border-transparent text-[#404040] hover:text-[#eb6826]"}`}>
                {item.label}
              </Link>
            ))}
          </nav>
          <ChannelPanel brand={brand} channel={channel} tab={tab} all={query.view === "all"} />
        </>
      ) : <ClosedBrand brand={brand} />}
    </AdminPortal>
  );
}
