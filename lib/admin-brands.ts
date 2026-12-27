/**
 * 관리자 화면의 브랜드와 채널 (2026-12-27 대표 확정).
 *
 * 브랜드가 위, 채널이 그 아래입니다. 채널 안은 기획·작성·발행 순서가 모두 같아서
 * 한 브랜드에서 익히면 나머지도 같은 방법으로 씁니다.
 *
 * 테스트에서 바로 읽히도록 리액트를 쓰지 않습니다.
 */

export type BrandId = "design" | "consulting" | "selavento" | "loneat";
export type ChannelId = "blog" | "column" | "threads" | "instagram";
export type ChannelTab = "plan" | "write" | "publish";
export type Brand = {
  id: BrandId;
  label: string;
  /** 즐겨찾기처럼 브랜드 이름 없이 채널만 보일 때 앞에 붙입니다. */
  short: string;
  /** 이미 쓰는 브랜드만 켭니다. 꺼 두면 열기 전에 정할 것을 보여 줍니다. */
  open: boolean;
  /** 이 브랜드의 네이버 블로그. 작업 목록과 편성이 이 이름으로 저장됩니다. */
  blog: "naver_design" | "naver_consulting" | null;
  channels: ChannelId[];
};

export const CHANNEL_LABELS: Record<ChannelId, string> = {
  blog: "블로그",
  column: "홈페이지 칼럼",
  threads: "스레드",
  instagram: "인스타그램",
};

export const CHANNEL_TABS: { id: ChannelTab; label: string }[] = [
  { id: "plan", label: "기획" },
  { id: "write", label: "작성·확인" },
  { id: "publish", label: "발행" },
];

const WOOLIM_CHANNELS: ChannelId[] = ["blog", "column", "threads", "instagram"];
const OTHER_CHANNELS: ChannelId[] = ["blog", "threads", "instagram"];

export const BRANDS: Brand[] = [
  { id: "design", short: "디자인", label: "울림컴퍼니 디자인", open: true, blog: "naver_design", channels: WOOLIM_CHANNELS },
  { id: "consulting", short: "컨설팅", label: "울림컴퍼니 컨설팅", open: true, blog: "naver_consulting", channels: WOOLIM_CHANNELS },
  { id: "selavento", short: "셀라벤토", label: "셀라벤토", open: false, blog: null, channels: OTHER_CHANNELS },
  { id: "loneat", short: "로닛", label: "로닛", open: false, blog: null, channels: OTHER_CHANNELS },
];

export function channelHref(brand: BrandId, channel: ChannelId, tab?: ChannelTab) {
  return `/admin/brand/${brand}/${channel}${tab && tab !== "plan" ? `?tab=${tab}` : ""}`;
}

/** 주소에서 브랜드와 채널을 찾습니다. 없는 조합이면 null 입니다. */
export function findChannel(brandId: string, channelId: string): { brand: Brand; channel: ChannelId } | null {
  const brand = BRANDS.find((item) => item.id === brandId);
  const channel = brand?.channels.find((item) => item === channelId);
  return brand && channel ? { brand, channel } : null;
}

export function parseTab(value: string | string[] | undefined): ChannelTab {
  return CHANNEL_TABS.find((tab) => tab.id === value)?.id ?? "plan";
}

/** 메뉴와 전체 현황에 붙는 숫자. 키는 「브랜드/채널」입니다. */
export type ChannelCount = {
  /** 사람이 읽고 결정할 차례인 글 */
  review: number;
  /** 지금까지 만들어 둔 글 (인스타그램·스레드) */
  made?: number;
};
export type ChannelCounts = Record<string, ChannelCount>;
