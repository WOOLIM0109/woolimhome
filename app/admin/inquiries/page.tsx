import AdminPortal from "@/components/admin/AdminPortal";
import InquiryBoard from "@/components/admin/inquiries/InquiryBoard";

export default function AdminInquiriesPage() {
  return (
    <AdminPortal
      title="문의 온 곳"
      description="어느 글을 보고 문의했는지 셉니다. 문의가 오는 주제를 다음 달 편성에 더 넣으려는 것입니다."
    >
      <InquiryBoard />
    </AdminPortal>
  );
}
