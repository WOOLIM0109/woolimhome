import { CONSULTATION_FOOTER } from "./config.ts";
import { storedPostDetail, type PostDetail } from "./post-detail.ts";
import type { OpenchatContentDraft, OpenchatProgram } from "./types";

/**
 * 오전 공고 게시문 만들기
 *
 * 예전에는 원문을 그대로 옮겨 붙였습니다.
 * ◾ 기호와 구분선, "※ 자세한 내용 공고문 참조" 같은 안내가 겹겹이 붙어
 * 한 건을 읽는 데도 화면을 여러 번 넘겨야 했습니다.
 *
 * 지금은 한 건을 다섯 줄 안쪽으로 줄입니다.
 *   제목 / 대상 / 지원 / 접수(이메일일 때만) / 마감 / 링크
 * 온라인 접수는 링크를 누르면 되므로 따로 적지 않습니다.
 */

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&nbsp;": " ",
};

/** 원문에 남은 HTML 기호를 사람이 읽는 글자로 되돌립니다. */
export function decodeEntities(value: string) {
  return value
    .replace(/&#(\d+);/g, (_match, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_match, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&[a-z]+;/gi, (entity) => ENTITIES[entity.toLowerCase()] ?? entity);
}

/** 게시판이 제목 뒤에 붙이는 표시. 공고 이름이 아닙니다. */
const BOARD_MARKS = /\s*(?:새로운\s*게시글|새\s*게시글|새글|\bNEW)\s*$/i;

/**
 * 제목에서 낫표와 군더더기를 걷어냅니다.
 *
 * 제목 전체를 감싼 괄호만 벗깁니다. 앞머리 [부산] 같은 지역 표시는 그대로 둡니다 —
 * 전에는 앞 괄호만 벗겨 "부산] 2026년 …" 처럼 반쪽이 남았습니다.
 */
export function cleanProgramTitle(value: string) {
  let text = decodeEntities(value)
    .replace(/[「」『』]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(BOARD_MARKS, "")
    .trim();
  const wrapped = text.match(/^[[【]\s*([^\][【】]+?)\s*[\]】]$/);
  if (wrapped) text = wrapped[1];
  // 앞머리 지역 표시는 [부산] 모양으로 맞춥니다.
  text = text.replace(/^[[【(]\s*([^\][【】()]{1,12}?)\s*[\]】)]\s*/, "[$1] ");
  return text.replace(/\s+/g, " ").trim();
}

/**
 * 원문 링크를 짧게 줄입니다.
 *
 * 기업마당 링크에는 빈 검색 조건이 열몇 개 붙어 몇 줄을 차지합니다.
 * 기업마당은 공고 번호(pblancId)만 있으면 열립니다. 다른 곳은 값이 빈 조건만 뺍니다.
 */
export function shortProgramUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return value;
  }
  if (/(^|\.)bizinfo\.go\.kr$/.test(url.hostname) && url.searchParams.get("pblancId")) {
    return `${url.origin}${url.pathname}?pblancId=${url.searchParams.get("pblancId")}`;
  }
  const kept = [...url.searchParams].filter(([, item]) => item !== "");
  if (kept.length === [...url.searchParams].length) return value;
  const query = kept.map(([key, item]) => `${encodeURIComponent(key)}=${encodeURIComponent(item)}`).join("&");
  return `${url.origin}${url.pathname}${query ? `?${query}` : ""}${url.hash}`;
}

/** 요약 한 줄. 원문 기호와 각주를 걷어내고 길면 자릅니다. */
export function compactSummary(value: string | null | undefined, limit = 120) {
  if (!value) return "";
  const text = decodeEntities(value)
    // 각주와 안내 문구는 게시문에서 뺍니다.
    .replace(/[※*]{1,2}\s*자세한[^\n]*/g, " ")
    .replace(/^\s*[-•]\s*/gm, " ")
    .replace(/[ㅇ○◦]\s*/g, " ")
    .replace(/\s*\*+\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit);
  const boundary = Math.max(cut.lastIndexOf(" "), cut.lastIndexOf(","));
  return `${(boundary > limit * 0.6 ? cut.slice(0, boundary) : cut).trim()}…`;
}

/** 접수 이메일. 온라인 접수는 링크로 갈음하므로 이메일만 남깁니다. */
export function applicationEmail(value: string | null | undefined) {
  if (!value) return "";
  return decodeEntities(value).match(/[\w.+-]+@[\w-]+\.[\w.-]+/)?.[0] || "";
}

/** 마감 표기. 8/26 처럼 짧게 쓰고, 시각이 있을 때만 시분을 붙입니다. 고객사 알림에서 씁니다. */
export function formatDeadline(value?: string | null) {
  if (!value) return "공고문 참조";
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return "공고문 참조";
  const parts = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    hour12: false,
  }).formatToParts(date);
  const valueOf = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value || "";
  const day = `${valueOf("month")}/${valueOf("day")}`;
  const hour = valueOf("hour");
  const minute = valueOf("minute");
  return hour === "00" && minute === "00" ? day : `${day} ${hour}:${minute}`;
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/**
 * 마감 표기. 직원분이 올리는 글과 같은 모양입니다 — 12.30.(수) 23:59
 * 올해가 아니면 앞에 해를 붙입니다(2027.01.06.(수) 17:00).
 * 한국 시각 자정이면 날짜만 씁니다.
 */
export function formatPostDeadline(value?: string | null, now = new Date()) {
  if (!value) return "공고문 참조";
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return "공고문 참조";
  const kst = new Date(date.valueOf() + 9 * 3600_000);
  const thisYear = new Date(now.valueOf() + 9 * 3600_000).getUTCFullYear();
  const pad = (number: number) => String(number).padStart(2, "0");
  const year = kst.getUTCFullYear();
  const day = `${year === thisYear ? "" : `${year}.`}${pad(kst.getUTCMonth() + 1)}.${pad(kst.getUTCDate())}.(${WEEKDAYS[kst.getUTCDay()]})`;
  const hour = kst.getUTCHours();
  const minute = kst.getUTCMinutes();
  return hour === 0 && minute === 0 ? day : `${day} ${pad(hour)}:${pad(minute)}`;
}

function appendConsultationFooter(content: string) {
  const trimmed = content.trim();
  if (trimmed.includes(CONSULTATION_FOOTER)) return trimmed;
  return `${trimmed}\n\n${CONSULTATION_FOOTER}`.trim();
}

export function formatProgramEntry(program: OpenchatProgram) {
  const lines = [cleanProgramTitle(program.title)];
  const target = compactSummary(program.applicant_summary);
  const support = compactSummary(program.support_summary);
  const email = applicationEmail(program.application_method);
  if (target) lines.push(`대상: ${target}`);
  if (support) lines.push(`지원: ${support}`);
  if (email) lines.push(`접수: ${email}`);
  lines.push(`마감: ${formatPostDeadline(program.deadline_at)}`);
  lines.push(shortProgramUrl(program.source_url));
  return lines.join("\n");
}

const RULE = "━━━━━━━━━━━━━━━";

/** 지역 꼬리표. 상세 안내 → 제목 앞머리 → 수집된 지역 순서로 봅니다. */
function regionTag(program: OpenchatProgram, detail: PostDetail | null) {
  const fromTitle = cleanProgramTitle(program.title).match(/^\[([^\]]+)\]/)?.[1];
  const region = detail?.region || fromTitle || (program.regions?.length === 1 ? program.regions[0] : "") || "전국";
  return `[${region}]`;
}

function programName(program: OpenchatProgram, detail: PostDetail | null) {
  return detail?.name || cleanProgramTitle(program.title).replace(/^\[[^\]]+\]\s*/, "");
}

/**
 * 마감. 날짜는 수집된 마감에서, 시각은 원문에 적힌 것이 있으면 그것을 씁니다.
 * 수집기는 시각을 모르면 23:59 로 두는데, 원문은 "오전 10:00" 마감인 경우가 있습니다.
 */
function deadlineText(program: OpenchatProgram, detail: PostDetail | null) {
  const formatted = formatPostDeadline(program.deadline_at);
  if (!detail?.deadlineTime || !program.deadline_at || formatted === "공고문 참조") return formatted;
  return `${formatted.replace(/\s+\d{2}:\d{2}$/, "")} ${detail.deadlineTime}`;
}

function overviewEntry(program: OpenchatProgram, index: number) {
  const detail = storedPostDetail(program.raw_payload);
  const money = detail?.summaryMoney || compactSummary(program.support_summary, 60);
  const lines = [`${index + 1}. ${regionTag(program, detail)} ${programName(program, detail)}`];
  if (money) lines.push(`💰 ${money}`);
  lines.push(`📅 마감｜${deadlineText(program, detail)}`);
  lines.push(shortProgramUrl(program.source_url));
  return lines.join("\n");
}

function detailEntry(program: OpenchatProgram, index: number) {
  const detail = storedPostDetail(program.raw_payload);
  const blocks: string[] = [`${index + 1}. ${regionTag(program, detail)} ${programName(program, detail)}`];
  if (!detail) {
    // 상세 안내를 아직 못 만든 공고는 예전처럼 짧게 씁니다. 게시가 멈추면 안 됩니다.
    const target = compactSummary(program.applicant_summary);
    const support = compactSummary(program.support_summary);
    if (target) blocks.push(`▪ 대상\n${target}`);
    if (support) blocks.push(`▪ 지원내용\n${support}`);
    const email = applicationEmail(program.application_method);
    blocks.push([`▪ 마감｜${deadlineText(program, null)}`, email ? `▪ 신청방법｜이메일 접수 (${email})` : ""]
      .filter(Boolean).join("\n"));
    blocks.push(`🔗 공고 링크\n${shortProgramUrl(program.source_url)}`);
    return blocks.join("\n\n");
  }
  if (detail.money.length) blocks.push(detail.money.map((line) => `💰 ${line}`).join("\n"));
  if (detail.target) blocks.push(`▪ 대상\n${detail.target}`);
  if (detail.content.length) {
    blocks.push(`▪ 지원내용\n${detail.content.length === 1 ? detail.content[0] : detail.content.map((line) => `- ${line}`).join("\n")}`);
  }
  for (const section of detail.sections) {
    blocks.push(`📍 ${section.title}\n${section.lines.map((line) => `- ${line}`).join("\n")}`);
  }
  if (detail.notes.length) blocks.push(detail.notes.map((line) => `※ ${line}`).join("\n"));
  const facts = [
    detail.period ? `▪ 신청기간｜${detail.period}` : "",
    `▪ 마감｜${deadlineText(program, detail)}`,
    detail.method ? `▪ 신청방법｜${detail.method}` : "",
    detail.contact ? `▪ 문의｜${detail.contact}` : "",
  ].filter(Boolean);
  blocks.push(facts.join("\n"));
  blocks.push(`🔗 공고 링크\n${shortProgramUrl(program.source_url)}`);
  if (detail.applyUrl) blocks.push(`🔗 신청 링크\n${detail.applyUrl}`);
  return blocks.join("\n\n");
}

/**
 * 담당자가 손으로 올리던 글과 같은 모양의 오전 게시문입니다.
 *
 *   ✅ 머리글 → 📢 한 줄 소개 → 📌 한눈에 보기 → 📋 상세 안내 → 상담 문구
 *
 * 상세 안내가 하나도 없으면(모델 실패·원문 없음) 예전 짧은 모양으로 냅니다.
 */
export function formatMorningPost(programs: OpenchatProgram[], date: string) {
  if (!programs.some((program) => storedPostDetail(program.raw_payload))) return formatShortMorningPost(programs, date);
  const weekday = WEEKDAYS[new Date(`${date}T12:00:00+09:00`).getUTCDay()];
  const header = `✅ ${date.replaceAll("-", ". ")}.(${weekday}) 지원사업 정보`;
  const headline = programs.map((program) => storedPostDetail(program.raw_payload)?.headline).find(Boolean);
  const parts = [header];
  if (headline) parts.push(`📢 ${headline}`);
  parts.push(`${RULE}\n📌 오늘의 지원사업 한눈에 보기\n${RULE}`);
  parts.push(programs.map(overviewEntry).join("\n\n"));
  parts.push(`${RULE}\n📋 지원사업별 상세 안내\n${RULE}`);
  parts.push(programs.map(detailEntry).join(`\n\n${RULE}\n\n`));
  parts.push(RULE);
  return appendConsultationFooter(parts.join("\n\n"));
}

/** 예전 짧은 모양. 상세 안내가 없을 때 씁니다. */
export function formatShortMorningPost(programs: OpenchatProgram[], date: string) {
  // 직원분 글과 같은 머리글입니다 — ✅ 2026. 12. 24.(목) 지원사업 정보
  const weekday = WEEKDAYS[new Date(`${date}T12:00:00+09:00`).getUTCDay()];
  const header = `✅ ${date.replaceAll("-", ". ")}.(${weekday}) 지원사업 정보`;
  const entries = programs.map(formatProgramEntry);
  return appendConsultationFooter(`${header}\n\n${entries.join("\n\n")}`);
}

export function formatAfternoonPost(draft: OpenchatContentDraft) {
  return appendConsultationFooter(draft.body);
}
