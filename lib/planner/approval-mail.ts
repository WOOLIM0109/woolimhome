// 테스트가 이 파일을 그대로 실행합니다. @/ 별칭 대신 상대 경로를 씁니다.
import { planDifferences } from "./board.ts";
import type { MonthlyPlan, WeeklyBoard } from "./types.ts";

/**
 * 직원이 승인을 올렸을 때 대표에게 보내는 메일.
 *
 * 올린 것을 대표가 모르면 편성이 며칠씩 멈춰 있습니다. 메일이 안 가도 올린 것은 그대로 남습니다.
 */
const PLANNER_URL = "https://woolim-site.vercel.app/admin/planner";
const LISTED = 8;

export type ApprovalMail = { subject: string; text: string };
export type MailResult = "sent" | "off" | "failed";

function month(value: string) {
  return `${Number(value.slice(5, 7))}월`;
}

function body(lines: string[], opinion?: string) {
  const shown = lines.slice(0, LISTED).map((line) => `- ${line}`);
  if (lines.length > LISTED) shown.push(`- 그 밖에 ${lines.length - LISTED}개`);
  return [
    "직원이 승인을 올렸습니다.", "", ...shown,
    ...(opinion?.trim() ? ["", `직원 의견: ${opinion.trim()}`] : []),
    "", "아래에서 보고 승인하거나 돌려보내실 수 있습니다.", PLANNER_URL,
  ].join("\n");
}

/** 승인을 올린 동작이 아니면 null. */
export function approvalMail(action: string, result: { plan: MonthlyPlan | null; board: WeeklyBoard | null }): ApprovalMail | null {
  if (action === "submit-plan" && result.plan?.stage === "owner") {
    const plan = result.plan;
    const changes = planDifferences(plan);
    if (!plan.approved.length) {
      return {
        subject: `[승인 요청] ${month(plan.month)} 발행 일정 (글 ${plan.draft.length}편)`,
        text: body(plan.draft.map((topic) => `${Number(topic.date.slice(8))}일 ${topic.title}`)),
      };
    }
    const label = { changed: "바꿈", removed: "뺌", added: "넣음" } as const;
    return {
      subject: `[승인 요청] ${month(plan.month)} 발행 일정, 바뀐 글 ${changes.length}편`,
      text: body(changes.map((item) => {
        const topic = item.after || item.before;
        return `${label[item.type]}: ${Number(topic?.date.slice(8))}일 ${topic?.title}`;
      })),
    };
  }
  if (action === "submit-board" && result.board?.stage === "owner") {
    const board = result.board;
    const picked = board.proposals.filter((item) => board.pickedIds.includes(item.id));
    return {
      subject: `[승인 요청] 이번 주 제안 ${picked.length}개`,
      text: body(picked.map((item) => item.title), board.opinion),
    };
  }
  return null;
}

export function testMail(): ApprovalMail {
  return {
    subject: "[시험] 승인 알림 메일이 연결되었습니다",
    text: ["시험으로 보낸 메일입니다. 승인하실 것은 없습니다.", "", "앞으로 직원이 편성이나 이번 주 제안을 올리면 이 주소로 알려 드립니다.", PLANNER_URL].join("\n"),
  };
}

export async function sendApprovalMail(mail: ApprovalMail): Promise<MailResult> {
  const { RESEND_API_KEY: key, APPROVAL_MAIL_FROM: from, APPROVAL_MAIL_TO: to } = process.env;
  if (!key || !from || !to) return "off";
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: to.split(",").map((item) => item.trim()).filter(Boolean), subject: mail.subject, text: mail.text }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) throw new Error(`메일 서버 ${response.status}`);
    return "sent";
  } catch (error) {
    console.error("[승인 알림 메일]", error instanceof Error ? error.message : error);
    return "failed";
  }
}
