"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, Bot, CheckCircle2, Edit, Eye, EyeOff, PenLine, Trash2 } from "lucide-react";
import EditorialSchedule from "@/app/admin/columns/EditorialSchedule";
import type { ChannelTab } from "@/lib/admin-brands";
import { columnBrandOf, type ColumnBrand } from "@/lib/columns/brands";
import { knowledgeAreasForChannel } from "@/lib/content-ops/knowledge-routing";
import type { ColumnPost } from "@/lib/columns/types";
import { EXPERTISE_AREAS } from "@/lib/columns/interview-requests";

type KnowledgeSummary = {
  id: string;
  topic: string;
  expertise_area: string;
  approved: boolean;
  use_count: number;
  last_used_at: string | null;
  created_at: string;
};

/** 홈페이지 칼럼. 기획은 쓰는 일정, 작성은 비공개 글, 발행은 공개된 글을 보여 줍니다. */
export default function ColumnBoard({ brand, tab }: { brand: ColumnBrand; tab: ChannelTab }) {
  const [posts, setPosts] = useState<ColumnPost[]>([]);
  const [knowledge, setKnowledge] = useState<KnowledgeSummary[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(true);
  const [error, setError] = useState("");

  const loadPosts = async () => {
    const response = await fetch("/api/admin/columns", { cache: "no-store" });
    if (response.ok) setPosts(await response.json());
    else setError("칼럼을 불러오지 못했습니다. 화면을 새로 고쳐 주세요.");
    setLoadingPosts(false);
  };

  useEffect(() => {
    const read = (url: string) => fetch(url, { cache: "no-store" }).then((response) => {
      if (!response.ok) throw new Error();
      return response.json();
    });
    Promise.all([read("/api/admin/columns"), read("/api/admin/columns/knowledge?summary=1")])
      .then(([postData, knowledgeData]: [ColumnPost[], KnowledgeSummary[]]) => {
        setPosts(postData);
        setKnowledge(knowledgeData);
      })
      .catch(() => setError("칼럼을 불러오지 못했습니다. 화면을 새로 고쳐 주세요."))
      .finally(() => setLoadingPosts(false));
  }, []);

  const remove = async (post: ColumnPost) => {
    if (!window.confirm(`"${post.title}" 초안을 삭제할까요?`)) return;
    const response = await fetch(`/api/admin/columns/${post.id}`, { method: "DELETE" });
    if (!response.ok) setError("지우지 못했습니다. 잠시 뒤 다시 해 주세요.");
    await loadPosts();
  };

  if (error) return <p className="mt-8 border border-red-200 bg-red-50 p-4 font-semibold text-red-700" role="alert">{error}</p>;
  if (loadingPosts) return <p className="mt-8 text-[var(--muted)]" role="status">칼럼을 불러오는 중입니다.</p>;

  // 디자인 칼럼은 디자인·IR·기획 노하우만 씁니다. 남은 자료도 그만큼만 셉니다.
  const areas: string[] = knowledgeAreasForChannel(brand === "design" ? "naver_design" : "homepage");
  const approvedKnowledge = knowledge.filter((item) => item.approved && areas.includes(item.expertise_area || "general"));
  const remainingKnowledgeUses = approvedKnowledge.reduce(
    (total, item) => total + Math.max(0, 3 - Number(item.use_count || 0)),
    0,
  );
  const knowledgeLevel = remainingKnowledgeUses === 0
    ? "empty"
    : remainingKnowledgeUses <= 3 ? "low" : "enough";
  const areaShortages = EXPERTISE_AREAS
    .filter((area) => area.value !== "general" && areas.includes(area.value))
    .map((area) => {
      const areaItems = approvedKnowledge.filter((item) => (item.expertise_area || "general") === area.value);
      const remaining = areaItems.reduce((total, item) => total + Math.max(0, 3 - Number(item.use_count || 0)), 0);
      return { ...area, count: areaItems.length, remaining };
    })
    .filter((area) => area.remaining <= 3);

  if (tab === "plan") {
    return (
      <>
        {areaShortages.length > 0 && (
          <div className="mt-4 flex flex-col gap-4 rounded-sm border border-amber-200 bg-amber-50 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex gap-3">
              <AlertTriangle className="mt-0.5 shrink-0 text-amber-700" />
              <div>
                <p className="font-bold">특정 전문 분야의 원천자료가 부족합니다</p>
                <p className="mt-1 text-sm text-[#666]">
                  {areaShortages.map((area) => `${area.label} ${area.remaining}회`).join(" · ")}
                  {" · "}자료실에서 맞춤 인터뷰 요청서를 확인해 주세요.
                </p>
              </div>
            </div>
            <Link href="/admin/knowledge" className="shrink-0 rounded-sm border border-current bg-white px-4 py-2 text-center text-sm font-bold">
              인터뷰 요청서 보기
            </Link>
          </div>
        )}

        <div className={`mt-8 flex flex-col gap-4 rounded-sm border p-5 sm:flex-row sm:items-center sm:justify-between ${
          knowledgeLevel === "empty"
            ? "border-red-200 bg-red-50"
            : knowledgeLevel === "low" ? "border-amber-200 bg-amber-50" : "border-emerald-200 bg-emerald-50"
        }`}>
          <div className="flex gap-3">
            {knowledgeLevel === "enough"
              ? <CheckCircle2 className="mt-0.5 shrink-0 text-emerald-700" />
              : <AlertTriangle className={`mt-0.5 shrink-0 ${knowledgeLevel === "empty" ? "text-red-700" : "text-amber-700"}`} />}
            <div>
              <p className="font-bold">
                {knowledgeLevel === "empty" ? "노하우 원천자료가 부족합니다"
                  : knowledgeLevel === "low" ? "노하우 원천자료가 곧 부족해집니다"
                    : "노하우 원천자료가 충분합니다"}
              </p>
              <p className="mt-1 text-sm text-[#666]">
                승인 자료 {approvedKnowledge.length}개 · 예상 활용 여유 {remainingKnowledgeUses}회
                {knowledgeLevel !== "enough" && " · 새 인터뷰나 사례를 추가해 주세요."}
              </p>
            </div>
          </div>
          <Link href="/admin/knowledge" className="shrink-0 rounded-sm border border-current bg-white px-4 py-2 text-center text-sm font-bold">
            원천자료 추가하기
          </Link>
        </div>

        <EditorialSchedule brand={brand} hasKnowledge={remainingKnowledgeUses > 0} />
      </>
    );
  }

  const shown = posts.filter((post) => columnBrandOf(post.category) === brand && post.published === (tab === "publish"));
  return (
    <>
      <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold">{tab === "publish" ? "공개된 칼럼" : "확인할 칼럼"} {shown.length}편</h2>
          <p className="mt-1 text-sm text-[var(--muted)]">
            {tab === "publish"
              ? "홈페이지에 나와 있는 글입니다. 연필을 눌러 「공개하기」를 끄면 내려갑니다."
              : "아직 비공개인 글입니다. 연필을 눌러 읽고 고친 뒤 「공개하기」에 체크하고 저장하면 홈페이지에 나옵니다."}
          </p>
        </div>
        {tab === "write" && (
          <div className="flex flex-wrap gap-3">
            {/* AI 를 부르지 않고 직접 쓴 글을 올리는 길. 요금이 들지 않습니다. */}
            <Link href="/admin/columns/new" className="inline-flex h-11 items-center gap-2 border border-[var(--line)] bg-white px-5 font-bold">
              <PenLine size={18} /> 직접 쓴 원고
            </Link>
            <Link href={`/admin/columns/ai-new${brand === "design" ? "?brand=design" : ""}`} className="btn-gradient inline-flex h-11 items-center gap-2 px-5 font-bold text-white">
              <Bot size={18} /> AI 초안
            </Link>
          </div>
        )}
      </div>
      <div className="mt-5 overflow-x-auto border border-[var(--line)] bg-white">
        {shown.length === 0 ? (
          <p className="p-8 text-[var(--muted)]">{tab === "publish" ? "아직 공개된 칼럼이 없습니다." : "확인할 칼럼이 없습니다."}</p>
        ) : (
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-[var(--surface-strong)]">
              <tr><th className="p-4">제목</th><th className="p-4">유형</th><th className="p-4">상태</th><th className="p-4">작성일</th><th className="p-4">관리</th></tr>
            </thead>
            <tbody>
              {shown.map((post) => (
                <tr key={post.id} className="border-t border-[var(--line)]">
                  <td className="p-4"><p className="font-bold">{post.title}</p><p className="text-xs text-[var(--muted)]">/columns/{post.slug}</p></td>
                  <td className="p-4">{post.content_kind}</td>
                  <td className="p-4">
                    <span className="inline-flex items-center gap-1">{post.published ? <Eye size={15} /> : <EyeOff size={15} />}{post.published ? "공개" : "비공개"}</span>
                  </td>
                  <td className="p-4">{new Date(post.created_at).toLocaleDateString("ko-KR")}</td>
                  <td className="p-4">
                    <div className="flex gap-3">
                      <Link href={`/admin/columns/edit/${post.id}`} aria-label="수정"><Edit size={18} /></Link>
                      <button onClick={() => void remove(post)} aria-label="삭제"><Trash2 size={18} /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
