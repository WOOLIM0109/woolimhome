import { createAdminClient } from "@/lib/supabase/admin";
import { generateGeminiText } from "@/lib/gemini/client";
import { GEMINI_AUTOMATION_MODEL, runBudgetedGeminiAutomation } from "@/lib/gemini/automation";
import { answeredKeyword, interviewQuestionPrompt, parseInterviewQuestions, pickInterviewTopics } from "./interview";
import { loadSearchIntents } from "./search-intents";
import { koreaToday } from "./store";
import type { PlanTopic } from "./types";

type StoredQuestion = { keyword?: string };

async function planInterviewRows(status?: "pending") {
  let query = createAdminClient().from("column_interview_requests")
    .select("id,status,questions,created_at").eq("generation_metadata->>kind", "plan");
  if (status) query = query.eq("status", status);
  const { data, error } = await query.order("created_at", { ascending: false }).limit(50);
  if (error) throw new Error(error.message);
  return data || [];
}

function keywordsOf(rows: { questions: unknown }[]) {
  return [...new Set(rows.flatMap((row) => (Array.isArray(row.questions) ? row.questions as StoredQuestion[] : []))
    .map((question) => question.keyword).filter((keyword): keyword is string => Boolean(keyword)))];
}

/** 녹취록을 나눌 때 어느 글의 답인지 고를 목록. 최근 질문지까지 봅니다(완료 처리 뒤에 올려도 이어지게). */
export async function recentInterviewKeywords() {
  return keywordsOf((await planInterviewRows()).slice(0, 5));
}

/** 편성표에서 곧 나갈 글 열 편을 골라 질문지를 만듭니다. */
export async function createPlanInterviewRequest(actor: string) {
  const admin = createAdminClient();
  const today = koreaToday();
  const [plans, cards, asked] = await Promise.all([
    admin.from("content_plans").select("draft,approved,month").gte("month", today.slice(0, 7)),
    admin.from("column_expert_knowledge").select("topic").like("topic", "[%"),
    planInterviewRows(),
  ]);
  const error = plans.error || cards.error;
  if (error) throw new Error(error.message);
  // 승인된 달은 승인본을, 아직이면 초안을 봅니다. 인터뷰는 승인보다 먼저 준비해도 됩니다.
  const topics = (plans.data || []).flatMap((row) => (
    (Array.isArray(row.approved) && row.approved.length ? row.approved : row.draft) as PlanTopic[] || []));
  const intents = await loadSearchIntents(topics.map((topic) => topic.keyword || ""));
  const picked = pickInterviewTopics({
    topics, intents, today,
    askedKeywords: [...keywordsOf(asked), ...(cards.data || []).map((card) => answeredKeyword(card.topic) || "")],
  });
  if (!picked.length) return { created: false as const, reason: "편성표에 새로 물어볼 글이 없습니다. 다음 달 편성이 나오면 다시 눌러 주세요." };

  const { text } = await runBudgetedGeminiAutomation({
    operation: "plan-interview", actor, plannedCalls: 1, estimatedInputTokens: 5_000, estimatedOutputTokens: 6_000,
  }, () => generateGeminiText({
    model: GEMINI_AUTOMATION_MODEL,
    parts: [{ text: interviewQuestionPrompt(picked) }],
    generationConfig: { temperature: 0.4, maxOutputTokens: 12_000, responseMimeType: "application/json" },
    timeoutMs: 90_000,
  }));
  const questions = parseInterviewQuestions(text, picked);
  const day = (date: string) => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일`;
  const { data, error: insertError } = await admin.from("column_interview_requests").insert({
    expertise_area: "general",
    title: `${day(picked[0].date)}~${day(picked[picked.length - 1].date)} 글에 들어갈 인터뷰`,
    rationale: "곧 나갈 글을 검색하는 사람이 궁금해하는 것을 대표님께 여쭙니다. 답은 그 주제의 글에 먼저 들어갑니다.",
    recommended_minutes: Math.min(45, Math.max(15, questions.length * 4)),
    questions, status: "pending", created_by: actor,
    generation_metadata: { kind: "plan", model: GEMINI_AUTOMATION_MODEL },
  }).select().single();
  if (insertError) throw new Error(insertError.message);
  return { created: true as const, item: data };
}

/** 마지막으로 편성표 질문지를 만든 한국 날짜. */
export async function lastPlanInterviewDate() {
  const [latest] = await planInterviewRows();
  return latest ? koreaToday(new Date(latest.created_at as string)) : null;
}
