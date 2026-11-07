import type { Metadata, Viewport } from "next";
import { Geist, Manrope } from "next/font/google";
import { DESCRIPTION, SITE_NAME, SLOGAN, siteOrigin } from "@/lib/site";
import "./marketing.css";

const manrope = Manrope({ variable: "--font-manrope", subsets: ["latin"], display: "swap" });
/** The app's own face: the words the hero phone draws over its capture of the app (HeroPhone.tsx), the tours' figures. */
const geist = Geist({ variable: "--font-geist-sans", subsets: ["latin"], display: "swap" });

/**
 * Every marketing page: the home page's title and description (the positioning's own words, src/lib/site.ts), and a
 * title template so the others read "<Page> — storelah". The share card is opengraph-image.tsx / twitter-image.tsx.
 */
const title = `${SITE_NAME} — ${SLOGAN.replace(/\.$/, "")}`;

export const metadata: Metadata = {
  metadataBase: new URL(siteOrigin()),
  title: { default: title, template: `%s — ${SITE_NAME}` },
  description: DESCRIPTION,
  applicationName: SITE_NAME,
  openGraph: { title, description: DESCRIPTION, siteName: SITE_NAME, type: "website", locale: "en_MY" },
  twitter: { card: "summary_large_image", title, description: DESCRIPTION },
};

export const viewport: Viewport = { themeColor: "#ffffff" };

/** The marketing site's own root layout: no app shell, no sign-in, just the page. */
export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    // Smooth scrolling is for in-page jumps; Next turns it off while it moves between pages (the landing and its tours).
    <html lang="en" data-scroll-behavior="smooth" className={`${manrope.variable} ${geist.variable}`}>
      <body className="min-h-full overflow-x-clip bg-white text-ink">
        {/* Without script the entrance never runs, so show everything. */}
        <noscript>
          <style>{"[data-reveal],.ri,.sp-said .w,.sp-new [data-cell]{opacity:1!important;transform:none!important}.sp-new{height:auto!important}.sp-old{display:none!important}"}</style>
        </noscript>
        {children}
      </body>
    </html>
  );
}
