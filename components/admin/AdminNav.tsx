"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import {
  AtSign,
  Bell,
  BookOpen,
  Bot,
  BriefcaseBusiness,
  CalendarCheck,
  CalendarDays,
  ChevronDown,
  FileCheck2,
  FileSearch,
  ImageIcon,
  LayoutDashboard,
  MessageSquareText,
  Newspaper,
  PenLine,
  PhoneIncoming,
  ShieldCheck,
  Star,
  Trash2,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import {
  activeGroupId,
  favoriteItems,
  isActive,
  MAX_FAVORITES,
  NAV_GROUPS,
  NAV_ITEMS,
  parseFavorites,
  toggleFavorite,
  type NavItem,
} from "@/lib/admin-nav";
import { BRANDS, channelHref, type ChannelId } from "@/lib/admin-brands";
import useChannelCounts from "@/components/admin/brand/useChannelCounts";

/**
 * 관리자 왼쪽 메뉴. 넓은 화면에서는 묶음과 즐겨찾기로, 좁은 화면에서는
 * 지금처럼 가로로 한 줄로 보여 줍니다(즐겨찾기가 앞에 옵니다).
 *
 * 즐겨찾기와 접은 묶음은 이 브라우저에만 기억합니다. 다른 PC에서는 다시 골라야 합니다.
 */

const CHANNEL_ICONS: Record<ChannelId, LucideIcon> = {
  blog: PenLine,
  column: Newspaper,
  threads: AtSign,
  instagram: ImageIcon,
};

const ICONS: Record<string, LucideIcon> = {
  ...Object.fromEntries(BRANDS.flatMap((brand) => (
    brand.channels.map((channel) => [channelHref(brand.id, channel), CHANNEL_ICONS[channel]])
  ))),
  "/admin": LayoutDashboard,
  "/admin/planner": CalendarCheck,
  "/admin/sources": Bell,
  "/admin/knowledge": BookOpen,
  "/admin/openchat": MessageSquareText,
  "/admin/reviews": FileCheck2,
  "/admin/schedule": CalendarDays,
  "/admin/program-review": FileSearch,
  "/admin/inquiries": PhoneIncoming,
  "/admin/keywords": TrendingUp,
  "/admin/bot-traffic": Bot,
  "/admin/editorial-maintenance": ShieldCheck,
  "/admin/retention": Trash2,
  "/partner": BriefcaseBusiness,
};

/** 처음 열었을 때 펼쳐 두는 묶음. 매일 쓰는 브랜드는 접지 않습니다. */
const OPEN_AT_FIRST = new Set(["overview", ...BRANDS.filter((brand) => brand.open).map((brand) => brand.id as string)]);

const FAVORITES_KEY = "woolim.nav.favorites";
const GROUPS_KEY = "woolim.nav.openGroups";

/*
 * 브라우저 저장소는 React 바깥의 것이라 useSyncExternalStore 로 읽습니다
 * (CollapsibleSection 과 같은 방식). 같은 탭에서 바꾼 것은 직접 알립니다.
 */
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function read(key: string) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // 기억하지 못해도 이번 화면에서는 동작합니다.
  }
  listeners.forEach((listener) => listener());
}

function useStored(key: string) {
  return useSyncExternalStore(subscribe, () => read(key), () => null);
}

function parseOpenGroups(raw: string | null): Record<string, boolean> {
  if (!raw) return {};
  try {
    const value: unknown = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function linkClass(active: boolean) {
  return `flex min-w-0 flex-1 items-center gap-3 border-l-[3px] py-2.5 pl-4 pr-2 text-sm font-semibold transition-colors ${
    active
      ? "border-l-[#eb6826] bg-[#fdf3ec] text-[#eb6826]"
      : "border-l-transparent text-[#404040] hover:bg-[#fafafa] hover:text-[#eb6826]"
  }`;
}

function NavRow({
  item,
  pathname,
  favorite,
  canAdd,
  onToggle,
  full = false,
  count = 0,
}: {
  item: NavItem;
  pathname: string;
  favorite: boolean;
  canAdd: boolean;
  onToggle: () => void;
  full?: boolean;
  count?: number;
}) {
  const label = full ? item.full ?? item.label : item.label;
  const Icon = ICONS[item.href] ?? LayoutDashboard;
  const active = isActive(pathname, item.href);
  const disabled = !favorite && !canAdd;
  return (
    <div className="group flex items-center">
      <Link href={item.href} className={linkClass(active)} aria-current={active ? "page" : undefined}>
        <Icon size={17} strokeWidth={1.8} aria-hidden className="shrink-0" />
        <span className="truncate">{label}</span>
        {count > 0 && <span className="ml-auto bg-[#eb6826] px-1.5 text-xs font-bold leading-5 text-white" title={`확인할 글 ${count}개`}>{count}</span>}
      </Link>
      <button
        type="button"
        onClick={onToggle}
        disabled={disabled}
        aria-pressed={favorite}
        aria-label={favorite ? `${item.full ?? item.label} 즐겨찾기에서 빼기` : `${item.full ?? item.label} 즐겨찾기에 넣기`}
        title={disabled ? `즐겨찾기는 ${MAX_FAVORITES}개까지입니다` : favorite ? "즐겨찾기에서 빼기" : "즐겨찾기에 넣기"}
        className={`mr-2 grid size-7 shrink-0 place-items-center transition-opacity disabled:cursor-not-allowed ${
          favorite
            ? "text-[#eb6826]"
            : "text-[#b5b5b5] opacity-0 hover:text-[#eb6826] focus-visible:opacity-100 group-hover:opacity-100 disabled:hover:text-[#b5b5b5]"
        }`}
      >
        <Star size={15} strokeWidth={1.8} fill={favorite ? "currentColor" : "none"} aria-hidden />
      </button>
    </div>
  );
}

export default function AdminNav({ pathname }: { pathname: string }) {
  const favorites = parseFavorites(useStored(FAVORITES_KEY));
  const openGroups = parseOpenGroups(useStored(GROUPS_KEY));
  const currentGroup = activeGroupId(pathname);
  const counts = useChannelCounts();
  const countOf = (href: string) => counts?.[href.replace("/admin/brand/", "")]?.review ?? 0;
  const canAdd = favorites.length < MAX_FAVORITES;

  const toggleStar = (href: string) => write(FAVORITES_KEY, JSON.stringify(toggleFavorite(favorites, href)));
  const isOpen = (id: string) => id === currentGroup || (openGroups[id] ?? OPEN_AT_FIRST.has(id));
  const toggleGroup = (id: string) => write(GROUPS_KEY, JSON.stringify({ ...openGroups, [id]: !isOpen(id) }));

  const pinned = favoriteItems(favorites);
  const mobileItems = [...pinned, ...NAV_ITEMS.filter((item) => !favorites.includes(item.href))];

  return (
    <nav aria-label="관리자 메뉴" className="border-t border-[var(--line)]">
      {/* 좁은 화면: 가로 한 줄. 즐겨찾기를 앞에 둡니다. */}
      <div className="flex overflow-x-auto lg:hidden">
        {mobileItems.map((item) => {
          const Icon = ICONS[item.href] ?? LayoutDashboard;
          const active = isActive(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`flex shrink-0 items-center gap-2 border-b-[3px] px-4 py-3 text-sm font-semibold ${
                active ? "border-b-[#eb6826] text-[#eb6826]" : "border-b-transparent text-[#404040]"
              }`}
            >
              {favorites.includes(item.href) && <Star size={13} fill="currentColor" className="text-[#eb6826]" aria-hidden />}
              <Icon size={16} strokeWidth={1.8} aria-hidden /> {item.full ?? item.label}
            </Link>
          );
        })}
      </div>

      {/* 넓은 화면: 즐겨찾기 + 묶음 */}
      <div className="hidden pb-2 lg:block">
        <div className="border-b border-[#f0f0f0] pb-2">
          <p className="px-5 pb-1 pt-4 text-[11px] font-bold tracking-[0.08em] text-[#eb6826]">즐겨찾기</p>
          {pinned.length === 0 ? (
            <p className="px-5 pb-2 text-xs leading-5 text-[var(--muted)]">메뉴에 마우스를 올리고 ☆을 누르면 여기에 고정됩니다.</p>
          ) : (
            pinned.map((item) => (
              <NavRow
                key={item.href}
                item={item}
                pathname={pathname}
                favorite
                full
                count={countOf(item.href)}
                canAdd={canAdd}
                onToggle={() => toggleStar(item.href)}
              />
            ))
          )}
        </div>

        {NAV_GROUPS.map((group) => {
          const open = isOpen(group.id);
          const locked = group.id === currentGroup;
          return (
            <div key={group.id} className="border-b border-[#f0f0f0]">
              <button
                type="button"
                onClick={() => toggleGroup(group.id)}
                disabled={locked}
                aria-expanded={open}
                title={locked ? "지금 보는 화면이 든 묶음은 펼쳐 둡니다" : undefined}
                className="flex w-full items-center justify-between px-5 py-3 text-left text-[14px] font-bold text-[#161616] hover:bg-[#fafafa] disabled:cursor-default disabled:hover:bg-transparent"
              >
                <span>
                  {group.label}
                  {group.soon && <span className="ml-2 text-xs font-medium text-[var(--muted)]">준비 중</span>}
                </span>
                {!locked && (
                  <ChevronDown
                    size={15}
                    aria-hidden
                    className={`text-[var(--muted)] transition-transform ${open ? "" : "-rotate-90"}`}
                  />
                )}
              </button>
              {open && (
                <div className="pb-2">
                  {group.items.map((item) => (
                    <NavRow
                      key={item.href}
                      item={item}
                      pathname={pathname}
                      favorite={favorites.includes(item.href)}
                      canAdd={canAdd}
                      count={countOf(item.href)}
                      onToggle={() => toggleStar(item.href)}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </nav>
  );
}
