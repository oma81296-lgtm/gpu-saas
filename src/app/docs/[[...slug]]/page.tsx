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
import { getDocsHost, getMainAppHref, isMainAppPath } from "@/lib/domains";
import { source } from "@/lib/source";
import { getMDXComponents } from "@/mdx-components";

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

  return (
    <DocsPage toc={page.data.toc} full={page.data.full} className="*:max-w-none">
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

  return {
    title: `${page.data.title} — ${BRAND.name} Docs`,
    description: page.data.description,
  };
}
