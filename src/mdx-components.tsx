import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";
import { DocsGpuPricingTable } from "@/components/docs-gpu-pricing-table";

export function getMDXComponents(components?: MDXComponents): MDXComponents {
  return {
    ...defaultMdxComponents,
    DocsGpuPricingTable,
    ...components,
  };
}
