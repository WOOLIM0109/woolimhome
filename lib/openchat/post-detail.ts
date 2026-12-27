/**
 * 오전 게시문 상세 안내 만들기
 *
 * 담당자가 오픈채팅에 손으로 올리던 글은 공고마다
 *   💰 최대 금액 / 대상 / 지원내용 / 유형별 금액 / 신청기간·마감·방법·문의 / 공고·신청 링크
 * 를 담습니다. 목록에 보이는 짧은 요약으로는 이 내용을 쓸 수 없어,
 * 공고 매칭이 모아 둔 공고문·첨부 원문을 읽혀 한 건씩 만듭니다.
 *
 * 이 파일은 데이터베이스와 모델을 부르지 않습니다. 지시문을 만들고,
 * 모델이 돌려준 값을 믿을 수 있는 모양으로 거르는 일만 합니다.
 * 원문에 없는 링크는 버리고, 길이를 넘는 줄은 자릅니다.
 */
export const POST_DETAIL_VERSION = 1;

/** 한 공고에 읽힐 원문 최대 글자 수. 첨부가 길면 앞에서부터 이만큼만 읽힙니다. */
export const POST_DETAIL_SOURCE_LIMIT = 60_000;

export type PostDetailSource = {
  title: string;
  sourceUrl: string;
  deadlineAt: string | null;
  regions: string[] | null;
  requirements: Record<string, unknown> | null;
  /** 공고 본문과 첨부 글자. 앞에 둔 것부터 읽힙니다. */
  texts: Array<{ label: string; text: string }>;
};

export type PostDetailSection = { title: string; lines: string[] };

export type PostDetail = {
  region: string;
  name: string;
  headline: string;
  summaryMoney: string;
  money: string[];
  target: string;
  content: string[];
  sections: PostDetailSection[];
  notes: string[];
  period: string;
  deadlineTime: string;
  method: string;
  contact: string;
  applyUrl: string;
};

export type StoredPostDetail = {
  version: number;
  inputHash: string;
  generatedAt: string;
  detail: PostDetail;
};

/**
 * 모델에 읽힐 원문을 한 덩어리로 묶습니다. 원문이 바뀌었는지 알아보는 표시(hash)는
 * 서버 쪽(post-detail-run.ts)에서 붙입니다 — 이 파일은 관리자 화면에서도 불러 씁니다.
 */
export function postDetailInputText(source: PostDetailSource) {
  let remaining = POST_DETAIL_SOURCE_LIMIT;
  const parts: string[] = [];
  for (const item of source.texts) {
    const text = item.text.replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
    if (!text || remaining <= 0) continue;
    const piece = text.slice(0, remaining);
    parts.push(`### ${item.label}\n${piece}`);
    remaining -= piece.length;
  }
  return parts.join("\n\n");
}

/** 담당자가 실제로 올린 글의 한 꼭지입니다. 모양만 따르라고 보여 줍니다. */
const STYLE_EXAMPLE = `2. [전국] 2027년 중소기업 기술개발 지원사업(R&D) 통합공고

💰 창업성장 R&D 최대 4억 4,000만원
💰 수출지향형 기술개발 최대 10억원
💰 글로벌 TIPS 최대 60억원

▪ 대상
신기술·신제품 개발, 기존 제품 개선, 제조공정 혁신 등을 추진하는 중소기업

▪ 지원내용
연구개발비, 기술사업화, AI 기술개발, 연구인력 채용 및 신사업 전환 등

📍 주요 사업별 최대 지원금 및 접수 예정
- 창업성장 사전기획 2,000만원 / 6월
- 창업성장 R&D 4억 4,000만원 / 4월
- 수출지향형 기술개발 10억원 / 2·6월

※ 일반 연구개발과제 정부지원율 최대 75%, 기업부담금 25% 이상
※ 수출지향형 정부지원율 최대 65%

▪ 신청기간｜2027년 1월부터 사업별 순차 접수
▪ 마감｜세부사업별 별도 공고 예정
▪ 신청방법｜IRIS 온라인 접수`;

export function postDetailPrompt(source: PostDetailSource, inputText: string) {
  return `당신은 울림컴퍼니 오픈채팅방(중소기업·소상공인·창업자 대상)에 정부지원사업을 알리는 편집자다.
아래 공고 원문을 읽고, 담당자가 손으로 쓰던 글과 같은 모양의 안내 한 꼭지를 만들 재료를 JSON 으로 돌려준다.

[담당자 글 본보기 — 모양과 말투만 따른다. 내용은 이 공고와 무관하다]
${STYLE_EXAMPLE}

[돌려줄 JSON]
{
  "region": "지역 한 단어. 전국 공고면 \\"전국\\", 특정 시도면 \\"부산\\" \\"경기\\" 처럼. 입주 공간·센터처럼 그 지역에 와야 하는 사업은 그 시도",
  "name": "공고 이름. 해(2027년 등)는 남기고 '모집 공고', '공고', '(수정공고)' 같은 꼬리는 뗀다. 40자 이내",
  "headline": "오늘 글 맨 위에 쓸 한 줄 소개. 금액이 있으면 금액을 넣는다. 예) 2027년 스마트공장 최대 12억원! 30자 이내",
  "summary_money": "목록에 쓸 금액 한 줄. 유형이 여럿이면 ' / ' 로 두세 개. 예) 일반형 최대 2억원 / AX선도모델 최대 12억원. 금액이 없으면 무엇을 받는지 짧게. 40자 이내",
  "money": ["💰 줄로 쓸 것 1~3개. 예) 과제당 최대 1억 5,000만원 지원"],
  "target": "누가 신청할 수 있는지 한두 문장. 지역·업력·업종·규모 조건을 담는다",
  "content": ["지원내용. 한 줄짜리 문장 하나이거나, 항목이 여럿이면 2~6개"],
  "sections": [{"title": "본보기의 📍 처럼 따로 묶을 표. 유형별 금액·지원율, 지역별 지원율, 일정 등", "lines": ["한 줄씩, 8줄 이내"]}],
  "notes": ["※ 로 붙일 유의사항 0~4개. 자부담·중복신청 제한·필수 조건처럼 신청 전에 알아야 할 것"],
  "period": "신청기간. 예) 2026.12.15.~12.30. 원문에 없으면 빈 문자열",
  "deadline_time": "원문에 적힌 마감 시각만. 예) 오전 10:00, 17:00, 18시. 날짜는 쓰지 않는다. 시각이 없으면 빈 문자열",
  "method": "신청방법. 예) e나라도움 온라인 접수, 이메일 접수(주소)",
  "contact": "문의처. 기관명과 전화번호",
  "apply_url": "공고 링크와 다른 신청 사이트 주소가 원문에 있으면 그 주소. 없으면 빈 문자열"
}

[규칙]
- 원문에 있는 사실만 쓴다. 금액·비율·날짜·전화번호는 원문 숫자 그대로 쓴다. 없는 것을 지어내지 않는다.
- 금액은 '1억 5,000만원', '2억원', '5,000만원' 처럼 읽기 쉬운 한글 단위로 쓴다.
- 신청 대상인 기업 입장에서 쓴다. 기관 내부 절차, 평가 배점, 제출서류 목록은 넣지 않는다.
- sections 는 정말 표로 묶을 것이 있을 때만 0~3개. 없으면 빈 배열.
- 부산·울산·경남 지역별 지원율이 원문에 따로 있으면 sections 에 담는다.
- 문장 끝에 마침표를 찍지 않는다. "자세한 내용은 공고문 참조" 같은 안내는 쓰지 않는다.
- 선정이나 지원을 보장하는 표현은 쓰지 않는다.
- JSON 하나만 돌려준다.

[공고]
제목: ${source.title}
공고 링크: ${source.sourceUrl}
수집된 마감: ${source.deadlineAt || "없음"}
수집된 지역: ${(source.regions || []).join(", ") || "없음"}
뽑아 둔 요건: ${JSON.stringify(pickRequirements(source.requirements))}

[원문]
${inputText}`;
}

function pickRequirements(value: Record<string, unknown> | null) {
  if (!value) return null;
  const keys = ["regions", "target_types", "business_age", "support_amount_text", "self_pay_text", "deadline_at", "contact"];
  return Object.fromEntries(keys.filter((key) => value[key] !== null && value[key] !== undefined).map((key) => [key, value[key]]));
}

const URL_PATTERN = /https?:\/\/[^\s"'<>)\]]+/gi;

/** 한 줄을 다듬습니다. 링크와 원문 기호를 걷어내고 길면 자릅니다. */
export function tidyDetailLine(value: unknown, limit: number) {
  if (typeof value !== "string") return "";
  const text = value
    .replace(URL_PATTERN, "")
    .replace(/^[\s\-•ㅇ○◦*▪💰※📍]+/u, "")
    .replace(/[※]/g, "")
    .replace(/자세한\s*(?:내용|사항)[^\n]*참조/g, "")
    .replace(/\s+/g, " ")
    .replace(/[.。\s]+$/, "")
    .trim();
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit);
  const boundary = Math.max(cut.lastIndexOf(" "), cut.lastIndexOf(","));
  return `${(boundary > limit * 0.6 ? cut.slice(0, boundary) : cut).trim()}…`;
}

function lines(value: unknown, max: number, limit: number) {
  if (typeof value === "string") value = [value];
  if (!Array.isArray(value)) return [];
  return value.map((item) => tidyDetailLine(item, limit)).filter(Boolean).slice(0, max);
}

/** 마감 시각. "오전 10:00" "17:00" "18시" 처럼 시각만 남기고 날짜가 섞이면 버립니다. */
export function deadlineTime(value: unknown) {
  const text = tidyDetailLine(value, 20);
  if (!text || /\d+\s*[.\/월]\s*\d+/.test(text)) return "";
  return /^(?:오전|오후)?\s*\d{1,2}\s*(?::\s*\d{2}|시(?:\s*\d{1,2}\s*분)?)$/.test(text) ? text : "";
}

/** 신청기간. 담당자 글처럼 날짜 끝에 점을 둡니다 (2026.12.15.~12.30.). */
function periodText(value: unknown) {
  const text = tidyDetailLine(value, 60);
  return /\d$/.test(text) && /\d+\.\d+$/.test(text) ? `${text}.` : text;
}

/** 원문에 그대로 있는 주소만 신청 링크로 씁니다. 모델이 지어낸 주소가 나가면 안 됩니다. */
export function verifiedApplyUrl(value: unknown, sourceText: string, sourceUrl: string) {
  if (typeof value !== "string") return "";
  const url = value.trim().replace(/[.,)]+$/, "");
  if (!/^https?:\/\/[^\s]+$/i.test(url)) return "";
  const bare = (item: string) => item.replace(/^https?:\/\//i, "").replace(/\/+$/, "").toLowerCase();
  if (bare(url) === bare(sourceUrl)) return "";
  return sourceText.toLowerCase().includes(bare(url)) ? url : "";
}

/** 모델이 돌려준 값을 믿을 수 있는 모양으로 거릅니다. 쓸 것이 없으면 null 입니다. */
export function normalizePostDetail(value: unknown, context: { sourceText: string; sourceUrl: string }): PostDetail | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const sections = Array.isArray(record.sections)
    ? record.sections.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const section = item as Record<string, unknown>;
      const title = tidyDetailLine(section.title, 40);
      const body = lines(section.lines, 8, 80);
      return title && body.length ? [{ title, lines: body }] : [];
    }).slice(0, 3)
    : [];
  const detail: PostDetail = {
    region: tidyDetailLine(record.region, 8).replace(/[[\]]/g, ""),
    name: tidyDetailLine(record.name, 60),
    headline: tidyDetailLine(record.headline, 40),
    summaryMoney: tidyDetailLine(record.summary_money, 60),
    money: lines(record.money, 3, 60),
    target: tidyDetailLine(record.target, 220),
    content: lines(record.content, 6, 120),
    sections,
    notes: lines(record.notes, 4, 120),
    period: periodText(record.period),
    deadlineTime: deadlineTime(record.deadline_time),
    method: tidyDetailLine(record.method, 80),
    contact: tidyDetailLine(record.contact, 80),
    applyUrl: verifiedApplyUrl(record.apply_url, context.sourceText, context.sourceUrl),
  };
  // 대상도 지원내용도 금액도 없으면 짧은 모양으로 내보내는 편이 낫습니다.
  if (!detail.target && !detail.content.length && !detail.money.length) return null;
  return detail;
}

/** raw_payload 에 담아 둔 상세 안내를 꺼냅니다. 판이 바뀌었거나 모양이 틀리면 null 입니다. */
export function storedPostDetail(rawPayload: Record<string, unknown> | null | undefined): PostDetail | null {
  const stored = rawPayload?.postDetail as StoredPostDetail | undefined;
  if (!stored || stored.version !== POST_DETAIL_VERSION || !stored.detail) return null;
  return stored.detail;
}
