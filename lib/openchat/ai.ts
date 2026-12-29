import { pickAfternoonTopic, renderAfternoonBody, type TopicUsage } from "./afternoon-topics";
import { AFTERNOON_THEMES } from "./config";
import { assessHistoricalSimilarity } from "./novelty";
import type { CollectedProgram } from "./types";

export type ProgramAnalysis = {
  sourceKey: string;
  externalId?: string | null;
  title: string;
  url: string;
  keep: boolean;
  exclusionReason?: string;
  applicantSummary: string;
  supportSummary: string;
  applicationMethod: string;
  applicationPeriodText: string;
  startsAt?: string | null;
  deadlineAt?: string | null;
  regions: string[];
  categories: string[];
  priority: number;
};

function fallbackProgramAnalysis(program: CollectedProgram): ProgramAnalysis {
  const payload = program.sourcePayload || {};
  const title = program.title;
  const applicantText = program.applicantSummary || "";
  const otherPlace = /(서울|경기|인천|대전|대구|광주|세종|강원|충북|충남|전북|전남|경북|제주|구미|이천|하남|화성)/i;
  const directOtherRegion = new RegExp(`${otherPlace.source}(?:시|도)?\\s*(?:내|관내)?\\s*(?:소재|거주|주소|사업장|본사|이전)`, "i").test(applicantText);
  const regionalCenterRelocation = /(본점|주소지).{0,60}(센터|창업보육)|센터.{0,60}(본점|주소지)/i.test(applicantText)
    && !/(부산|울산|경남|창원|김해|양산|진주|거제|통영)/i.test(`${title} ${applicantText}`);
  const otherRegion = directOtherRegion || regionalCenterRelocation;
  const unsupportedEvent = /(시상|유공포상|아이디어\s*공모전|설명회|세미나|포럼)/.test(title)
    && !/(지원금|사업화|R&D|연구개발|바우처|정책자금|시제품)/i.test(title);
  const region = /부산/.test(title) || program.sourceKey.startsWith("busan") ? "부산"
    : /울산/.test(title) ? "울산"
      : /경남|창원/.test(title) ? "경남"
        : "전국";
  const applicant = program.applicantSummary || (typeof payload.sprtBizTrgtNm === "string" ? payload.sprtBizTrgtNm
    : typeof payload.applicantType === "string" ? payload.applicantType
      : "");
  const purpose = program.supportSummary || (typeof payload.txtDc === "string" ? payload.txtDc
    : typeof payload.category === "string" ? `${payload.category} 분야 지원`
      : "");
  const sourcePriority: Record<string, number> = {
    kstartup: 10,
    bizinfo: 15,
    busanstartup: 25,
    btp: 30,
    fanfandaero: 35,
  };
  return {
    sourceKey: program.sourceKey,
    externalId: program.externalId,
    title,
    url: program.url,
    keep: !otherRegion && !unsupportedEvent,
    exclusionReason: otherRegion ? "부울경 외 지역 한정 공고" : unsupportedEvent ? "지원 없는 행사·포상 공고" : "",
    applicantSummary: applicant ? `- ${applicant.replace(/^-\s*/, "")}` : "",
    supportSummary: purpose ? `- ${purpose.replace(/^-\s*/, "")}` : "",
    applicationMethod: program.applicationMethod || "",
    applicationPeriodText: program.applicationPeriodText || (payload.rcritEndChk === "Y" ? "-공고일로부터 예산 소진 시까지" : ""),
    startsAt: program.startsAt,
    deadlineAt: program.deadlineAt,
    regions: [region],
    categories: [],
    priority: sourcePriority[program.sourceKey] || (region === "전국" ? 50 : 40),
  };
}

export function analyzeProgramDeterministically(program: CollectedProgram) {
  return fallbackProgramAnalysis(program);
}

export async function analyzePrograms(programs: CollectedProgram[], options?: { useGoogleSearch?: boolean }) {
  void options;
  return programs.map(fallbackProgramAnalysis);
}

async function verifiedUrls(urls: string[]) {
  const verified: string[] = [];
  for (const value of urls.slice(0, 4)) {
    try {
      const url = new URL(value);
      const response = await fetch(url, {
        method: "GET",
        redirect: "follow",
        headers: { "User-Agent": "Mozilla/5.0 (compatible; WoolimLinkChecker/1.0)" },
        signal: AbortSignal.timeout(15_000),
      });
      if (response.ok) verified.push(response.url || url.toString());
    } catch {
      // Unreachable links are intentionally omitted.
    }
  }
  return [...new Set(verified)];
}

type HistoryItem = {
  id: string;
  published_on: string | null;
  title: string;
  summary: string;
  keywords: string[];
};

/**
 * 오후 콘텐츠 초안을 만듭니다.
 *
 * 비용 보호 모드(2026-08)부터 Gemini를 부르지 않고 주제 보관함에서 고릅니다.
 * excludeTitles 는 「다른 주제」로 이미 버린 제목입니다. 같은 글이 다시
 * 나오지 않게 건너뜁니다.
 */
export async function generateAfternoonContent({
  weekday,
  history,
  usage = [],
  excludeTitles = [],
}: {
  date: string;
  weekday: number;
  history: HistoryItem[];
  usage?: TopicUsage[];
  excludeTitles?: string[];
}) {
  const theme = AFTERNOON_THEMES[weekday] || "대표자 실무 정보";
  const usedBefore = usage.length
    ? usage
    : history.map((item) => ({ title: item.title, usedOn: item.published_on }));
  const picked = pickAfternoonTopic({ weekday, usage: usedBefore, excludeTitles });
  const topic = picked.topic;
  const draft = {
    title: topic.title,
    body: renderAfternoonBody(topic),
    referenceUrls: await verifiedUrls(topic.referenceUrls),
    keywords: topic.keywords.slice(0, 10),
    reason: [
      `주제 보관함에서 골랐습니다(${theme} ${picked.poolSize}개 중).`,
      picked.scope === "weekday" ? "" : picked.scope === "all"
        ? "요일 주제를 모두 건너뛰어 다른 요일 주제까지 넓혔습니다."
        : "건너뛸 주제만 남아 가장 오래전에 쓴 주제를 다시 골랐습니다.",
      picked.reused ? "이전에 사용한 주제입니다." : "아직 사용하지 않은 주제입니다.",
      excludeTitles.length ? `건너뛴 주제 ${excludeTitles.length}개.` : "",
    ].filter(Boolean).join(" "),
  };
  const similarity = assessHistoricalSimilarity(draft, history.map((item) => ({
    id: item.id,
    title: item.title,
    summary: item.summary,
    keywords: item.keywords,
  })));
  return { ...draft, theme, similarity, topicId: topic.id, topicScope: picked.scope };
}
