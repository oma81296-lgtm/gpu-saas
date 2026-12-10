import { BRAND } from "@/lib/brand";
import { getDocsHost, isLocalHost } from "@/lib/domains";
import { source } from "@/lib/source";

export const revalidate = false;

export async function GET() {
  const pages = source.getPages();
  const docsHost = getDocsHost();
  const baseUrl = docsHost
    ? `${isLocalHost(docsHost) ? "http:" : "https:"}//${docsHost}`
    : BRAND.appUrl.replace(/\/$/, "");

  const lines = [
    `# ${BRAND.name} Documentation`,
    "",
    `> ${BRAND.tagline}`,
    "",
    `Full single-file Markdown export: ${baseUrl}/llms-full.txt`,
    "",
    "## Pages",
    "",
    ...pages.map((page) => {
      const desc = page.data.description ? `: ${page.data.description}` : "";
      return `- [${page.data.title}](${baseUrl}${page.url})${desc}`;
    }),
    "",
  ];

  return new Response(lines.join("\n"), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
    },
  });
}
