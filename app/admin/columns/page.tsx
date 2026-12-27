import { redirect } from "next/navigation";
import { channelHref } from "@/lib/admin-brands";

/** 칼럼 편집 화면이 돌아오는 예전 주소. 지금은 브랜드 아래 「홈페이지 칼럼」에서 봅니다. */
export default function AdminColumnsPage() {
  redirect(channelHref("consulting", "column", "write"));
}
