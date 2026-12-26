import { AI_OUTPUT_LIMITS } from "@/lib/ai-budget";
import { generateGeminiText } from "@/lib/gemini/client";
import {
  applyConsistencyFixes, CONSISTENCY_SCHEMA, consistencyPrompt, consistencyTimeout, readConsistencyText, skippedConsistency, sentencesOf, termsOutsidePolicy, unsupportedNumbers,
  type ConsistencyRecord,
} from "./consistency-check";
import { unsupportedScreening } from "./screening-claims";

type Input = Parameters<typeof consistencyPrompt>[0];

/**
 * 다 쓴 글의 앞뒤를 한 번 더 봅니다. 블로그와 칼럼이 함께 씁니다.
 *
 * 실패해도 던지지 않습니다. 이미 요금을 내고 쓴 글을 확인 때문에 잃으면 안 됩니다.
 * 못 봤으면 못 봤다고 남겨, 검토하는 사람이 직접 보게 합니다.
 */
export async function runConsistencyCheck<T extends Input["draft"]>(input: Omit<Input, "draft" | "today"> & {
  draft: T;
  deadlineAt: number;
  /** 고친 글을 받아들일지. 전에 없던 문제가 생기면 그 문장은 사람에게 넘깁니다. */
  accept: (draft: T) => boolean;
  /** 확인 뒤에도 자료에 없는 숫자가 남으면 사람에게 보여 줍니다. */
  flagNumbers?: boolean;
  /** 소식지 자료. 맞는 자료가 없으면 빈 글을 넘깁니다. 여기 없는 금액·기간·비율이 글에 있으면 공고와 대조하라고 남깁니다. */
  policy?: string;
}): Promise<{ draft: T; record: ConsistencyRecord }> {
  const { draft: original, facts, accept } = input;
  const timeoutMs = consistencyTimeout(input.deadlineAt);
  if (!timeoutMs) return { draft: original, record: skippedConsistency("글을 쓰는 데 시간이 다 되어 확인하지 못했습니다.") };
  try {
    const { text: raw, finishReason } = await generateGeminiText({
      parts: [{
        text: consistencyPrompt({
          draft: original,
          keyword: input.keyword,
          intent: input.intent,
          facts,
          official: input.official,
          today: new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" }),
        }),
      }],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: CONSISTENCY_SCHEMA,
        maxOutputTokens: AI_OUTPUT_LIMITS.consistencyCheck,
        temperature: 0.2,
      },
      timeoutMs,
      attempts: 1,
    });
    const findings = readConsistencyText(raw);
    if (!findings) {
      console.error(`[앞뒤 확인] 답을 읽지 못함: ${finishReason || "끝난 까닭 없음"}, ${raw.length}자, 첫 글자 ${raw.slice(0, 1)}`);
      return { draft: original, record: skippedConsistency("확인 결과를 읽지 못했습니다.") };
    }
    const { draft, fixed, open } = applyConsistencyFixes(original, findings, facts, accept);
    if (input.flagNumbers) {
      const listed = open.map((item) => item.quote.replace(/<[^>]+>/g, "")).join("\n");
      for (const item of unsupportedNumbers(draft, facts)) {
        if (listed.includes(item.sentence) || open.some((other) => other.quote === item.sentence)) continue;
        open.push({ kind: "unsupported", quote: item.sentence, fix: "", why: `「${item.value}」의 근거를 자료에서 찾지 못했습니다.` });
      }
    }
    if (input.official !== undefined) {
      // 제목은 자동으로 못 고칩니다. 제목에 남은 것은 문장 없이 알립니다.
      for (const item of unsupportedScreening([...sentencesOf(draft), draft.title], input.official)) {
        const inTitle = item.sentence === draft.title;
        if (!inTitle && open.some((other) => other.quote.replace(/<[^>]+>/g, "") === item.sentence)) continue;
        open.push({
          kind: "unsupported", quote: inTitle ? "" : item.sentence, fix: "",
          why: `${inTitle ? "제목에 있는 " : ""}「${item.label}」은 공고나 공식 자료에서 확인하지 못했습니다. 이 사업의 올해 공고에 없으면 지워 주세요.`,
        });
      }
    }
    if (input.policy === "") {
      const values = termsOutsidePolicy(draft, "");
      if (values.length) {
        open.push({
          kind: "unsupported", quote: values[0].sentence, fix: "",
          why: `소식지에 이 사업의 자료가 없어 조건을 견주지 못했습니다. 글에 있는 금액과 기간(${values.map((item) => item.value).slice(0, 8).join(", ")})을 올해 공고와 대조해 주세요.`,
        });
      }
    } else if (input.policy) {
      for (const item of termsOutsidePolicy(draft, input.policy)) {
        if (open.some((other) => other.quote.replace(/<[^>]+>/g, "") === item.sentence)) continue;
        open.push({ kind: "unsupported", quote: item.sentence, fix: "", why: `「${item.value}」은 소식지 자료에 없는 조건입니다. 올해 공고와 대조해 주세요.` });
      }
    }
    return { draft, record: { status: "checked", checkedAt: new Date().toISOString(), fixed, open } };
  } catch {
    return { draft: original, record: skippedConsistency("AI가 답하지 않아 확인하지 못했습니다.") };
  }
}
