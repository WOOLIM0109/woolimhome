import AdminPortal from "@/components/admin/AdminPortal";
import KeywordBoard from "@/components/admin/keywords/KeywordBoard";

export default function AdminKeywordsPage() {
  return (
    <AdminPortal
      title="검색어 보고서"
      description="우리 검색어를 사람들이 얼마나 찾는지, 새로 다룰 검색어가 있는지 봅니다. 매달 18일쯤 새로 조회합니다."
    >
      <KeywordBoard />
    </AdminPortal>
  );
}
