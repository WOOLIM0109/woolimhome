import AdminPortal from "@/components/admin/AdminPortal";
import ConsultingBlogBoard from "@/components/admin/brand/ConsultingBlogBoard";

// 알림과 네이버웍스 연결이 이 주소로 돌아옵니다. 메뉴에서는 브랜드 아래 「블로그」로 엽니다.
export default function NaverConsultingAdminPage() {
  return (
    <AdminPortal
      title="컨설팅 블로그"
      description="단순 정보형 주 3회와 울림의 소개·성과·노하우·칼럼형 콘텐츠 주 2회를 별도로 관리합니다."
    >
      <ConsultingBlogBoard />
    </AdminPortal>
  );
}
