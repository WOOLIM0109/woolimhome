import type { Metadata } from "next";
import { notFound } from "next/navigation";
import PlannerPreview from "@/components/admin/planner/PlannerPreview";

export const metadata: Metadata = { title: "콘텐츠 편성 시험 화면", robots: { index: false, follow: false } };

/** 이 PC에서 눌러 보는 시험 화면입니다. 배포본에서는 열리지 않습니다. */
export default function PlannerPreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <PlannerPreview />;
}
