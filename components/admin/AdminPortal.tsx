"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { LogOut } from "lucide-react";
import AdminNav from "@/components/admin/AdminNav";
import { useAuth } from "@/hooks/useAuth";
import { useAccess } from "@/hooks/useAccess";

export default function AdminPortal({
  children,
  title,
  description,
  actions,
  eyebrow,
}: {
  children: React.ReactNode;
  title: string;
  description?: string;
  actions?: React.ReactNode;
  /** 제목 위에 작게 붙는 브랜드 이름 */
  eyebrow?: string;
}) {
  const pathname = usePathname();
  const { user, loading: authLoading, signInWithGoogle, signOut } = useAuth();
  const access = useAccess(user?.email);
  const loading = authLoading || (Boolean(user) && access.loading);

  if (loading) {
    return (
      <section className="back-office min-h-[70vh] px-5 py-20 text-center text-[var(--muted)]">
        로그인 상태를 확인하고 있습니다.
      </section>
    );
  }

  if (!user) {
    return (
      <section className="back-office min-h-[70vh] px-5 py-20">
        <div className="mx-auto max-w-md border border-[var(--line)] bg-white p-10 text-center">
          <p className="eyebrow justify-center text-xs">Woolim Admin</p>
          <h1 className="mt-5 text-3xl font-bold">울림 콘텐츠 관리자</h1>
          <p className="prose-muted mt-4">승인된 Google 계정으로 로그인해 주세요.</p>
          <button
            onClick={() => void signInWithGoogle()}
            className="btn-gradient mt-8 inline-flex h-12 items-center justify-center px-6 font-bold text-white"
          >
            Google로 로그인
          </button>
        </div>
      </section>
    );
  }

  if (!access.admin) {
    return (
      <section className="back-office min-h-[70vh] px-5 py-20 text-center">
        <h1 className="text-2xl font-bold text-[#b91c1c]">
          {access.error ? "권한을 확인하지 못했습니다." : "접근 권한이 없습니다."}
        </h1>
        <p className="prose-muted mt-3">{access.error || `${user.email} 계정에는 관리자 권한이 없습니다.`}</p>
        <div className="mt-8 flex items-center justify-center gap-5">
          {/*
            확인 자체가 실패한 경우에는 다시 시도할 길을 줍니다. 예전에는 잠깐의
            네트워크 오류 하나로 이 화면에 굳어서, 새로고침 말고는 방법이 없었습니다.
          */}
          {access.error && (
            <button onClick={access.retry} className="btn-gradient inline-flex h-11 items-center px-5 font-bold text-white">
              다시 확인
            </button>
          )}
          <button onClick={() => void signOut()} className="underline underline-offset-4">로그아웃</button>
        </div>
      </section>
    );
  }

  return (
    <section className="back-office min-h-screen">
      <div className="mx-auto grid max-w-[1504px] grid-cols-[minmax(0,1fr)] gap-0 lg:grid-cols-[260px_minmax(0,1fr)]">
        {/*
          옆 차림표는 공개 사이트의 머리글과 같은 결로 둡니다. 흰 바탕에 1px
          선, 지금 보는 곳만 주황 글씨와 왼쪽 주황 막대로 표시합니다.
        */}
        <aside className="border-b border-[var(--line)] bg-white lg:min-h-screen lg:border-b-0 lg:border-r">
          <div className="flex items-center gap-3 px-5 py-6">
            <Image
              src="/images/woolim-logo-cropped.png"
              alt=""
              width={80}
              height={55}
              className="h-9 w-[44px] shrink-0 object-contain"
            />
            <span className="min-w-0 leading-tight">
              <Link href="/admin" className="block truncate text-[17px] font-bold tracking-[-0.035em] text-[#161616]">
                울림 콘텐츠 관리자
              </Link>
              <span className="mt-1 block truncate text-[11px] text-[var(--muted)]">{user.email}</span>
            </span>
          </div>
          <AdminNav pathname={pathname} />
          <div className="hidden px-4 pt-4 lg:block">
            <button
              onClick={() => void signOut()}
              className="flex w-full items-center gap-2 px-1 py-3 text-sm text-[var(--muted)] transition-colors hover:text-[#eb6826]"
            >
              <LogOut size={16} strokeWidth={1.8} /> 로그아웃
            </button>
          </div>
        </aside>

        <div className="min-w-0 bg-white px-5 py-9 sm:px-8 lg:px-12 lg:py-12">
          <header className="flex flex-col gap-5 border-b border-[#262626] pb-7 sm:flex-row sm:items-end sm:justify-between">
            <div>
              {eyebrow && <p className="mb-1 text-[15px] font-semibold text-[var(--muted)]">{eyebrow}</p>}
              <h1 className="text-[clamp(28px,2.6vw,38px)] font-bold leading-[1.3]">{title}</h1>
              {description && <p className="prose-muted mt-3 max-w-3xl text-[17px]">{description}</p>}
            </div>
            {actions && <div className="flex flex-wrap gap-3">{actions}</div>}
          </header>
          {children}
        </div>
      </div>
    </section>
  );
}
