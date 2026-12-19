import type { Metadata } from "next";
import { Baloo_2, Inter, Noto_Sans_Devanagari, Noto_Sans_Kannada } from "next/font/google";
import localFont from "next/font/local";
import { NextIntlClientProvider } from "next-intl";
import { getLocale } from "next-intl/server";

import "./globals.css";
import { cn } from "~/lib/utils";
import { GlobalProviders } from "~/providers/global";

// headings: Baloo Tamma 2, round letters that read like food packaging; kept in app/fonts because
// Google's links for this font break Turbopack. One file per alphabet: Latin first, Kannada next in the stack
const baloo = localFont({
  src: [
    { path: "./fonts/baloo-tamma-2-latin-600-normal.woff2", weight: "600" },
    { path: "./fonts/baloo-tamma-2-latin-700-normal.woff2", weight: "700" },
  ],
  variable: "--font-baloo",
});
const balooKannada = localFont({
  src: [
    { path: "./fonts/baloo-tamma-2-kannada-600-normal.woff2", weight: "600" },
    { path: "./fonts/baloo-tamma-2-kannada-700-normal.woff2", weight: "700" },
  ],
  variable: "--font-baloo-kannada",
  preload: false,
});
// the same family drawn for Hindi; fetched only when Devanagari letters appear
const balooDeva = Baloo_2({ subsets: ["devanagari"], weight: ["600", "700"], variable: "--font-baloo-deva", preload: false });
const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

// fallbacks for Kannada and Hindi text; not preloaded, the browser fetches them only when those letters appear
const notoKannada = Noto_Sans_Kannada({ subsets: ["kannada"], variable: "--font-kannada", preload: false });
const notoDevanagari = Noto_Sans_Devanagari({ subsets: ["devanagari"], variable: "--font-devanagari", preload: false });

export const metadata: Metadata = {
  title: "Tejaswi trading company",
  description: "Wholesale grocery dealer",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const locale = await getLocale();

  return (
    // next-themes sets the theme class on <html> in the browser, so its attributes differ from the server render
    <html
      lang={locale}
      suppressHydrationWarning
      className={cn(baloo.variable, balooKannada.variable, balooDeva.variable, inter.variable, notoKannada.variable, notoDevanagari.variable)}
    >
      <body>
        <NextIntlClientProvider>
          <GlobalProviders>{children}</GlobalProviders>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
