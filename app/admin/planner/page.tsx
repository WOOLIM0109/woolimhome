import AdminPortal from "@/components/admin/AdminPortal";
import PlannerWorkspace from "@/components/admin/planner/PlannerWorkspace";

export default function AdminPlannerPage() {
  return (
    <AdminPortal
      title="콘텐츠 편성"
      description="이번 주에 바꿀 것을 고르고, 한 달 글 주제를 정합니다. 직원이 올리면 대표가 최종 승인합니다."
    >
      <PlannerWorkspace />
    </AdminPortal>
  );
}
