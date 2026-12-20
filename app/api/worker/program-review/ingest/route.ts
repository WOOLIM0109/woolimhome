import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkIngestRequest } from "@/lib/program-review/ingest-auth";
import {
  IngestError,
  ingestPrograms,
  parseIngestBody,
} from "@/lib/program-review/worker-ingest";
import { foldDuplicatePrograms } from "@/lib/program-review/dedupe-fold";
import { latestMatchRegions } from "@/lib/program-review/profiles-run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * 대표 PC 수집기가 공고를 올리는 통로입니다.
 *
 * 인증은 `x-woolim-worker-id` + Bearer 이고, 열쇠 명단은 **이 통로 전용**입니다
 * (`INGEST_WORKER_SECRETS`). 포트폴리오 목업 PC 들과 명단을 나눠 쓰지 않습니다 —
 * 까닭은 `lib/program-review/ingest-auth.ts` 주석에 적혀 있습니다.
 * 하는 일과 지키는 선은 `lib/program-review/worker-ingest.ts` 주석에 적혀 있습니다.
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const gate = checkIngestRequest(request.headers, body);
  if (!gate.ok) {
    // ★ 흔적을 남깁니다. 2026-12-08 부터 13일 동안 수집기가 날마다 막혔는데
    //   서버 쪽에는 아무 기록도 없었습니다 — 막힌 것을 아무도 보지 못한 것이
    //   멈춤보다 더 아팠습니다. 열쇠 값은 적지 않고, 이름과 까닭만 적습니다.
    console.error(gate.status === 503
      ? "[program-ingest] INGEST_WORKER_SECRETS 가 비어 있어 받지 못했습니다"
      : `[program-ingest] 받지 못했습니다 (${gate.status} ${gate.error})`);
    return NextResponse.json(
      { error: gate.error },
      { status: gate.status, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  try {
    const payload = parseIngestBody(body);
    const admin = createAdminClient();
    const result = await ingestPrograms(payload, { admin });
    // ★ 받아 넣은 뒤에 같은 공고 두 줄을 한 줄로 접습니다.
    // 같은 사업이 기업마당·K-Startup 두 곳에서 올라오면 두 줄이 되고, 아침
    // 정독 목록에 둘 다 떠서 사람이 같은 공고를 두 번 읽습니다. 규칙과 어느
    // 줄을 남길지는 `lib/program-review/dedupe-fold.ts` 에 적혀 있습니다.
    //
    // 접기가 깨져도 받아 넣은 것은 살립니다 — 여기서 터뜨리면 수집기가
    // 보낸 공고가 들어갔는지 알 수 없게 됩니다.
    let folded: Awaited<ReturnType<typeof foldDuplicatePrograms>> | null = null;
    try {
      folded = await foldDuplicatePrograms({ admin });
    } catch (error) {
      console.error("[program-ingest] 중복 접기 실패:",
        error instanceof Error ? error.message.slice(0, 300) : "알 수 없는 오류");
    }
    // ★ 판정 대상 고객사의 지역을 같이 알려 줍니다 (읽기만, 못 만들면 뺍니다).
    // 수집기는 이 지역의 공고를 건너뛰지 않습니다 — 다른 지역에 새 고객사가 생기면
    // 그 지역 공고가 다음 밤부터 올라옵니다. `latestMatchRegions` 주석 참고.
    const matchRegions = await latestMatchRegions(admin);
    return NextResponse.json(
      { worker: gate.worker.id, ...result, ...(folded ? { duplicates: folded } : {}),
        ...(matchRegions ? { match_regions: matchRegions } : {}) },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    if (error instanceof IngestError) {
      // 어디가 틀렸는지 알려 줍니다. 조용히 깨지면 수집기가 계속 틀린 것을 보냅니다.
      return NextResponse.json(
        { error: error.code, ...(error.detail ? { detail: error.detail } : {}) },
        { status: error.status, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    // 흔적을 남깁니다. 로그가 없으면 운영에서 원인을 알 수 없습니다.
    // 응답에는 내보내지 않습니다 (안쪽 사정이 밖으로 나가면 안 됩니다).
    console.error("[program-ingest] 실패:",
      error instanceof Error ? error.message.slice(0, 300) : "알 수 없는 오류");
    return NextResponse.json({ error: "INGEST_FAILED" }, { status: 500 });
  }
}
