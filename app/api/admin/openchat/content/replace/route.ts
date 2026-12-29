import { NextResponse } from "next/server";
import { authenticatedAdmin } from "@/lib/content-ops/data";
import { replaceAfternoonDraft } from "@/lib/openchat/operations";
import { kstDate } from "@/lib/openchat/utils";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * 「다른 주제」 버튼.
 *
 * 예전에는 화면에서 초안을 지운 뒤 다시 만들기만 해서, 버린 제목을 서버가
 * 몰랐고 같은 글이 그대로 다시 나왔습니다. 지우기와 다시 만들기를 한 자리에서
 * 처리하고, 버린 제목을 넘겨 건너뛰게 합니다.
 */
export async function POST(request: Request) {
  const user = await authenticatedAdmin();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const date = typeof body.date === "string" && body.date ? body.date : kstDate();
  try {
    const result = await replaceAfternoonDraft(date);
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "다른 주제를 만들지 못했습니다." },
      { status: 500 },
    );
  }
}
