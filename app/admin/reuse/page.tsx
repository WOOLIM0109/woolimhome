import AdminPortal from "@/components/admin/AdminPortal";
import ReuseBoard from "@/components/admin/reuse/ReuseBoard";

export default function AdminReusePage() {
  return (
    <AdminPortal
      title="다른 채널에 다시 쓰기"
      description="승인된 블로그 글을 인스타그램, 스레드, 홈페이지 칼럼에 맞게 다시 씁니다. 자동으로 올라가지 않습니다."
    >
      <ReuseBoard />
    </AdminPortal>
  );
}
