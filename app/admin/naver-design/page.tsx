import AdminPortal from "@/components/admin/AdminPortal";
import DesignBlogBoard from "@/components/admin/brand/DesignBlogBoard";

// 알림과 네이버웍스 연결이 이 주소로 돌아옵니다. 메뉴에서는 브랜드 아래 「블로그」로 엽니다.
export default function NaverDesignAdminPage() {
  return (
    <AdminPortal
      title="디자인 블로그"
      description="포트폴리오 선정과 이미지 제작 과정은 내부에서 처리하고, 대표님에게는 완성된 JPG·PNG와 본문만 검토 요청합니다."
    >
      <DesignBlogBoard />
    </AdminPortal>
  );
}
