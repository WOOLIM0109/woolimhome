import type { MetadataRoute } from "next";
import { navFlatLinks } from "@/lib/schema";
import { toAbsoluteUrl } from "@/lib/site-config";
import { getPublishedColumns } from "@/lib/columns/data";
import { news } from "@/data/news";

/**
 * 사이트맵은 칼럼을 데이터베이스에서 읽습니다. 이 줄이 없으면 **빌드할 때 한 번 만들고
 * 끝**이라, 새 칼럼을 발행해도 재배포하기 전까지 사이트맵에 들어가지 않습니다.
 *
 * 2026-12-07 실측 — A10 칼럼을 발행한 직후 발행 글은 46개인데 사이트맵에는 45개뿐이었고,
 * 재배포하고 나서야 65개(칼럼 46개)가 됐습니다. 자동 생성 칼럼이 격일로 올라오므로
 * 발행할 때마다 사람이 재배포해야 하는 상태였습니다.
 *
 * 값은 `app/columns/page.tsx` 와 `app/columns/[slug]/page.tsx` 의 300초에 맞췄습니다.
 * 글이 화면에 보이는 때와 사이트맵에 들어가는 때가 어긋나지 않게 하려는 것입니다.
 */
export const revalidate = 300;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const links = [...navFlatLinks(), { label: "상담문의", href: "/contact" }];
  const unique = Array.from(new Map(links.map((link) => [link.href, link])).values());
  const columns = await getPublishedColumns();

  return [
    {
      url: toAbsoluteUrl("/"),
      lastModified: now,
      changeFrequency: "weekly",
      priority: 1,
    },
    ...unique.map((link) => ({
      url: toAbsoluteUrl(link.href),
      lastModified: now,
      changeFrequency: link.href.includes("news") || link.href.includes("columns") ? "weekly" as const : "monthly" as const,
      priority: link.href === "/contact" ? 0.9 : 0.75,
    })),
    ...columns.map((post) => ({
      url: toAbsoluteUrl(`/columns/${post.slug}`),
      lastModified: new Date(post.updated_at),
      changeFrequency: "monthly" as const,
      priority: 0.8,
    })),
    ...news.filter((item) => item.slug).map((item) => ({
      url: toAbsoluteUrl(`/news/${item.slug}`),
      lastModified: new Date(item.date),
      changeFrequency: "yearly" as const,
      priority: 0.75,
    })),
  ];
}

