import type { Metadata } from "next";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = {
  title: `Sign in — ${BRAND.name}`,
  description: `Sign in to your ${BRAND.name} account to manage dedicated GPU pods, SSH keys, and prepaid credits.`,
  alternates: {
    canonical: "/login",
  },
};

export default function LoginLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
