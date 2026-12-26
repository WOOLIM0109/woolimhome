import { CONSISTENCY_KINDS, remainingFindings, type ConsistencyRecord } from "@/lib/content-ops/consistency-check";

const plain = (value: string) => value.replace(/<[^>]+>/g, "");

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
    return <p className="mt-5 text-sm text-[var(--muted)]">앞뒤 확인: AI가 찾은 문제가 없습니다.</p>;
  }
  return (
    <section className={`mt-5 rounded-xl border p-4 text-sm leading-6 ${open.length ? "border-amber-200 bg-amber-50 text-amber-950" : "border-[var(--line)] bg-white"}`}>
      {open.length ? (
        <>
          <p className="font-bold">승인 전에 직접 봐 주세요 ({open.length})</p>
          <ul className="mt-2 space-y-3">
            {open.map((item, index) => (
              <li key={index}>
                <b>{CONSISTENCY_KINDS[item.kind]}</b> · {item.why}
                {item.quote ? <span className="mt-1 block">지금 글: 「{plain(item.quote)}」</span> : null}
                {item.fix ? <span className="mt-1 block">바꿀 문장: 「{plain(item.fix)}」</span> : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {record.fixed.length ? (
        <details className={open.length ? "mt-3" : ""}>
          <summary className="cursor-pointer font-bold">자동으로 고친 곳 {record.fixed.length}군데 보기</summary>
          <ul className="mt-2 space-y-3">
            {record.fixed.map((item, index) => (
              <li key={index}>
                <b>{CONSISTENCY_KINDS[item.kind]}</b> · {item.why}
                <span className="mt-1 block opacity-70">전: 「{plain(item.quote)}」</span>
                <span className="mt-1 block">후: 「{plain(item.fix)}」</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
