import { createHash } from "node:crypto";
import { generateGeminiText } from "@/lib/gemini/client";
import { GEMINI_AUTOMATION_MODEL } from "@/lib/gemini/automation";
import { parseGeminiJson } from "@/lib/gemini/json";
import {
  normalizePostDetail,
  postDetailInputText,
  postDetailPrompt,
  POST_DETAIL_VERSION,
  type PostDetailSource,
  type StoredPostDetail,
} from "./post-detail";

/** 원문이 바뀌었는지 알아보는 표시입니다. 같은 원문·같은 판이면 다시 부르지 않습니다. */
export function postDetailInputHash(source: PostDetailSource, text: string) {
  return createHash("sha256")
    .update(JSON.stringify([POST_DETAIL_VERSION, source.title, source.sourceUrl, source.deadlineAt, text]))
    .digest("hex");
}

/** 공고 한 건의 상세 안내를 만듭니다. 쓸 만한 것이 없으면 null 입니다. */
export async function generatePostDetail(source: PostDetailSource): Promise<StoredPostDetail | null> {
  const text = postDetailInputText(source);
  if (!text.trim()) return null;
  const { text: answer } = await generateGeminiText({
    model: GEMINI_AUTOMATION_MODEL,
    parts: [{ text: postDetailPrompt(source, text) }],
    generationConfig: { responseMimeType: "application/json", maxOutputTokens: 8000 },
    timeoutMs: 120_000,
  });
  const detail = normalizePostDetail(parseGeminiJson<unknown>(answer), {
    sourceText: text,
    sourceUrl: source.sourceUrl,
  });
  if (!detail) return null;
  return {
    version: POST_DETAIL_VERSION,
    inputHash: postDetailInputHash(source, text),
    generatedAt: new Date().toISOString(),
    detail,
  };
}
