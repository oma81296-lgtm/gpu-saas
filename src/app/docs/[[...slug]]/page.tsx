import { createRelativeLink } from "fumadocs-ui/mdx";
import {
  DocsBody,
  DocsDescription,
  DocsPage,
  DocsTitle,
} from "fumadocs-ui/layouts/notebook/page";
import type { ComponentProps } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BRAND } from "@/lib/brand";
import {
  getDocsHost,
  getMainAppHref,
  isLocalHost,
  isMainAppPath,
} from "@/lib/domains";
import { JsonLd } from "@/components/json-ld";
import { buildAbsoluteUrl, buildPageMetadata } from "@/lib/seo";
import { source } from "@/lib/source";
import { getMDXComponents } from "@/mdx-components";

function resolveDocCanonical(pageUrl: string): string {
  const docsHost = getDocsHost();
  if (!docsHost) return pageUrl;
  const protocol = isLocalHost(docsHost) ? "http:" : "https:";
  const normalized = pageUrl.startsWith("/") ? pageUrl : `/${pageUrl}`;
  return `${protocol}//${docsHost}${normalized}`;
}

export default async function Page(props: {
  params: Promise<{ slug?: string[] }>;
}) {
  const params = await props.params;
  const page = source.getPage(params.slug);
  if (!page) notFound();

  const MDXContent = page.data.body;
  const RelativeLink = createRelativeLink(source, page);
  const hasDocsHost = Boolean(getDocsHost());

  function DocsLink({ href, ...rest }: ComponentProps<"a">) {
    if (hasDocsHost && typeof href === "string" && href.startsWith("/") && isMainAppPath(href)) {
      return <a href={getMainAppHref(href).href} {...rest} />;
    }
    return <RelativeLink href={href} {...rest} />;
  }

  const canonicalUrl = resolveDocCanonical(page.url);
  const absoluteDocUrl = canonicalUrl.startsWith("http")
    ? canonicalUrl
    : buildAbsoluteUrl(canonicalUrl);

  const docJsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "TechArticle",
        headline: page.data.title,
        description: page.data.description || `${BRAND.name} documentation`,
        url: absoluteDocUrl,
        publisher: {
          "@type": "Organization",
          name: BRAND.name,
        },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Docs",
            item: resolveDocCanonical(hasDocsHost ? "/" : "/docs").startsWith(
              "http"
            )
              ? resolveDocCanonical(hasDocsHost ? "/" : "/docs")
              : buildAbsoluteUrl("/docs"),
          },
          {
            "@type": "ListItem",
            position: 2,
            name: page.data.title,
            item: absoluteDocUrl,
          },
        ],
      },
    ],
  };

  return (
    <DocsPage toc={page.data.toc} full={page.data.full} className="*:max-w-none">
      <JsonLd data={docJsonLd} />
      <DocsTitle>{page.data.title}</DocsTitle>
      <DocsDescription>{page.data.description}</DocsDescription>
      <DocsBody>
        <MDXContent
          components={getMDXComponents({
            a: DocsLink,
          })}
        />
      </DocsBody>
    </DocsPage>
  );
}

export async function generateStaticParams() {
  return source.generateParams();
}

export async function generateMetadata(props: {
  params: Promise<{ slug?: string[] }>;
}): Promise<Metadata> {
  const params = await props.params;
  const page = source.getPage(params.slug);
  if (!page) notFound();

  const title = `${page.data.title} — ${BRAND.name} Docs`;
  const description =
    page.data.description ||
    `Documentation for ${page.data.title} on ${BRAND.name}.`;

  return buildPageMetadata({
    title,
    description,
    path: resolveDocCanonical(page.url),
    ogType: "article",
  });
}
