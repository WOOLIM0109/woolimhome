import { programAdminRoute } from "@/lib/program-review/admin-route";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 자사(셀라벤토·울림컴퍼니) 요건을 관리자가 바로 고칩니다. 누가 고쳤는지 제안 이력에 남습니다. */
export async function POST(request: Request) {
  return programAdminRoute(request, (service, user, body) => service.saveSelfProfile(body, user.email ?? user.id));
}
