import styles from "@/components/PortfolioSuccess.module.css";
import type { Metadata } from "next";
import { FileCheck2, Presentation, Search, Target } from "lucide-react";
import BiddingCaseTabs from "@/components/BiddingCaseTabs";
import ContactBand from "@/components/ContactBand";
import JsonLd from "@/components/JsonLd";
import PageHero from "@/components/PageHero";
import SectionHeader from "@/components/SectionHeader";
import ProgramResultsList from "@/components/ProgramResultsList";
import { pptCases } from "@/data/content";
import { getProgramResults, ledgerCaption, selectByCategory } from "@/lib/program-results/public-results";
import { buildCanonical } from "@/lib/site-config";
import { breadcrumbSchema, itemListSchema } from "@/lib/schema";

export const metadata: Metadata = {
  title: "성공사례 | 입찰/입점",
  description:
    "울림컴퍼니가 입찰서류와 발표자료를 기획·디자인해 만든 공공조달 12억 원 낙찰, 백화점·플랫폼 입점 등 실제 성공사례를 소개합니다.",
  alternates: { canonical: buildCanonical("/success/bidding-entry") },
};

const summary = [
  { value: "12억", label: "단일 공공조달 최대 낙찰" },
  { value: "10건", label: "홈페이지 공개 성공사례" },
  { value: "3개", label: "공공조달·입점·수상 분야" },
];

const workingProcess = [
  {
    icon: Search,
    step: "01",
    title: "평가항목 분석",
    description: "공고문과 평가표를 기준으로 반드시 답해야 할 질문을 찾습니다.",
  },
  {
    icon: Target,
    step: "02",
    title: "핵심 논리 설계",
    description: "기업의 강점과 실행계획을 평가자의 관점에서 한 흐름으로 정리합니다.",
  },
  {
    icon: FileCheck2,
    step: "03",
    title: "서류·PPT 완성",
    description: "내용 구조와 시각 디자인을 하나의 설득 흐름으로 완성합니다.",
  },
  {
    icon: Presentation,
    step: "04",
    title: "발표 대응",
    description: "발표 순서와 핵심 메시지를 정리해 실제 평가 상황까지 준비합니다.",
  },
];

export const revalidate = 1800;

// 지원사업은 /success/funding 쪽입니다. 여기는 낙찰·입점·인증·수상만 모읍니다.
const LEDGER_CATEGORIES = ["입찰", "입점", "인증", "입주", "대회"] as const;

export default async function BiddingEntrySuccessPage() {
  const { payload } = await getProgramResults();
  const ledger = selectByCategory(payload, LEDGER_CATEGORIES, payload?.rowsPerCompany ?? 3);
  const allItems = pptCases.flatMap((group) => group.items);
  const featuredCase = pptCases[0].items[0];
  const groups = pptCases.map(({ slug, group, items }) => ({ slug, group, items }));

  return (
    <div className={styles.page}>
      <JsonLd
        data={[
          breadcrumbSchema([
            { name: "홈", href: "/" },
            { name: "성공사례", href: "/success" },
            { name: "입찰/입점", href: "/success/bidding-entry" },
          ]),
          itemListSchema(
            "입찰·입점 성공사례",
            pptCases.flatMap((group) =>
              group.items.map((item) => ({
                title: item.company + " · " + item.title,
                description:
                  "기업 과제: " + item.challenge + " 울림 수행: " + item.approach + " 성과: " + item.result,
                href: "/success/bidding-entry#case-" + item.slug,
              })),
            ),
          ),
        ]}
      />

      <PageHero
        eyebrow="성공사례"
        title="입찰·입점 성공사례"
        description="평가 기준과 청중의 관점을 분석해 제안 논리, 서류, 발표자료를 하나의 흐름으로 설계한 실제 성과입니다."
      />

      <section className="border-b border-[var(--line)] bg-[#f6f6f4]" aria-label="입찰·입점 성과 요약">
        <div className={styles.summaryGrid}>
          {summary.map((item, index) => (
            <div
              key={item.label}
              className={
                index
                  ? "border-t border-[var(--line)] px-5 py-8 text-center sm:border-l sm:border-t-0 sm:px-7 sm:text-left lg:py-10"
                  : "px-5 py-8 text-center sm:px-7 sm:text-left lg:py-10"
              }
            >
              <p className={styles.summaryNumber}>{item.value}</p>
              <p className="mt-2 text-base lg:text-[17px] font-semibold text-[#666666]">{item.label}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="bg-white">
        <div className={styles.content}>
          <SectionHeader
            eyebrow="대표 사례"
            title="평가표의 항목을 설득력 있는 제안으로"
            description="가장 큰 낙찰 성과를 기업의 과제와 울림컴퍼니의 실제 수행 범위까지 함께 보여드립니다."
          />

          <article
            id={"case-" + featuredCase.slug}
            className={styles.featured}
          >
            <div className="grid lg:grid-cols-[minmax(0,1.55fr)_minmax(290px,0.65fr)]">
              <div className="p-6 sm:p-9 lg:p-12">
                <p className="text-[14px] font-bold text-[#eb6826]">FEATURED CASE · {featuredCase.company}</p>
                <h2 className="mt-4 max-w-3xl text-3xl font-bold leading-[1.25] sm:text-4xl lg:text-[2.8rem]">
                  {featuredCase.title}
                </h2>
                <dl className="mt-9 divide-y divide-[#dededb] border-y border-[#dededb]">
                  <div className="grid gap-2 py-5 sm:grid-cols-[110px_1fr]">
                    <dt className="text-[14px] font-bold text-[#eb6826]">기업 과제</dt>
                    <dd className="text-base lg:text-[17px] leading-7 text-[#555555]">{featuredCase.challenge}</dd>
                  </div>
                  <div className="grid gap-2 py-5 sm:grid-cols-[110px_1fr]">
                    <dt className="text-[14px] font-bold text-[#eb6826]">울림 수행</dt>
                    <dd className="text-base lg:text-[17px] leading-7 text-[#555555]">{featuredCase.approach}</dd>
                  </div>
                  <div className="grid gap-2 py-5 sm:grid-cols-[110px_1fr]">
                    <dt className="text-[14px] font-bold text-[#eb6826]">최종 성과</dt>
                    <dd className="text-base lg:text-[17px] font-bold leading-7 text-[#555555]">{featuredCase.result}</dd>
                  </div>
                </dl>
              </div>

              <aside className={styles.featuredAside}>
                <p className="text-[14px] font-bold text-[#555555]">서울 공공서비스 용역</p>
                <p className="mt-3 text-5xl font-bold leading-tight text-[#eb6826]">{featuredCase.result}</p>
                <p className="mt-5 text-base lg:text-[17px] leading-7 text-[#555555]">
                  제안 논리와 서류, 발표자료의 시각 체계를 하나로 연결해 평가자가 핵심을 빠르게 이해하도록 구성했습니다.
                </p>
              </aside>
            </div>
          </article>
        </div>
      </section>

      <section className="border-y border-[var(--line)] bg-white">
        <div className={styles.content}>
          <SectionHeader
            eyebrow="분야별 사례"
            title="목적에 따라 찾아보는 10개의 성과"
            description="공공조달 입찰, 입점·제휴, 대회·수상 사례를 같은 정보 기준으로 비교할 수 있습니다."
            linkHref="/portfolio/ppt"
            linkLabel="PPT 포트폴리오 보기"
          />
          <div className="mt-10">
            <BiddingCaseTabs groups={groups} />
          </div>
        </div>
      </section>

      {ledger.total > 0 && payload ? (
        <section className="border-b border-[var(--line)] bg-[#f6f6f4]">
          <div className={styles.content}>
            <SectionHeader
              eyebrow="전체 성과 내역"
              title={`낙찰·입점·인증${selectByCategory(payload, ["대회"]).total ? "·수상" : ""} ${ledger.total}건`}
              description={`${ledgerCaption(ledger.years, ledger.companies.length, ledger.total)} · 계약금액은 공개 가능한 건만 적었습니다. 기업 보호를 위해 상호 대신 업종으로 적었습니다.`}
            />
            <ProgramResultsList
              companies={ledger.companies}
              others={ledger.others}
              rowsPerCompany={payload.rowsPerCompany ?? 3}
              updatedAt={payload.updatedAt}
            />
          </div>
        </section>
      ) : null}

      <section className="bg-white">
        <div className={styles.content}>
          <SectionHeader
            eyebrow="진행 방식"
            title="분석부터 발표까지 한 흐름으로"
            description="예쁜 문서를 만드는 데서 멈추지 않고 평가와 의사결정의 순간까지 고려합니다."
          />
          <ol className="mt-10 grid border-y border-[var(--line)] sm:grid-cols-2 lg:grid-cols-4">
            {workingProcess.map((item, index) => {
              const Icon = item.icon;
              return (
                <li
                  key={item.step}
                  className={
                    index
                      ? "border-t border-[var(--line)] py-7 sm:border-l sm:border-t-0 sm:px-6 lg:py-8"
                      : "py-7 sm:px-6 lg:py-8"
                  }
                >
                  <div className="flex items-center justify-between">
                    <Icon size={24} className="text-[#eb6826]" aria-hidden="true" />
                    <span className="text-[14px] font-bold text-[#888888]">{item.step}</span>
                  </div>
                  <h3 className="mt-5 text-lg font-bold text-[#171717]">{item.title}</h3>
                  <p className="mt-3 text-base lg:text-[17px] leading-7 text-[var(--muted)]">{item.description}</p>
                </li>
              );
            })}
          </ol>
          <p className="mt-6 text-center text-[14px] leading-6 text-[var(--muted)]">
            공개 사례 {allItems.length}건은 고객사 보호를 위해 업종형 익명명으로 표기했습니다.
          </p>
        </div>
      </section>

      <ContactBand />
    </div>
  );
}