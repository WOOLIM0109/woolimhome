"use client";

import { useEffect, useState } from "react";
import type { ChannelCounts } from "@/lib/admin-brands";

// 메뉴와 전체 현황이 같은 화면에서 함께 부릅니다. 잠깐 사이의 요청은 하나로 합칩니다.
let recent: { at: number; request: Promise<ChannelCounts | null> } | null = null;

function load() {
  if (!recent || Date.now() - recent.at > 5_000) {
    recent = {
      at: Date.now(),
      request: fetch("/api/admin/brand-counts", { cache: "no-store" })
        .then((response) => (response.ok ? response.json() : null))
        .then((data: { counts?: ChannelCounts } | null) => data?.counts ?? null)
        .catch(() => null),
    };
  }
  return recent.request;
}

/** undefined 는 읽는 중, null 은 읽지 못함입니다. */
export default function useChannelCounts() {
  const [counts, setCounts] = useState<ChannelCounts | null | undefined>(undefined);
  useEffect(() => {
    let active = true;
    void load().then((next) => { if (active) setCounts(next); });
    return () => { active = false; };
  }, []);
  return counts;
}
