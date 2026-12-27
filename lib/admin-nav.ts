/**
 * 관리자 왼쪽 메뉴의 묶음과 즐겨찾기 규칙.
 *
 * 브랜드가 위, 채널이 그 아래입니다(2026-12-27 대표). 어느 브랜드에도 속하지 않는
 * 화면은 「함께 쓰는 메뉴」에 모읍니다.
 * 묶음은 모두에게 같게 둡니다. 직원 매뉴얼이 이 순서를 따라가야 하기 때문입니다.
 * 즐겨찾기는 사람마다 다르게, 그 브라우저에만 저장합니다.
 *
 * 아이콘은 화면 쪽(AdminNav)에서 붙입니다. 여기는 테스트에서 바로 읽히도록
 * 리액트를 쓰지 않습니다.
 */

import { BRANDS, CHANNEL_LABELS, channelHref } from "./admin-brands.ts";

/** full 은 묶음 밖(즐겨찾기, 좁은 화면)에서 쓰는 이름입니다. 「블로그」만으로는 어느 브랜드인지 모릅니다. */
export type NavItem = { href: string; label: string; full?: string };
export type NavGroup = { id: string; label: string; items: NavItem[]; soon?: boolean };

const brandGroups: NavGroup[] = BRANDS.map((brand) => ({
  id: brand.id,
  label: brand.label,
  soon: !brand.open,
  items: brand.channels.map((channel) => ({
    href: channelHref(brand.id, channel),
    label: CHANNEL_LABELS[channel],
    full: `${brand.short} ${CHANNEL_LABELS[channel]}`,
  })),
}));

export const NAV_GROUPS: NavGroup[] = [
  {
    id: "overview",
    label: "한눈에",
    items: [
      { href: "/admin", label: "전체 현황" },
      { href: "/admin/reviews", label: "검토 요청" },
      { href: "/admin/schedule", label: "발행 일정" },
    ],
  },
  ...brandGroups,
  {
    id: "shared",
    label: "함께 쓰는 메뉴",
    items: [
      // 한 달 편성은 두 블로그를 한꺼번에 올리고 승인합니다. 그래서 채널 밖에도 둡니다.
      { href: "/admin/planner", label: "콘텐츠 편성" },
      { href: "/admin/sources", label: "주제·자료 수집" },
      { href: "/admin/knowledge", label: "노하우 자료실" },
      { href: "/admin/program-review", label: "공고 검토" },
      { href: "/admin/keywords", label: "검색어 보고서" },
      { href: "/admin/inquiries", label: "문의 온 곳" },
      { href: "/admin/openchat", label: "오픈채팅 자동배포" },
      { href: "/partner", label: "외주 포스팅 작업실" },
      { href: "/admin/bot-traffic", label: "봇 트래픽" },
      { href: "/admin/editorial-maintenance", label: "AI 비용 보호" },
      { href: "/admin/retention", label: "데이터 정리" },
    ],
  },
];

/**
 * 메뉴에서 자리를 옮긴 예전 주소. 메일과 알림, 즐겨찾기에 남아 있어 계속 열립니다.
 * 그 화면을 볼 때도 새 자리의 메뉴가 켜지고, 즐겨찾기도 새 자리로 이어집니다.
 */
const MOVED: Record<string, string> = {
  "/admin/naver-design": channelHref("design", "blog"),
  "/admin/naver-consulting": channelHref("consulting", "blog"),
  "/admin/columns": channelHref("consulting", "column"),
};

export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((group) => group.items);

/** 즐겨찾기는 이만큼까지만 둡니다. 다 고정하면 묶음이 없는 것과 같습니다. */
export const MAX_FAVORITES = 6;

export function isActive(pathname: string, href: string) {
  if (href === "/admin") return pathname === href;
  const under = (base: string) => pathname === base || pathname.startsWith(`${base}/`);
  return under(href) || Object.entries(MOVED).some(([before, after]) => after === href && under(before));
}

/** 지금 보는 화면이 든 묶음. 그 묶음은 접혀 있어도 펼쳐 보여 줍니다. */
export function activeGroupId(pathname: string) {
  return NAV_GROUPS.find((group) => group.items.some((item) => isActive(pathname, item.href)))?.id ?? null;
}

/**
 * 저장된 즐겨찾기를 읽습니다. 메뉴에서 빠진 주소, 겹친 주소, 깨진 값은 버립니다.
 * 메뉴 이름이 바뀌어도 주소로 저장하므로 즐겨찾기는 그대로 남습니다.
 */
export function parseFavorites(raw: string | null): string[] {
  if (!raw) return [];
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  const known = new Set(NAV_ITEMS.map((item) => item.href));
  const result: string[] = [];
  for (const saved of value) {
    const href = typeof saved === "string" ? MOVED[saved] ?? saved : saved;
    if (typeof href === "string" && known.has(href) && !result.includes(href)) result.push(href);
  }
  return result.slice(0, MAX_FAVORITES);
}

/** 누르면 넣고, 다시 누르면 뺍니다. 꽉 찼으면 그대로 둡니다. */
export function toggleFavorite(favorites: string[], href: string): string[] {
  if (favorites.includes(href)) return favorites.filter((item) => item !== href);
  if (favorites.length >= MAX_FAVORITES) return favorites;
  return [...favorites, href];
}

export function favoriteItems(favorites: string[]): NavItem[] {
  return favorites.flatMap((href) => NAV_ITEMS.filter((item) => item.href === href));
}
