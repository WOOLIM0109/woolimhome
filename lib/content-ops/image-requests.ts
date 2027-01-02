import { createHash } from "node:crypto";

/**
 * 외주 작가에게 넘기는 「찾아주실 이미지」 목록 (2027-01-03).
 *
 * 글을 쓰는 AI는 이미지를 만들지 않아 외주 작가가 알아서 구해 넣고 있었습니다.
 * 어떤 장면을, 어디에서, 글의 어느 자리에 넣을지 적어 주면 헤매지 않습니다.
 *
 * AI에게는 자리와 출처를 번호로만 고르게 합니다. 글에 없는 소제목이나
 * 지어낸 주소가 외주 화면에 나가지 않게 하려는 것입니다.
 * 여기에는 지시문과 판정만 둡니다. AI를 부르는 일은 image-request-run 이 합니다.
 */

/** 글 한 편에 들어갈 이미지 수. 우리가 올린 이미지가 있으면 그만큼 덜 부탁합니다. */
export const IMAGES_PER_POST = 4;
export const MAX_IMAGE_REQUESTS = 3;
/** 같은 글에서 이만큼 실패하면 더 부르지 않습니다. */
export const MAX_IMAGE_REQUEST_ATTEMPTS = 3;

export type ImageRequest = {
  kind: "stock" | "capture";
  /** 들어갈 구간의 소제목. null 이면 첫 소제목 앞, 도입부입니다. */
  heading: string | null;
  what: string;
  /** 사진의 느낌. 캡처면 화면에서 담을 곳. */
  detail: string;
  /** 프리픽 검색어. 캡처면 비어 있습니다. */
  keywords: string[];
  /** 캡처할 공식 자료 주소. */
  url: string | null;
};

export type ImageRequestRecord = {
  /** 어떤 글과 이미지로 만든 목록인지. 글이 바뀌면 다시 만듭니다. */
  signature: string;
  status: "ready" | "failed";
  attempts: number;
  createdAt: string;
  requests: ImageRequest[];
  /** 우리가 올린 이미지를 넣을 곳. 이미지 id 별로 적습니다. */
  placements: Record<string, string | null>;
};

type OwnImage = { id: string; fileName: string; reading: string | null };

type Input = {
  title: string;
  bodyHtml: string;
  sourceUrls: string[];
  images: OwnImage[];
};

function plain(value: string) {
  return value
    .replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"").replace(/&#0?39;/g, "'").replace(/&amp;/g, "&")
    .replace(/\s+/g, " ").trim();
}

/** 글에 실제로 있는 소제목. */
export function bodyHeadings(bodyHtml: string) {
  return [...String(bodyHtml || "").matchAll(/<h2(?=[\s>])[^>]*>([\s\S]*?)<\/h2>/gi)]
    .map((match) => plain(match[1])).filter(Boolean);
}

function webSources(urls: string[]) {
  return urls.filter((url) => typeof url === "string" && /^https?:\/\//i.test(url));
}

export function requestCount(ownImages: number) {
  return Math.max(0, Math.min(MAX_IMAGE_REQUESTS, IMAGES_PER_POST - ownImages));
}

export function imageRequestSignature(input: Input) {
  return createHash("sha256")
    .update(JSON.stringify([input.title, input.bodyHtml, input.images.map((image) => image.id).sort()]))
    .digest("hex").slice(0, 24);
}

export const IMAGE_REQUEST_SCHEMA = {
  type: "OBJECT",
  properties: {
    requests: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          kind: { type: "STRING", enum: ["stock", "capture"] },
          section: { type: "INTEGER" },
          what: { type: "STRING" },
          detail: { type: "STRING" },
          keywords: { type: "ARRAY", items: { type: "STRING" } },
          source: { type: "INTEGER" },
        },
        required: ["kind", "section", "what", "detail", "keywords", "source"],
      },
    },
    placements: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { image: { type: "INTEGER" }, section: { type: "INTEGER" } },
        required: ["image", "section"],
      },
    },
  },
  required: ["requests", "placements"],
};

export function imageRequestPrompt(input: Input) {
  const count = requestCount(input.images.length);
  const sources = webSources(input.sourceUrls);
  return `네이버 블로그 글에 넣을 이미지를 외주 작가에게 부탁하려고 합니다. 아래 글을 읽고 부탁할 목록을 JSON으로 적어 주세요.

[부탁할 이미지]
- requests에 ${count}장을 적습니다.${count === 0 ? " 빈 배열로 둡니다." : ""}
- kind는 둘 중 하나입니다.
  - stock: 유료 사진 사이트 프리픽에서 찾을 사진. 글의 그 대목에서 말하는 장면을 고릅니다. 사람이 나오면 동양인으로 합니다.
  - capture: 아래 [공식 자료] 가운데 한 페이지의 화면 캡처. 많아야 1장이고, 공식 자료가 없으면 쓰지 않습니다. 그 페이지가 넣을 구간의 내용을 바로 보여 줄 때만 씁니다. 글 주제와 다른 자료이거나 맞는지 애매하면 stock으로 적습니다.
- what: 어떤 이미지인지 한 줄 (25자 안). 예: 서류를 보며 상담하는 두 사람
- detail: stock이면 사진의 느낌과 피할 것을 한 문장으로. capture면 화면에서 담으면 좋은 부분을 한 문장으로. 페이지에 꼭 있다고 단정하지 않습니다.
- keywords: stock이면 프리픽에서 그대로 검색할 영어 검색어 2개, 각각 2~5단어. capture면 빈 배열.
- source: capture면 [공식 자료] 번호, stock이면 0.
- section: 넣을 구간 번호. 서로 다른 구간에 나눠 넣습니다.
- 사업계획서, 확인서, 계약서, 고객 작업물처럼 우리 회사만 가진 자료는 부탁하지 않습니다.
- 실제 회사 이름, 로고, 유명인은 적지 않습니다.
- 뜻이 막연한 사진(악수, 전구, 성장 그래프)은 고르지 않습니다.
- 쉬운 한국어 존댓말로 짧게 적습니다.

[우리가 준비한 이미지의 자리]
- placements에 아래 이미지마다 가장 어울리는 구간 번호를 하나씩 적습니다. 없으면 빈 배열입니다.
${input.images.map((image, index) => `${index + 1}. ${image.fileName}${image.reading ? ` / 내용: ${image.reading.replace(/\s+/g, " ").slice(0, 300)}` : ""}`).join("\n") || "없음"}

[구간]
0. 도입부 (첫 소제목 앞)
${bodyHeadings(input.bodyHtml).map((heading, index) => `${index + 1}. ${heading}`).join("\n")}

[공식 자료]
${sources.map((url, index) => `${index + 1}. ${url}`).join("\n") || "없음"}

[글 제목]
${input.title}

[글]
${plain(input.bodyHtml.replace(/<h2/gi, "\n■ <h2").replace(/<\/h2>/gi, "</h2>: ")).slice(0, 9_000)}`;
}

const short = (value: unknown, limit: number) => (typeof value === "string" ? plain(value).slice(0, limit) : "");

/** AI의 답을 읽습니다. 글에 없는 자리, 목록에 없는 출처는 버립니다. 쓸 것이 없으면 null. */
export function readImageRequests(text: string, input: Input): Pick<ImageRequestRecord, "requests" | "placements"> | null {
  let parsed: { requests?: unknown; placements?: unknown };
  try {
    parsed = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    return null;
  }
  if (!parsed || !Array.isArray(parsed.requests)) return null;
  const headings = bodyHeadings(input.bodyHtml);
  const sources = webSources(input.sourceUrls);
  const sectionOf = (value: unknown): string | null | undefined =>
    value === 0 ? null : typeof value === "number" ? headings[value - 1] : undefined;

  const requests: ImageRequest[] = [];
  let captures = 0;
  for (const row of parsed.requests as Record<string, unknown>[]) {
    if (requests.length >= requestCount(input.images.length)) break;
    const heading = sectionOf(row?.section);
    const what = short(row?.what, 60);
    if (heading === undefined || !what) continue;
    const detail = short(row.detail, 160);
    if (row.kind === "capture") {
      const url = typeof row.source === "number" ? sources[row.source - 1] : undefined;
      if (!url || captures >= 1) continue;
      captures += 1;
      requests.push({ kind: "capture", heading, what, detail, keywords: [], url });
    } else if (row.kind === "stock") {
      const keywords = (Array.isArray(row.keywords) ? row.keywords : [])
        .map((keyword) => short(keyword, 60)).filter(Boolean).slice(0, 2);
      if (!keywords.length) continue;
      requests.push({ kind: "stock", heading, what, detail, keywords, url: null });
    }
  }
  // 글을 읽어 내려가는 순서대로 놓습니다.
  const order = (heading: string | null) => (heading === null ? -1 : headings.indexOf(heading));
  requests.sort((a, b) => order(a.heading) - order(b.heading));

  const placements: ImageRequestRecord["placements"] = {};
  for (const row of (Array.isArray(parsed.placements) ? parsed.placements : []) as Record<string, unknown>[]) {
    const image = typeof row?.image === "number" ? input.images[row.image - 1] : undefined;
    const heading = sectionOf(row?.section);
    if (image && heading !== undefined) placements[image.id] = heading;
  }
  if (!requests.length && requestCount(input.images.length) > 0) return null;
  return { requests, placements };
}

/** 다시 만들어야 하는지. 글이 그대로면 한 번만 만들고, 계속 실패하면 멈춥니다. */
export function needsImageRequests(record: ImageRequestRecord | null | undefined, signature: string) {
  if (!record || record.signature !== signature) return true;
  return record.status === "failed" && record.attempts < MAX_IMAGE_REQUEST_ATTEMPTS;
}

/** 외주 화면에 적을 자리. */
export function placeLabel(heading: string | null) {
  return heading === null ? "글 첫머리, 첫 소제목 바로 위" : `「${heading}」 소제목 아래`;
}

/** 외주 화면에 보낼 것만 고릅니다. 글을 고쳐 사라진 소제목을 가리키는 것은 뺍니다. */
export function partnerImageRequests(record: ImageRequestRecord | null | undefined, bodyHtml: string) {
  const headings = bodyHeadings(bodyHtml);
  const alive = (heading: string | null) => heading === null || headings.includes(heading);
  if (record?.status !== "ready") return { requests: [], places: {} as Record<string, string> };
  return {
    requests: record.requests.filter((request) => alive(request.heading)).map((request) => ({
      kind: request.kind, place: placeLabel(request.heading), what: request.what,
      detail: request.detail, keywords: request.keywords, url: request.url,
    })),
    places: Object.fromEntries(Object.entries(record.placements)
      .filter(([, heading]) => alive(heading)).map(([id, heading]) => [id, placeLabel(heading)])),
  };
}
