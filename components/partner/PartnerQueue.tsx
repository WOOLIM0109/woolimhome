"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Clipboard,
  Download,
  ExternalLink,
  FileText,
  LoaderCircle,
  Palette,
  RefreshCw,
  Tags,
} from "lucide-react";
import { holidayDayLabel, kstDateOf } from "@/lib/content-ops/holiday-ahead";
import { faqAnswerHtml, faqQuestionHtml } from "@/lib/content-ops/editorial-style";
import { formatSentenceLineBreaks } from "@/lib/content-ops/sentence-line-breaks";
import { sourceSectionHtml } from "@/lib/content-ops/source-section";

type PartnerChannel = "naver_consulting" | "naver_design";
type PartnerStatusView = "pending" | "published";

type PartnerItem = {
  id: string;
  channel: PartnerChannel;
  format: string;
  title: string;
  summary: string;
  status: "approved" | "naver_ready" | "scheduled" | "published";
  scheduledAt: string | null;
  /** 공휴일에 나갈 글이면 그날 이름. 네이버에서 그날로 예약해야 합니다. */
  holiday?: string | null;
  publishedAt: string | null;
  publishedUrl: string | null;
  forceApprovalMemo: string | null;
  publicationWarning: string | null;
  bodyPurgedAt: string | null;
  completedAt: string | null;
  previewHtml: string;
  copyHtml: string;
  faq: { question: string; answer: string }[];
  tags: string[];
  sourceUrls: string[];
  sourceNote: string | null;
  /** 편성 때 직원이 올린 이미지. 링크는 한 시간 동안 열립니다. */
  planImages?: { id: string; fileName: string; url: string; place?: string | null }[];
  /** 외주 작가가 찾아 넣을 이미지. AI가 글을 읽고 적습니다. */
  imageRequests?: { kind: "stock" | "capture"; place: string; what: string; detail: string; keywords: string[]; url: string | null }[];
  assets: {
    id: string;
    type: "thumbnail" | "body_image" | "article_preview";
    order: number;
    previewUrl: string;
    downloadUrl: string;
  }[];
};

type PartnerChannelConfig = {
  value: PartnerChannel;
  account: string | null;
  blogUrl: string | null;
};

const CHANNELS: {
  value: PartnerChannel;
  label: string;
  description: string;
  icon: typeof FileText;
}[] = [
  {
    value: "naver_consulting",
    label: "컨설팅 블로그",
    description: "경영컨설팅 정보·노하우 콘텐츠",
    icon: FileText,
  },
  {
    value: "naver_design",
    label: "디자인 블로그",
    description: "포트폴리오·기획·디자인 콘텐츠",
    icon: Palette,
  },
];

const STATUS_LABELS: Record<PartnerItem["status"], string> = {
  approved: "포스팅 대기",
  naver_ready: "포스팅 대기",
  scheduled: "예약 등록",
  published: "발행 완료",
};

function htmlToText(html: string) {
  const parsedDocument = new DOMParser().parseFromString(html, "text/html");
  parsedDocument.body.querySelectorAll("br").forEach((element) => element.replaceWith("\n"));
  parsedDocument.body
    .querySelectorAll("p, h1, h2, h3, h4, li, blockquote, section")
    .forEach((element) => element.append("\n\n"));

  return (parsedDocument.body.textContent || "")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function buildFaqHtml(faq: PartnerItem["faq"]) {
  if (!faq.length) return "";
  return [
    "<h2>자주 묻는 질문</h2>",
    ...faq.map(
      (item) =>
        `<p>${faqQuestionHtml(item.question)}</p><p>${faqAnswerHtml(item.answer)}</p>`,
    ),
  ].join("");
}

function assetLabel(type: PartnerItem["assets"][number]["type"], order: number) {
  if (type === "thumbnail") return "대표 썸네일";
  if (type === "article_preview") return `전체 원고 미리보기 ${order}`;
  return `본문 이미지 ${order}`;
}

async function writeRichClipboard(html: string, formatSentences: boolean) {
  const clipboardHtml = formatSentences ? formatSentenceLineBreaks(html) : html;
  const text = htmlToText(clipboardHtml);
  if (navigator.clipboard.write && typeof ClipboardItem !== "undefined") {
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/html": new Blob([clipboardHtml], { type: "text/html" }),
        "text/plain": new Blob([text], { type: "text/plain" }),
      }),
    ]);
    return;
  }
  await navigator.clipboard.writeText(text);
}

function formatDate(value: string | null) {
  if (!value) return null;
  return new Intl.DateTimeFormat("ko-KR", {
    // 보는 사람 컴퓨터의 시간대와 무관하게 항상 한국 시간으로 표시합니다.
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

export default function PartnerQueue({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [channel, setChannel] = useState<PartnerChannel>("naver_consulting");
  const [statusView, setStatusView] = useState<PartnerStatusView>("pending");
  const [items, setItems] = useState<PartnerItem[]>([]);
  const [channelConfigs, setChannelConfigs] = useState<PartnerChannelConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const [publishedUrls, setPublishedUrls] = useState<Record<string, string>>({});
  const [publishErrors, setPublishErrors] = useState<Record<string, string>>({});
  const [forceApprovalMemos, setForceApprovalMemos] = useState<Record<string, string>>({});
  const [forceApprovalAvailable, setForceApprovalAvailable] = useState<Record<string, boolean>>({});
  const [publishNotice, setPublishNotice] = useState("");
  const [savingId, setSavingId] = useState("");
  // 긴 원고와 이미지는 필요한 작업만 펼쳐 볼 수 있게 처음에는 모두 접습니다.
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const statusNavRef = useRef<HTMLElement>(null);

  const selectedChannel = useMemo(
    () => CHANNELS.find((item) => item.value === channel) || CHANNELS[0],
    [channel],
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/partner/content?channel=${channel}`, { cache: "no-store" });
      const data = await response.json();
      if (response.status === 401) {
        setError("이 계정에는 외주 작업실 접근 권한이 없습니다. 대표님께 등록된 이메일 주소를 확인해 주세요.");
        setItems([]);
        return;
      }
      if (!response.ok) throw new Error(data.error || "작업 목록을 불러오지 못했습니다.");
      const loadedItems = (Array.isArray(data) ? data : data.items) as PartnerItem[];
      const displayItems = loadedItems.map((item) => ({
        ...item,
        previewHtml: formatSentenceLineBreaks(item.previewHtml),
      }));
      setItems(displayItems);
      setExpandedIds((current) => new Set(
        [...current].filter((id) => displayItems.some((item) => item.id === id)),
      ));
      setChannelConfigs(Array.isArray(data.channels) ? data.channels : []);
      setPublishedUrls(
        Object.fromEntries(
          displayItems.map((item) => [item.id, item.publishedUrl || ""]),
        ),
      );
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "작업 목록을 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, [channel]);

  const selectedChannelConfig = useMemo(
    () => channelConfigs.find((item) => item.value === channel),
    [channel, channelConfigs],
  );

  const pendingItems = useMemo(
    () => items.filter((item) => item.status !== "published"),
    [items],
  );
  const publishedItems = useMemo(
    () => items.filter((item) => item.status === "published"),
    [items],
  );
  const visibleItems = statusView === "published" ? publishedItems : pendingItems;

  function toggleExpanded(id: string) {
    setExpandedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function copyValue(key: string, value: string, rich = false, formatSentences = false) {
    try {
      if (rich) await writeRichClipboard(value, formatSentences);
      else await navigator.clipboard.writeText(value);
      setCopied(key);
      window.setTimeout(() => setCopied((current) => current === key ? "" : current), 1800);
    } catch {
      setError("복사하지 못했습니다. 브라우저에서 클립보드 사용을 허용해 주세요.");
    }
  }

  async function downloadAll(item: PartnerItem) {
    // 관리자가 이미지를 다시 만들면 이전 이미지 주소가 사라져 내려받기가 실패합니다.
    // 내려받기 직전에 목록을 다시 받아 최신 주소를 사용합니다.
    let assets = item.assets;
    try {
      const response = await fetch(`/api/partner/content?channel=${channel}`, { cache: "no-store" });
      if (response.ok) {
        const data = await response.json();
        const list = (Array.isArray(data) ? data : data.items) as PartnerItem[] | undefined;
        const fresh = list?.find((entry) => entry.id === item.id);
        if (fresh?.assets?.length) assets = fresh.assets;
      }
    } catch {
      // 목록을 새로 받지 못하면 화면에 있는 주소로 그대로 시도합니다.
    }
    assets.forEach((asset, index) => {
      window.setTimeout(() => {
        const link = document.createElement("a");
        link.href = asset.downloadUrl;
        link.download = "";
        document.body.appendChild(link);
        link.click();
        link.remove();
      }, index * 250);
    });
  }

  async function markPublished(item: PartnerItem) {
    const publishedUrl = publishedUrls[item.id]?.trim();
    if (!publishedUrl) {
      setPublishErrors((current) => ({
        ...current,
        [item.id]: "발행한 네이버 블로그 글 주소를 먼저 입력해 주세요.",
      }));
      setForceApprovalAvailable((current) => ({ ...current, [item.id]: false }));
      return;
    }

    setSavingId(item.id);
    setError("");
    setPublishNotice("");
    setPublishErrors((current) => ({ ...current, [item.id]: "" }));
    setForceApprovalAvailable((current) => ({ ...current, [item.id]: false }));
    try {
      const response = await fetch(`/api/partner/content/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ publishedUrl }),
      });
      const data = await response.json();
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) {
        const message = [data.error || "발행 완료 상태를 저장하지 못했습니다.", data.nextAction]
          .filter(Boolean)
          .join(" ");
        setPublishErrors((current) => ({ ...current, [item.id]: message }));
        const canForce = response.status >= 400 && response.status < 500 && response.status !== 404;
        setForceApprovalAvailable((current) => ({ ...current, [item.id]: canForce }));
        if (canForce) {
          setForceApprovalMemos((current) => ({
            ...current,
            [item.id]: current[item.id]?.trim() ? current[item.id] : publishedUrl,
          }));
        }
        return;
      }
      setForceApprovalAvailable((current) => ({ ...current, [item.id]: false }));
      setForceApprovalMemos((current) => ({ ...current, [item.id]: "" }));
      await load();
      setExpandedIds(new Set());
      setStatusView("published");
      setPublishNotice(`‘${item.title}’ 글을 발행 완료로 옮겼습니다.`);
      window.requestAnimationFrame(() => {
        statusNavRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    } catch (saveError) {
      setForceApprovalAvailable((current) => ({ ...current, [item.id]: false }));
      setPublishErrors((current) => ({
        ...current,
        [item.id]: saveError instanceof Error ? saveError.message : "발행 완료 상태를 저장하지 못했습니다.",
      }));
    } finally {
      setSavingId("");
    }
  }

  async function forceMarkPublished(item: PartnerItem) {
    const forceApprovalMemo = forceApprovalMemos[item.id]?.trim();
    if (!forceApprovalMemo) {
      setPublishErrors((current) => ({
        ...current,
        [item.id]: "강제승인 메모에 확인할 주소나 내용을 입력해 주세요.",
      }));
      return;
    }

    setSavingId(item.id);
    setError("");
    setPublishNotice("");
    setPublishErrors((current) => ({ ...current, [item.id]: "" }));
    try {
      const response = await fetch(`/api/partner/content/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force: true, forceApprovalMemo }),
      });
      const data = await response.json();
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) {
        throw new Error(
          [data.error || "강제승인 상태를 저장하지 못했습니다.", data.nextAction]
            .filter(Boolean)
            .join(" "),
        );
      }
      setForceApprovalAvailable((current) => ({ ...current, [item.id]: false }));
      setForceApprovalMemos((current) => ({ ...current, [item.id]: "" }));
      await load();
      setExpandedIds(new Set());
      setStatusView("published");
      setPublishNotice(`‘${item.title}’ 글을 메모와 함께 강제승인 처리했습니다.`);
      window.requestAnimationFrame(() => {
        statusNavRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    } catch (saveError) {
      setPublishErrors((current) => ({
        ...current,
        [item.id]: saveError instanceof Error ? saveError.message : "강제승인 상태를 저장하지 못했습니다.",
      }));
    } finally {
      setSavingId("");
    }
  }

  return (
    <div className="mt-6">
      <nav className="grid gap-3 sm:grid-cols-2" aria-label="블로그 선택">
        {CHANNELS.map((item) => {
          const Icon = item.icon;
          const active = item.value === channel;
          return (
            <button
              key={item.value}
              onClick={() => {
                setStatusView("pending");
                setItems([]);
                setPublishErrors({});
                setForceApprovalMemos({});
                setForceApprovalAvailable({});
                setPublishNotice("");
                setExpandedIds(new Set());
                setChannel(item.value);
              }}
              className={`rounded-2xl border p-5 text-left transition ${
                active
                  ? "border-[var(--primary)] bg-orange-50 shadow-sm"
                  : "border-[var(--line)] bg-white hover:border-orange-200"
              }`}
            >
              <span className="flex items-center gap-3">
                <span className={`rounded-xl p-2.5 ${active ? "bg-[var(--primary)] text-white" : "bg-stone-100 text-stone-600"}`}>
                  <Icon size={19} />
                </span>
                <span>
                  <strong className="block">{item.label}</strong>
                  <small className="mt-0.5 block text-[var(--muted)]">{item.description}</small>
                </span>
              </span>
            </button>
          );
        })}
      </nav>

      <div className="mt-6 flex flex-col gap-4 rounded-2xl border border-[var(--line)] bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold">{selectedChannel.label} 작업 목록</h2>
          <p className="mt-1 text-sm text-[var(--muted)]">
            승인된 원고만 표시됩니다. 홈페이지 칼럼과 내부 원천자료는 이 작업실에 제공되지 않습니다.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {selectedChannelConfig?.blogUrl ? (
            <a
              href={selectedChannelConfig.blogUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-xl border border-[var(--line)] px-4 py-2.5 text-sm font-bold"
            >
              블로그 열기 ({selectedChannelConfig.account}) <ExternalLink size={15} />
            </a>
          ) : (
            <span className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-bold text-red-700">
              채널 계정 설정 오류
            </span>
          )}
          <button
            onClick={() => void load()}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--line)] px-4 py-2.5 text-sm font-bold"
          >
            <RefreshCw size={15} /> 새로고침
          </button>
        </div>
      </div>

      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <nav
        ref={statusNavRef}
        className="inline-flex w-full rounded-2xl border border-[var(--line)] bg-stone-100 p-1 sm:w-auto"
        aria-label="작업 상태 선택"
      >
        <button
          onClick={() => { setStatusView("pending"); setExpandedIds(new Set()); }}
          aria-pressed={statusView === "pending"}
          className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-bold transition sm:flex-none ${
            statusView === "pending"
              ? "bg-white text-blue-700 shadow-sm"
              : "text-stone-600 hover:text-stone-900"
          }`}
        >
          포스팅 대기
          <span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs text-blue-700">{pendingItems.length}</span>
        </button>
        <button
          onClick={() => { setStatusView("published"); setExpandedIds(new Set()); }}
          aria-pressed={statusView === "published"}
          className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-bold transition sm:flex-none ${
            statusView === "published"
              ? "bg-white text-emerald-700 shadow-sm"
              : "text-stone-600 hover:text-stone-900"
          }`}
        >
          발행 완료
          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">{publishedItems.length}</span>
        </button>
      </nav>
      {!loading && visibleItems.length > 0 && (
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={() => setExpandedIds((current) => new Set([
              ...current,
              ...visibleItems.map((item) => item.id),
            ]))}
            className="rounded-xl border border-[var(--line)] bg-white px-4 py-2.5 text-sm font-bold hover:bg-stone-50"
          >
            전체 펼치기
          </button>
          <button
            type="button"
            onClick={() => setExpandedIds((current) => {
              const next = new Set(current);
              visibleItems.forEach((item) => next.delete(item.id));
              return next;
            })}
            className="rounded-xl border border-[var(--line)] bg-white px-4 py-2.5 text-sm font-bold hover:bg-stone-50"
          >
            전체 접기
          </button>
        </div>
      )}
      </div>

      {publishNotice && (
        <div className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-sm font-bold leading-6 text-emerald-800" role="status">
          {publishNotice}
        </div>
      )}

      {error && (
        <div className="mt-5 rounded-2xl border border-red-200 bg-red-50 p-5 text-sm font-bold leading-6 text-red-700">
          {error}
          {error.includes("접근 권한") && (
            <button onClick={onUnauthorized} className="ml-3 underline underline-offset-4">다른 계정으로 로그인</button>
          )}
        </div>
      )}

      {loading ? (
        <div className="mt-6 flex items-center justify-center gap-2 rounded-2xl border border-[var(--line)] bg-white p-12 text-sm text-[var(--muted)]">
          <LoaderCircle className="animate-spin" size={18} /> 승인된 작업을 불러오고 있습니다.
        </div>
      ) : !visibleItems.length && !error ? (
        <div className="mt-6 rounded-2xl border border-dashed border-[var(--line)] bg-white p-12 text-center">
          <CheckCircle2 className="mx-auto text-emerald-600" size={30} />
          <p className="mt-3 font-bold">
            {statusView === "published" ? "발행 완료된 작업이 없습니다." : "현재 포스팅 대기 작업이 없습니다."}
          </p>
          <p className="mt-1 text-sm text-[var(--muted)]">
            {statusView === "published"
              ? "포스팅 완료 등록을 마친 글이 여기에 모입니다."
              : "대표님이 승인한 초안이 생기면 자동으로 여기에 표시됩니다."}
          </p>
        </div>
      ) : (
        <div className="mt-6 space-y-6">
          {visibleItems.map((item) => {
            const faqHtml = buildFaqHtml(item.faq);
            const sourcesHtml = sourceSectionHtml(item.sourceUrls, { note: item.sourceNote });
            const fullHtml = `${item.copyHtml}${faqHtml}${sourcesHtml}`;
            const tags = item.tags.map((tag) => `#${tag.replace(/^#/, "")}`).join(" ");
            const isPublished = item.status === "published";
            const expanded = expandedIds.has(item.id);
            const detailsId = `partner-work-item-${item.id}`;

            return (
              <article key={item.id} className="overflow-hidden rounded-3xl border border-[var(--line)] bg-white shadow-sm">
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={detailsId}
                  onClick={() => toggleExpanded(item.id)}
                  className="w-full p-5 text-left transition hover:bg-stone-50 sm:p-6"
                >
                  <span className="flex items-center justify-between gap-4">
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2 text-xs font-bold">
                        <span className="rounded-full bg-orange-50 px-3 py-1.5 text-[var(--primary)]">{item.format}</span>
                        <span className={`rounded-full px-3 py-1.5 ${isPublished ? "bg-emerald-50 text-emerald-700" : "bg-blue-50 text-blue-700"}`}>
                          {STATUS_LABELS[item.status]}
                        </span>
                        {item.holiday && item.scheduledAt && (
                          <span className="rounded-full bg-amber-100 px-3 py-1.5 text-amber-950">
                            공휴일 글 · {holidayDayLabel(kstDateOf(item.scheduledAt))}로 예약해 주세요
                          </span>
                        )}
                      </span>
                      <span className="mt-3 block text-lg font-bold leading-snug sm:text-xl">{item.title}</span>
                      {item.summary && <span className="mt-2 line-clamp-1 max-w-4xl text-sm text-[var(--muted)]">{item.summary}</span>}
                      {item.scheduledAt && (
                        <span className="mt-2 block text-xs text-[var(--muted)]">예정일: {formatDate(item.scheduledAt)}</span>
                      )}
                    </span>
                    <ChevronDown
                      aria-hidden="true"
                      size={22}
                      className={`shrink-0 text-[var(--muted)] transition-transform ${expanded ? "rotate-180" : ""}`}
                    />
                  </span>
                </button>

                {expanded && (
                <div id={detailsId} className="border-t border-[var(--line)] p-6 sm:p-8">

                  <section className="rounded-2xl bg-[#f7f7f7] p-4 sm:p-5">
                    <h4 className="text-sm font-bold">1. 원고 옮기기</h4>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <CopyButton
                        label="제목 복사"
                        icon={<Clipboard size={15} />}
                        done={copied === `${item.id}-title`}
                        onClick={() => void copyValue(`${item.id}-title`, item.title)}
                      />
                      <CopyButton
                        label="본문 전체 복사"
                        icon={<FileText size={15} />}
                        done={copied === `${item.id}-body`}
                        onClick={() => void copyValue(`${item.id}-body`, fullHtml, true, true)}
                      />
                      {item.faq.length > 0 && (
                        <CopyButton
                          label="FAQ만 복사"
                          icon={<Clipboard size={15} />}
                          done={copied === `${item.id}-faq`}
                          onClick={() => void copyValue(`${item.id}-faq`, faqHtml, true, true)}
                        />
                      )}
                      {tags && (
                        <CopyButton
                          label="태그 복사"
                          icon={<Tags size={15} />}
                          done={copied === `${item.id}-tags`}
                          onClick={() => void copyValue(`${item.id}-tags`, tags)}
                        />
                      )}
                    </div>
                  </section>

                  {item.assets.length > 0 && (
                    <section className="mt-5 rounded-2xl border border-[var(--line)] p-4 sm:p-5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h4 className="text-sm font-bold">2. 이미지 내려받기</h4>
                          <p className="mt-1 text-xs text-[var(--muted)]">표시 순서대로 네이버 글에 삽입해 주세요.</p>
                        </div>
                        <button
                          onClick={() => void downloadAll(item)}
                          className="inline-flex items-center gap-2 rounded-xl bg-[#262626] px-4 py-2.5 text-sm font-bold text-white"
                        >
                          <Download size={15} /> 이미지 전체 다운로드
                        </button>
                      </div>
                      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {item.assets.map((asset) => (
                          <div key={asset.id} className="overflow-hidden rounded-2xl border border-[var(--line)]">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={asset.previewUrl}
                              alt={`${item.title} ${assetLabel(asset.type, asset.order)}`}
                              className="aspect-[4/3] w-full bg-stone-100 object-contain"
                            />
                            <div className="flex items-center justify-between gap-3 p-3">
                              <span className="text-xs font-bold">{assetLabel(asset.type, asset.order)}</span>
                              <a
                                href={asset.downloadUrl}
                                download
                                className="inline-flex items-center gap-1 text-xs font-bold text-[var(--primary)]"
                              >
                                <Download size={13} /> 저장
                              </a>
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  {(item.planImages?.length ?? 0) > 0 && (
                    <section className="mt-5 rounded-2xl border border-[var(--line)] p-4 sm:p-5">
                      <h4 className="text-sm font-bold">{item.format === "portfolio" ? "고객 후기 이미지 (울림이 준비)" : "울림이 준비한 이미지"}</h4>
                      <p className="mt-1 text-xs text-[var(--muted)]">{item.format === "portfolio"
                        ? "글 끝, 「상담할 때 보내 주시면 좋은 것」 바로 위에 넣어 주세요. 본문에 자리 표시는 없습니다."
                        : "그대로 넣어 주세요. 넣을 곳이 없으면 글 흐름에 맞는 곳에 넣으시면 됩니다."}</p>
                      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {item.planImages!.map((image) => (
                          <div key={image.id} className="overflow-hidden rounded-2xl border border-[var(--line)]">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={image.url} alt={image.fileName} className="aspect-[4/3] w-full bg-stone-100 object-contain" />
                            {image.place && (
                              <p className="px-3 pt-3 text-xs leading-5"><b>넣을 곳</b> {image.place}</p>
                            )}
                            <div className="flex items-center justify-between gap-3 p-3">
                              <span className="truncate text-xs font-bold">{image.fileName}</span>
                              <a
                                href={`${image.url}&download=${encodeURIComponent(image.fileName)}`}
                                className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-[var(--primary)]"
                              >
                                <Download size={13} /> 저장
                              </a>
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  {!isPublished && (item.imageRequests?.length ?? 0) > 0 && (
                    <section className="mt-5 rounded-2xl border border-[var(--primary)] p-4 sm:p-5">
                      <h4 className="text-sm font-bold">찾아주실 이미지 {item.imageRequests!.length}장</h4>
                      <p className="mt-1 text-xs text-[var(--muted)]">적힌 자리에 넣어 주세요. 검색어를 누르면 복사됩니다.</p>
                      <ol className="mt-3 divide-y divide-[var(--line)]">
                        {item.imageRequests!.map((request, index) => (
                          <li key={`${request.what}-${index}`} className="py-4 last:pb-0">
                            <span className={`inline-block rounded-full px-3 py-1 text-xs font-bold ${request.kind === "capture" ? "bg-emerald-50 text-emerald-700" : "bg-blue-50 text-blue-700"}`}>
                              {request.kind === "capture" ? "화면 캡처" : "프리픽"}
                            </span>
                            <p className="mt-2 text-sm font-bold">{index + 1}. {request.what}</p>
                            <p className="mt-1 text-sm leading-6"><b>넣을 곳</b> {request.place}</p>
                            {request.detail && (
                              <p className="text-sm leading-6 text-[var(--muted)]"><b>{request.kind === "capture" ? "담을 부분" : "느낌"}</b> {request.detail}</p>
                            )}
                            {request.url && (
                              <a href={request.url} target="_blank" rel="noopener noreferrer"
                                className="mt-2 inline-flex items-center gap-1 text-sm font-bold text-[var(--primary)]">
                                <ExternalLink size={14} /> 캡처할 페이지 열기
                              </a>
                            )}
                            {request.keywords.length > 0 && (
                              <div className="mt-2 flex flex-wrap gap-2">
                                {request.keywords.map((keyword, at) => (
                                  <CopyButton
                                    key={`${keyword}-${at}`}
                                    label={keyword}
                                    icon={<Clipboard size={15} />}
                                    done={copied === `${item.id}-image-${index}-${at}`}
                                    onClick={() => void copyValue(`${item.id}-image-${index}-${at}`, keyword)}
                                  />
                                ))}
                              </div>
                            )}
                          </li>
                        ))}
                      </ol>
                      <p className="mt-4 rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-950">
                        쓰지 말아 주세요: 다른 블로그 이미지, 다른 회사 로고, 개인정보가 보이는 서류
                      </p>
                    </section>
                  )}

                  <details className="mt-5 rounded-2xl border border-[var(--line)] p-4 sm:p-5">
                    <summary className="cursor-pointer text-sm font-bold">이미지가 배치된 전체 원고 미리보기</summary>
                    <div className="partner-copy-preview column-body mt-6" dangerouslySetInnerHTML={{ __html: item.previewHtml }} />
                    {item.faq.length > 0 && (
                      <section className="mt-8 border-t border-[var(--line)] pt-6">
                        <h4 className="text-xl font-bold">자주 묻는 질문</h4>
                        {item.faq.map((faq) => (
                          <div key={faq.question} className="mt-5 rounded-xl border border-[var(--line)] p-4">
                            <p
                              className="font-bold"
                              dangerouslySetInnerHTML={{
                                __html: formatSentenceLineBreaks(faqQuestionHtml(faq.question)),
                              }}
                            />
                            <p
                              className="mt-2 text-sm leading-7 text-[var(--muted)]"
                              dangerouslySetInnerHTML={{
                                __html: formatSentenceLineBreaks(faqAnswerHtml(faq.answer)),
                              }}
                            />
                          </div>
                        ))}
                      </section>
                    )}
                    {sourcesHtml && (
                      <div
                        className="column-body mt-8 border-t border-[var(--line)] pt-6"
                        dangerouslySetInnerHTML={{ __html: sourcesHtml }}
                      />
                    )}
                  </details>

                  <section className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 sm:p-5">
                    <h4 className="text-sm font-bold">3. 발행 완료 등록</h4>
                    <p className="mt-1 text-xs leading-5 text-[var(--muted)]">
                      네이버에서 발행한 글 주소를 붙여 넣으면 대표님이 완료 여부를 바로 확인할 수 있습니다.
                    </p>
                    <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                      <input
                        type="url"
                        value={publishedUrls[item.id] || ""}
                        onChange={(event) => {
                          setPublishedUrls((current) => ({ ...current, [item.id]: event.target.value }));
                          setForceApprovalMemos((current) => ({ ...current, [item.id]: event.target.value }));
                          setPublishErrors((current) => ({ ...current, [item.id]: "" }));
                          setForceApprovalAvailable((current) => ({ ...current, [item.id]: false }));
                        }}
                        placeholder="https://blog.naver.com/..."
                        disabled={isPublished}
                        className="min-w-0 flex-1 rounded-xl border border-emerald-200 bg-white px-4 py-3 text-sm outline-none focus:border-emerald-500 disabled:bg-stone-50"
                      />
                      {isPublished && item.publishedUrl ? (
                        <a
                          href={item.publishedUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-3 text-sm font-bold text-white"
                        >
                          발행 글 열기 <ExternalLink size={15} />
                        </a>
                      ) : isPublished ? (
                        <span className="inline-flex items-center justify-center rounded-xl bg-amber-100 px-5 py-3 text-sm font-bold text-amber-900">
                          {item.forceApprovalMemo ? "강제승인 완료" : "관리자 확인 필요"}
                        </span>
                      ) : (
                        <button
                          onClick={() => void markPublished(item)}
                          disabled={savingId === item.id}
                          className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-3 text-sm font-bold text-white disabled:opacity-60"
                        >
                          {savingId === item.id ? <LoaderCircle className="animate-spin" size={16} /> : <CheckCircle2 size={16} />}
                          포스팅 완료
                        </button>
                      )}
                    </div>
                    {publishErrors[item.id] && (
                      <p className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-bold leading-5 text-red-700" role="alert">
                        {publishErrors[item.id]}
                      </p>
                    )}
                    {!isPublished && forceApprovalAvailable[item.id] && (
                      <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-4">
                        <p className="text-sm font-bold text-amber-950">
                          오류로 승인되지 않았습니다. 주소 입력 후 강제승인 처리할 수 있습니다.
                        </p>
                        <p className="mt-1 text-xs leading-5 text-amber-900">
                          아래 내용은 정상 주소인지 판단하지 않고 메모로 그대로 보존합니다.
                        </p>
                        <label
                          htmlFor={`force-approval-${item.id}`}
                          className="mt-3 block text-xs font-bold text-amber-950"
                        >
                          강제승인 메모
                        </label>
                        <textarea
                          id={`force-approval-${item.id}`}
                          value={forceApprovalMemos[item.id] || ""}
                          onChange={(event) => {
                            setForceApprovalMemos((current) => ({ ...current, [item.id]: event.target.value }));
                            setPublishErrors((current) => ({ ...current, [item.id]: "" }));
                          }}
                          maxLength={2000}
                          rows={2}
                          placeholder="확인할 주소 또는 메모를 입력해 주세요."
                          className="mt-2 w-full resize-y rounded-xl border border-amber-300 bg-white px-4 py-3 text-sm outline-none focus:border-amber-600"
                        />
                        <button
                          onClick={() => void forceMarkPublished(item)}
                          disabled={savingId === item.id || !(forceApprovalMemos[item.id] || "").trim()}
                          className="mt-2 inline-flex items-center justify-center gap-2 rounded-xl bg-amber-700 px-5 py-3 text-sm font-bold text-white disabled:opacity-60"
                        >
                          {savingId === item.id ? <LoaderCircle className="animate-spin" size={16} /> : <CheckCircle2 size={16} />}
                          주소 입력 후 강제승인 처리
                        </button>
                      </div>
                    )}
                    {isPublished && item.forceApprovalMemo && (
                      <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-4">
                        <p className="text-xs font-bold text-amber-950">강제승인 메모</p>
                        <p className="mt-1 whitespace-pre-wrap break-all text-sm leading-6 text-amber-950">
                          {item.forceApprovalMemo}
                        </p>
                        <button
                          onClick={() => void copyValue(`force-memo-${item.id}`, item.forceApprovalMemo || "")}
                          className="mt-2 inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-bold text-amber-950"
                        >
                          {copied === `force-memo-${item.id}` ? <Check size={14} /> : <Clipboard size={14} />}
                          {copied === `force-memo-${item.id}` ? "복사됨" : "메모 복사"}
                        </button>
                      </div>
                    )}
                    {isPublished && item.publishedAt && (
                      <p className="mt-3 text-xs font-bold text-emerald-800">완료 등록: {formatDate(item.publishedAt)}</p>
                    )}
                    {item.publicationWarning && (
                      <p className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-bold leading-5 text-amber-950" role="alert">
                        {item.publicationWarning}
                      </p>
                    )}
                    {/* 본문이 비어 보이는 이유를 알려 줍니다. 글이 없어진 것이
                        아니라 발행 뒤에 정리한 것입니다. */}
                    {item.bodyPurgedAt && (
                      <p className="mt-3 rounded-xl border border-[var(--line)] bg-[#f7f7f7] p-3 text-xs leading-5 text-[#666]">
                        발행이 끝나 원고 본문은 정리했습니다({formatDate(item.bodyPurgedAt)}).
                        {item.forceApprovalMemo
                          ? " 등록 당시 내용은 위 강제승인 메모에서 확인하실 수 있습니다."
                          : " 올라간 글은 위 발행 주소에서 확인하실 수 있습니다."}
                      </p>
                    )}
                  </section>
                </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function CopyButton({
  label,
  icon,
  done,
  onClick,
}: {
  label: string;
  icon: React.ReactNode;
  done: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="inline-flex items-center gap-2 rounded-xl border border-orange-200 bg-white px-4 py-2.5 text-sm font-bold text-stone-800 hover:border-[var(--primary)]"
    >
      {done ? <Check size={15} className="text-emerald-600" /> : icon}
      {done ? "복사됨" : label}
    </button>
  );
}
