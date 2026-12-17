import type { Metadata, Viewport } from "next";
import { DM_Sans, Hind_Siliguri, IBM_Plex_Mono, Sora } from "next/font/google";
import DevSandboxBar from "@/components/dev-sandbox-bar";
import Pwa from "@/components/pwa";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { LanguageProvider } from "@/lib/i18n";
import "./globals.css";

// Pure Tonal Sora: Sora headings, DM Sans UI/body, IBM Plex Mono numerals, Hind Siliguri Bengali.
const sora = Sora({ subsets: ["latin"], weight: ["600", "700"], variable: "--font-sora" });
const dmSans = DM_Sans({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-dm" });
const ibmPlexMono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["500", "600", "700"], variable: "--font-mono" });
// Bangla: every Bengali glyph in the product comes from one family, so conjuncts never mix.
const hindSiliguri = Hind_Siliguri({
  subsets: ["bengali", "latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-bangla",
  display: "swap",
});

export const metadata: Metadata = {
  title: "BloodRide BD - Find a blood donor near the hospital",
  description: "Hospital-approved blood requests, sent to eligible donors close by in Dhaka with escorted two-way rides.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#0a0d12" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${sora.variable} ${dmSans.variable} ${ibmPlexMono.variable} ${hindSiliguri.variable}`}
    >
      <body>
        <LanguageProvider>
          <SiteHeader />
          {children}
          <SiteFooter />
          <Pwa />
          <DevSandboxBar />
        </LanguageProvider>
      </body>
    </html>
  );
}
