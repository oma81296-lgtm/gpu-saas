import { BRAND } from "@/lib/brand";
import { getLLMText, source } from "@/lib/source";

export const revalidate = false;

export async function GET() {
  const pages = source.getPages();
  const sections = await Promise.all(pages.map(getLLMText));

  const header = `# ${BRAND.name} — Complete Documentation\n\n> ${BRAND.tagline}\n\n---\n\n`;

  return new Response(header + sections.join("\n\n---\n\n"), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
    },
  });
}
