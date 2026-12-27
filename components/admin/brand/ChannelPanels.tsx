import Link from "next/link";
import PlannerWorkspace from "@/components/admin/planner/PlannerWorkspace";
import ReuseBoard from "@/components/admin/reuse/ReuseBoard";
import TwoWeekSchedule from "@/components/admin/TwoWeekSchedule";
import WorkQueue from "@/components/admin/WorkQueue";
import { CHANNEL_LABELS, channelHref, type Brand, type ChannelId, type ChannelTab } from "@/lib/admin-brands";
import ColumnBoard from "./ColumnBoard";
import ConsultingBlogBoard from "./ConsultingBlogBoard";
import DesignBlogBoard from "./DesignBlogBoard";

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-8 bg-[#f7f7f7] p-6">
      <p className="text-[17px] font-bold">{title}</p>
      <div className="mt-2 leading-7 text-[#404040]">{children}</div>
    </div>
  );
}

function ToDecide({ title, items }: { title: string; items: string[] }) {
  return (
    <section className="mt-10">
      <h2 className="text-2xl font-bold">{title}</h2>
      <ul className="mt-4 border-t border-[#262626]">
        {items.map((item) => <li key={item} className="border-b border-[var(--line)] py-4 font-semibold">{item}</li>)}
      </ul>
    </section>
  );
}

/** 아직 열지 않은 브랜드 */
export function ClosedBrand({ brand }: { brand: Brand }) {
  const items = brand.id === "loneat"
    ? ["손님과 사장님 중 누구에게 말할지", "로닛 사이트의 자동 글과 어떻게 나눌지", "카드 디자인과 말투", "연결할 계정과 담당 직원"]
    : ["누구에게 무엇을 알리는 채널인지", "주제를 가져올 자료", "카드 디자인과 말투", "연결할 계정과 담당 직원"];
  return (
    <>
      <Notice title="아직 준비 중입니다">울림컴퍼니 디자인과 컨설팅이 자리 잡은 뒤에 엽니다. 화면은 똑같이 기획, 작성·확인, 발행 순서로 씁니다.</Notice>
      <ToDecide title="열기 전에 정할 것" items={items} />
    </>
  );
}

function BlogPanel({ brand, tab, all }: { brand: Brand; tab: ChannelTab; all: boolean }) {
  const blog = brand.blog!;
  if (tab === "plan") {
    return (
      <>
        <p className="mt-6 leading-7 text-[#404040]">한 달 편성은 디자인과 컨설팅 블로그를 <b>한꺼번에</b> 올리고 승인합니다. 여기서는 이 블로그의 글부터 보여 줍니다.</p>
        <PlannerWorkspace blog={blog} />
      </>
    );
  }
  if (tab === "publish") {
    return (
      <>
        <Notice title="외주 작가가 네이버에 올립니다">
          승인한 글은 <Link className="font-bold underline underline-offset-4" href="/partner">외주 포스팅 작업실</Link>로 넘어갑니다. 작가가 글을 올린 뒤 주소를 등록하면 발행 완료로 바뀝니다.
        </Notice>
        <section className="mt-10">
          <h2 className="mb-4 text-2xl font-bold">앞으로 2주 일정</h2>
          <TwoWeekSchedule channel={blog} />
        </section>
      </>
    );
  }
  const views = [
    { label: "확인할 글", href: channelHref(brand.id, "blog", "write"), on: !all },
    { label: "쓰는 중·보류·승인한 글", href: `${channelHref(brand.id, "blog", "write")}&view=all`, on: all },
  ];
  return (
    <>
      <nav className="mt-6 flex flex-wrap gap-2" aria-label="글 상태">
        {views.map((view) => (
          <Link key={view.label} href={view.href} aria-current={view.on ? "page" : undefined}
            className={`inline-flex h-10 items-center border px-4 text-sm font-bold ${view.on ? "border-[#262626] bg-[#262626] text-white" : "border-[var(--line)] bg-white"}`}>
            {view.label}
          </Link>
        ))}
      </nav>
      {!all ? <WorkQueue key={blog} channel={blog} reviewMode />
        : brand.id === "design" ? <DesignBlogBoard /> : <ConsultingBlogBoard />}
    </>
  );
}

function ColumnPanel({ brand, tab }: { brand: Brand; tab: ChannelTab }) {
  if (brand.id === "consulting") return <ColumnBoard key={tab} tab={tab} />;
  return (
    <>
      <Notice title="디자인 칼럼은 아직 자동으로 쓰지 않습니다">
        매주 목요일에 한 편씩 쓰기로 정했습니다. 칼럼 주제 목록에 디자인 분야를 더한 뒤 시작합니다.
        지금까지 쓴 칼럼은 모두 <Link className="font-bold underline underline-offset-4" href={channelHref("consulting", "column", "write")}>컨설팅 칼럼</Link>에 있습니다.
      </Notice>
    </>
  );
}

function SocialPanel({ brand, channel, tab }: { brand: Brand; channel: "threads" | "instagram"; tab: ChannelTab }) {
  const label = CHANNEL_LABELS[channel];
  if (tab === "plan") {
    return (
      <>
        <Notice title={`${label} 주제표는 아직 준비 중입니다`}>
          블로그에서 가져온 주제와 {label}에만 어울리는 주제를 섞어 한 달 치를 짭니다.
          지금은 <Link className="font-bold underline underline-offset-4" href={channelHref(brand.id, channel, "write")}>작성·확인</Link>에서 승인된 블로그 글로 만들 수 있습니다.
        </Notice>
        <ToDecide title="정한 것" items={channel === "instagram"
          ? ["일주일에 2개: 블로그 주제 1개, 인스타그램 주제 1개", "대표님은 한 달 주제표만 승인"]
          : ["일주일에 3개: 블로그 주제 1개, 스레드 주제 2개", "대표님은 한 달 주제표만 승인"]} />
      </>
    );
  }
  if (tab === "publish") {
    return (
      <>
        <Notice title={`${brand.label} ${label} 계정은 아직 연결하지 않았습니다`}>
          그래서 이 화면에서 바로 올릴 수는 없습니다. <Link className="font-bold underline underline-offset-4" href={channelHref(brand.id, channel, "write")}>작성·확인</Link>에서 글을 복사해 {label} 앱에 직접 올려 주세요.
          {channel === "instagram" && " 카드 이미지도 따로 만들어야 합니다."}
        </Notice>
      </>
    );
  }
  return <ReuseBoard key={`${brand.id}-${channel}`} blog={brand.blog!} only={channel} />;
}

export function ChannelPanel({ brand, channel, tab, all }: { brand: Brand; channel: ChannelId; tab: ChannelTab; all: boolean }) {
  if (channel === "blog") return <BlogPanel brand={brand} tab={tab} all={all} />;
  if (channel === "column") return <ColumnPanel brand={brand} tab={tab} />;
  return <SocialPanel brand={brand} channel={channel} tab={tab} />;
}
