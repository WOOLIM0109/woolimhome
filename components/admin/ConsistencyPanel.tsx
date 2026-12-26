import { CONSISTENCY_KINDS, remainingFindings, type ConsistencyKind, type ConsistencyRecord } from "@/lib/content-ops/consistency-check";

const plain = (value: string) => value.replace(/<[^>]+>/g, "");
// 예전 기록에는 지시문의 제목이 그대로 섞여 있습니다.
const reason = (value: string) => value.replace(/\[꼭 답할 것\](?:인|에 있는|의)?\s*/g, "");

/** 고칠 문장이 없을 때 직원이 할 일. */
function todo(kind: ConsistencyKind) {
  return kind === "missing"
    ? "공고나 자료에서 확인해 본문에 한 줄 넣기. 확인할 수 없으면 「공고에서 확인해야 합니다」라고 적기"
    : "맞는지 확인한 뒤 고치거나 지우기";
}

/** 글을 쓴 직후 앞뒤를 확인한 결과. 자동으로 고친 곳도 전후를 보여 줘야 사람이 되돌릴 수 있습니다. */
export function ConsistencyPanel({ record, generated }: {
  record: ConsistencyRecord;
  generated: { bodyHtml?: string; faq?: { answer: string }[] };
}) {
  if (record.status === "skipped") {
    return (
      <section className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950">
        <p className="font-bold">앞뒤 확인을 못 했습니다</p>
        <p className="mt-1">{record.reason} 본문과 FAQ의 자격·금액·시기가 서로 맞는지 직접 봐 주세요.</p>
      </section>
    );
  }
  const open = remainingFindings(record, generated);
  if (!open.length && !record.fixed.length) {
    return <p className="mt-5 text-sm text-[var(--muted)]">앞뒤 확인: AI가 찾은 문제가 없습니다. 하실 일이 없습니다.</p>;
  }
  return (
    <section className={`mt-5 rounded-xl border p-4 text-sm leading-6 ${open.length ? "border-amber-200 bg-amber-50 text-amber-950" : "border-[var(--line)] bg-white"}`}>
      {open.length ? (
        <>
          <p className="font-bold">직접 고쳐 주세요 ({open.length}군데)</p>
          <p className="mt-1">AI가 찾았지만 고치지 못한 곳입니다. 고친 뒤 승인해 주세요.</p>
          <ul className="mt-2 space-y-3">
            {open.map((item, index) => (
              <li key={index}>
                <b>{CONSISTENCY_KINDS[item.kind]}</b> · {reason(item.why)}
                {item.quote ? <span className="mt-1 block">글에서 볼 곳: 「{plain(item.quote)}」</span> : null}
                <span className="mt-1 block">
                  <b>할 일</b> · {item.fix ? <>이 문장으로 바꾸기: 「{plain(item.fix)}」</> : todo(item.kind)}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {record.fixed.length ? (
        <details className={open.length ? "mt-3" : ""}>
          <summary className="cursor-pointer font-bold">이미 고쳤습니다 ({record.fixed.length}군데) · 하실 일 없음</summary>
          <ul className="mt-2 space-y-3">
            {record.fixed.map((item, index) => (
              <li key={index}>
                <b>{CONSISTENCY_KINDS[item.kind]}</b> · {reason(item.why)}
                <span className="mt-1 block opacity-70">고치기 전: 「{plain(item.quote)}」</span>
                <span className="mt-1 block">지금 글: 「{plain(item.fix)}」</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
