"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import styles from "./NewYearPopup.module.css";

/**
 * 새해 인사 팝업.
 *
 * 아래 두 날짜 사이에만 저절로 뜹니다. 기간이 지나면 아무 일도 하지 않으니
 * 내년에 다시 쓸 때는 날짜와 글만 고치면 됩니다.
 */
export const NEW_YEAR_POPUP = {
  /** 이 날부터 (한국 시간, 이 날 포함) */
  showFrom: "2026-12-31",
  /** 이 날까지 (한국 시간, 이 날 포함) */
  showUntil: "2027-01-08",
  /** 같은 사람에게 또 뜨지 않게 기억해 두는 이름 */
  storageKey: "woolim.newyear.2027",
} as const;

/** 한국 시간으로 오늘이 며칠인지 (YYYY-MM-DD) */
function todayInSeoul(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** 지금 띄울 때인지 (기간 안인지, 오늘은 그만 보기로 했는지) */
function shouldOpenNow(): boolean {
  const today = todayInSeoul();
  if (today < NEW_YEAR_POPUP.showFrom || today > NEW_YEAR_POPUP.showUntil) return false;
  try {
    if (window.localStorage.getItem(NEW_YEAR_POPUP.storageKey) === today) return false;
  } catch {
    // 기억을 못 읽어도 띄웁니다.
  }
  return true;
}

// 서버에서 그린 화면에는 없다가, 브라우저에 붙은 뒤에만 나타나게 합니다.
const subscribeToNothing = () => () => {};
const onServer = () => false;

export default function NewYearPopup() {
  const inSeason = useSyncExternalStore(subscribeToNothing, shouldOpenNow, onServer);
  const [closed, setClosed] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  const open = inSeason && !closed;

  const close = useCallback((hideToday: boolean) => {
    setClosed(true);
    if (!hideToday) return;
    try {
      window.localStorage.setItem(NEW_YEAR_POPUP.storageKey, todayInSeoul());
    } catch {
      // 기억하지 못해도 닫히기는 합니다.
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close(false);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, close]);

  if (!open) return null;

  return (
    <div
      className={styles.overlay}
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) close(false);
      }}
    >
      <div className={styles.card} role="dialog" aria-modal="true" aria-labelledby="newyear-popup-title">
        <button ref={closeRef} type="button" className={styles.closeIcon} onClick={() => close(false)} aria-label="닫기">
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </button>

        <div className={styles.body}>
          <div className={styles.message}>
            <p className={styles.year}>2027 정미년</p>
            <h2 id="newyear-popup-title" className={styles.title}>
              새해 복<br />많이 받으세요
            </h2>
            <span className={styles.rule} aria-hidden="true" />
            <p className={styles.paragraph}>
              2026년 한 해, 울림컴퍼니가 걸어올 수 있었던 것은{" "}
              <br />
              모두 대표님과 고객님들 덕분입니다.
            </p>
            <p className={styles.paragraph}>
              2027년에도 좋은 기운이 가득 닿기를 바라며{" "}
              <br />
              울림컴퍼니도 더욱 정진하겠습니다.{" "}
              <br />
              함께 성장하는 한 해가 되기를 소망합니다.
            </p>
            <p className={styles.signature}>울림컴퍼니 드림</p>
            <Image
              className={styles.logo}
              src="/images/woolim-logo.png"
              alt="울림컴퍼니"
              width={420}
              height={120}
              sizes="150px"
            />
          </div>

          <div className={styles.photo}>
            <Image
              src="/images/newyear-2027-photo.webp"
              alt="한복을 입고 나란히 앉은 양 인형 두 마리와 동백꽃"
              width={1333}
              height={840}
              sizes="(max-width: 760px) 92vw, 420px"
            />
          </div>
        </div>

        <div className={styles.actions}>
          <button type="button" className={styles.ghostButton} onClick={() => close(true)}>
            오늘 하루 보지 않기
          </button>
          <button type="button" className={styles.primaryButton} onClick={() => close(false)}>
            닫기
          </button>
        </div>
      </div>
    </div>
  );
}
