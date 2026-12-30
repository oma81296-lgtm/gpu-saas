import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { AuthProvider } from "@/components/auth-provider";
import { ThemeProvider } from "@/components/theme-provider";
import { TopUpProvider } from "@/components/topup-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { WhopPixel } from "@/components/whop-pixel";
import { BRAND } from "@/lib/brand";
import { getActivePaymentProvider } from "@/lib/payment-provider";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const siteTitle = `${BRAND.name} — ${BRAND.tagline}`;
const siteDescription =
  "Deploy dedicated Secure-tier NVIDIA H100, H200, B200, and RTX 4090/5090 GPU pods with one-click AI templates, native MCP automation, and per-second prepaid billing.";

function resolveMetadataBase(): URL {
  try {
    return new URL(BRAND.appUrl);
  } catch {
    return new URL("http://localhost:3000");
  }
}

export const metadata: Metadata = {
  metadataBase: resolveMetadataBase(),
  title: siteTitle,
  description: siteDescription,
  keywords: [
    "cloud GPU",
    "rent NVIDIA H100",
    "H200 cloud GPU",
    "B200 GPU hosting",
    "RTX 4090 cloud GPU",
    "RTX 5090 cloud GPU",
    "per-second GPU billing",
    "prepaid GPU cloud",
    "GPU MCP server",
    "one-click ComfyUI cloud",
    "vLLM cloud hosting",
  ],
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  openGraph: {
    type: "website",
    siteName: BRAND.name,
    title: siteTitle,
    description: siteDescription,
  },
  twitter: {
    card: "summary_large_image",
    title: siteTitle,
    description: siteDescription,
  },
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('voltgpu-theme');if(t==='light'){document.documentElement.classList.remove('dark');document.documentElement.style.colorScheme='light';}else{document.documentElement.classList.add('dark');document.documentElement.style.colorScheme='dark';}}catch(e){}})();`;

function getWhopPixelHeadScript(): string | null {
  if (getActivePaymentProvider() !== "whop") return null;
  const accountId = (process.env.NEXT_PUBLIC_WHOP_ACCOUNT_ID || "").trim();
  if (!/^biz_[a-zA-Z0-9]+$/.test(accountId)) return null;
  return `!function(w,d,s,u,n,a,b){if(w[n])return;a=w[n]={q:[],t:+new Date,s:[],o:u,track:function(){a.q.push([+new Date].concat([].slice.call(arguments)))},setScope:function(){a.s=[].slice.call(arguments).filter(function(x){return typeof x==="string"});a.q.push([+new Date,"setScope"].concat(a.s))},scope:function(){var c=[].slice.call(arguments);return{track:function(){a.q.push([+new Date].concat([].slice.call(arguments)).concat([{__scope:c}]))}}}};b=d.createElement(s);b.async=1;b.src=u+"/s.js";d.getElementsByTagName(s)[0].parentNode.insertBefore(b,d.getElementsByTagName(s)[0])}(window,document,"script","https://t.whop.tw","whop");whop.setScope("${accountId}");whop.track("page");`;
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const whopPixelScript = getWhopPixelHeadScript();

  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        {whopPixelScript && (
          <script dangerouslySetInnerHTML={{ __html: whopPixelScript }} />
        )}
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-zinc-950 text-zinc-100`}
      >
        <WhopPixel />
        <ThemeProvider>
          <TooltipProvider>
            <AuthProvider>
              <TopUpProvider>{children}</TopUpProvider>
            </AuthProvider>
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
