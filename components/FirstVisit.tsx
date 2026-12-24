"use client";

import { useEffect } from "react";

export const FIRST_VISIT_KEY = "woolim.firstVisit";

/**
 * 처음 들어온 길을 이 탭이 닫힐 때까지만 기억합니다.
 *
 * 문의 폼에 닿을 때쯤이면 바로 앞 주소가 우리 홈페이지라, 처음 어디서 왔는지 알 수 없습니다.
 * 사람을 알아보는 값은 담지 않고, 문의를 보낼 때만 함께 보냅니다.
 */
export default function FirstVisit() {
  useEffect(() => {
    try {
      const from = new URLSearchParams(window.location.search).get("from");
      // 글의 상담 링크로 다시 들어오면 그 글로 바꿔 적습니다.
      if (window.sessionStorage.getItem(FIRST_VISIT_KEY) && !from) return;
      const host = document.referrer ? new URL(document.referrer).hostname : "";
      window.sessionStorage.setItem(FIRST_VISIT_KEY, JSON.stringify({
        from, referrerHost: host === window.location.hostname ? "" : host, landingPath: window.location.pathname,
      }));
    } catch {
      // 기억하지 못해도 문의는 됩니다.
    }
  }, []);
  return null;
}
