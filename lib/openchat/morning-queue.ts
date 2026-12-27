// 오전 오픈챗에 내보낼 공고를 고르는 부분입니다. 데이터베이스를 건드리지
// 않습니다 — 그래야 시험에서 그대로 불러 확인할 수 있습니다.
//
// 줄을 채우는 쪽은 lib/openchat/operations.ts 의 queueMorningPrograms 입니다.
import { normalizeText } from "./utils.ts";

type QueueCandidate = {
  id: string;
  title?: string | null;
  applicant_summary?: string | null;
  deadline_at?: string | null;
  raw_payload?: Record<string, unknown> | null;
};

/**
 * 지원사업이 아닌 공고인지 제목으로 봅니다.
 *
 * 2026-12-28 게시문에 회계법인 모집, 대·중견기업 추천, 평가위원 모집,
 * 콜센터 용역 입찰이 섞여 나갔습니다. 오픈채팅방 손님(중소기업·창업자)이
 * 신청할 수 있는 지원사업이 아닙니다.
 *
 * 줄에 세우지 않을 뿐 상태는 바꾸지 않습니다 — 공고 매칭은 따로 봅니다.
 */
const NOT_SUPPORT = [
  /(?:평가|심사|자문|운영)\s*위원/,
  /(?:수행|운영|주관|전담|위탁|협력|전문|협약|교육)\s*기관\s*(?:\(?\s*사\s*\)?\s*)?(?:모집|선정|공모)/,
  /(?:수행|운영|대행)사\s*(?:모집|선정|공모)/,
  /용역|입찰|제안서|제안요청|우선협상/,
  /(?:회계|법무|세무|노무)\s*법인/,
  /(?:대ㆍ|대·|대\s*)?중견\s*기업\s*추천/,
  // "청년 채용 지원사업" 은 지원사업입니다. 기관이 제 직원을 뽑는 공고만 거릅니다.
  /(?:직원|계약직|정규직|기간제|임기제|공무직)\s*(?:근로자\s*)?(?:공개\s*)?채용|직원\s*모집|강사\s*(?:풀\s*)?모집|멘토\s*(?:단\s*)?모집|코디네이터\s*모집/,
  /선정\s*결과|최종\s*선정|합격자|결과\s*(?:발표|공고|안내)/,
];

export function notSupportProgram(title: string | null | undefined) {
  const text = normalizeText(title || "");
  return NOT_SUPPORT.some((pattern) => pattern.test(text));
}

/**
 * 줄에 세울 공고를 고릅니다. 데이터베이스를 건드리지 않는 순수한 부분이라
 * 따로 떼어 두었습니다 — 여기서 틀리면 그날 게시문이 비거나 지난 공고가 나갑니다.
 */
export function pickQueueCandidates(
  rows: QueueCandidate[], options: { now: number; limit: number; carried: number },
) {
  const ready = rows.filter((row) => {
    const deadline = row.deadline_at ? Date.parse(row.deadline_at) : null;
    // 마감이 지난 것과 날짜를 못 읽는 것은 내보내지 않습니다.
    if (row.deadline_at && (deadline === null || Number.isNaN(deadline) || deadline < options.now)) return false;
    if (notSupportProgram(row.title)) return false;
    // 신청대상이 비어 있으면 게시문이 빈칸으로 나갑니다. 그것만 걸러 냅니다.
    //
    // ★ 글자 수로 걸러서는 안 됩니다. 수집기가 적는 신청대상은 짧습니다 —
    //   "부산 · 중소기업"(9자), "전국 · 중소기업"(9자) 처럼. 2026-11-07 에
    //   열 글자를 기준으로 뒀다가 운영 후보 92건 중 27건이 빠지는 것을 보고
    //   고쳤습니다. 빠진 것이 하필 부산·전국 중소기업 공고였습니다.
    //
    //   줄에 세운 공고는 대표님이 보고 승인해야 나갑니다. 그러니 애매한
    //   것은 보여 드리고 고르시게 하는 편이 낫습니다. 여기서 미리 버리면
    //   그 공고는 눈에 띄지도 않습니다.
    return normalizeText(row.applicant_summary || "").length > 0;
  });
  // 행사·교육으로 보이는 것은 뒤로 밉니다. 버리지는 않습니다.
  // (sort 는 같은 값끼리 순서를 지키므로, 들어온 마감 순서가 그대로 남습니다.)
  const ordered = [...ready].sort((left, right) =>
    Number(Boolean((left.raw_payload || {}).event_like)) - Number(Boolean((right.raw_payload || {}).event_like)));
  // 하루 건수보다 넉넉히 세워 둡니다. 겹치는 것을 골라내고 남는 것은 다음 영업일로 넘어갑니다.
  // 이월된 것이 이미 자리를 차지하고 있으면 그만큼 적게 세웁니다.
  const room = Math.max(0, options.limit * 4 - options.carried);
  return {
    picked: ordered.slice(0, room),
    skippedNoApplicant: rows.filter((row) => !normalizeText(row.applicant_summary || "").length).length,
    skippedNotSupport: rows.filter((row) => notSupportProgram(row.title)).length,
  };
}
