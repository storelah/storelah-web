import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { ActivityHeartbeat } from "@/components/ActivityHeartbeat";
import { ConsentGate } from "@/components/auth/ConsentGate";
import { DockHost, DockProvider } from "@/components/DockSlot";
import { TabBar } from "@/components/TabBar";
import { PhoneHeader } from "@/components/PhoneHeader";
import { SimulationBanner } from "@/components/SimulationBanner";
import { requirePageAccess } from "@/lib/access";
import { DESCRIPTION, SITE_NAME } from "@/lib/site";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

/** Members-only pages: "<Page> — storelah", never indexed (robots.ts disallows them too). */
export const metadata: Metadata = {
  title: { default: SITE_NAME, template: `%s — ${SITE_NAME}` },
  description: DESCRIPTION,
  robots: { index: false, follow: false },
};

/**
 * One shell for every app page, on every screen size: a slim header (the wordmark, home to the landing page) and the
 * floating tab bar at the bottom with the record button in its middle (TabBar: Apps, record, Notifications on a phone;
 * Apps, Build, record, Notifications, Profile and an Admin button from sm up). Members only: anyone not signed in with the
 * pre-release code is sent to the landing page to enter it, and comes back to the page they asked for
 * (requirePageAccess; the proxy turns away a request without a session cookie before it gets here).
 * Until the member agrees to AI processing (aiConsentAt, also given on the phone) the consent screen is drawn in place
 * of the app, with no page, tab bar or record button, so nothing is recorded or typed first; the URL stays, so agreeing
 * opens the page they asked for. An admin simulating an account never sees it: consent is the person's own.
 */
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const member = await requirePageAccess();
  const admin = member.role === "admin" && !member.simulation;

  if (!member.aiConsentAt && !member.simulation) {
    return (
      <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full`}>
        <body className="flex min-h-full flex-col">
          <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-8 pt-8 sm:px-6">
            <ConsentGate />
          </main>
        </body>
      </html>
    );
  }

  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full`}>
      <body className="flex min-h-full flex-col">
        <SimulationBanner />
        {/* Active app time for the admin's cost report; not while an admin views someone else's account. */}
        <ActivityHeartbeat enabled={!member.simulation} />
        <DockProvider>
          <PhoneHeader />
          {/* pb-32: the page ends clear of the floating tab bar and its record button. */}
          <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-32 pt-8 sm:px-6">{children}</main>
          <TabBar admin={admin} />
          {/* The record button (voice orb and "Aa"). */}
          <DockHost userId={member.userId} />
        </DockProvider>
      </body>
    </html>
  );
}
