import type { Metadata, Viewport } from "next";
import { Geist, Manrope } from "next/font/google";
import "./marketing.css";

const manrope = Manrope({ variable: "--font-manrope", subsets: ["latin"], display: "swap" });
/** The app's own face, for the words the hero phone draws over its capture of the app (HeroPhone.tsx). */
const geist = Geist({ variable: "--font-geist-sans", subsets: ["latin"], display: "swap" });

const title = "storelah — The simplest way to store data";
const description = "The simplest way to store data. Join the waitlist.";

/** Absolute base for the share image: the app's origin (BETTER_AUTH_URL, or Railway's public domain, as auth uses). */
const origin =
  process.env.BETTER_AUTH_URL ||
  (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : "http://localhost:3000");

export const metadata: Metadata = {
  metadataBase: new URL(origin),
  title,
  description,
  openGraph: {
    title,
    description,
    siteName: "storelah",
    type: "website",
    images: [{ url: "/landing/og.png", width: 1200, height: 630, alt: "storelah on a laptop: a Spending app" }],
  },
  twitter: { card: "summary_large_image", title, description, images: ["/landing/og.png"] },
};

export const viewport: Viewport = { themeColor: "#ffffff" };

/** The marketing site's own root layout: no app shell, no sign-in, just the page. */
export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${manrope.variable} ${geist.variable}`}>
      <body className="min-h-full overflow-x-clip bg-white text-ink">
        {/* Without script the entrance never runs, so show everything. */}
        <noscript>
          <style>{"[data-reveal]{opacity:1!important}"}</style>
        </noscript>
        {children}
      </body>
    </html>
  );
}
