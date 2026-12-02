import { docs } from "fumadocs-mdx:collections/server";
import { type InferPageType, loader } from "fumadocs-core/source";
import { getDocsHost } from "@/lib/domains";

export const source = loader({
  baseUrl: getDocsHost() ? "/" : "/docs",
  source: docs.toFumadocsSource(),
});

export async function getLLMText(page: InferPageType<typeof source>) {
  const processed = await page.data.getText("processed");

  return `# ${page.data.title} (${page.url})

${page.data.description ? `> ${page.data.description}\n\n` : ""}${processed}`;
}
