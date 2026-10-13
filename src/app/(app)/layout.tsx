import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { ActivityHeartbeat } from "@/components/ActivityHeartbeat";
import { DockHost, DockProvider } from "@/components/DockSlot";
import { TabBar } from "@/components/TabBar";
import { PhoneHeader } from "@/components/PhoneHeader";
import { LogInButton } from "@/components/Nav";
import { GateProvider, type GateStatus } from "@/components/auth/AccessGate";
import { SimulationBanner } from "@/components/SimulationBanner";
import { getAccess } from "@/lib/access";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "storelah",
  description: "Describe a tracker, get an app. Speak an entry, it lands in the right table.",
};

/**
 * One shell for everyone, on every screen size: a slim header (the wordmark, and Log in for a visitor) and the floating
 * tab bar at the bottom with the record button in its middle (TabBar: Apps, record, Logs on a phone; Apps, Build,
 * record, Logs, Profile and an Admin button from sm up). Visitors (signed out, or still without the pre-release code)
 * see every page, empty, and are asked to sign in and enter the code when they try to do something (GateProvider).
 */
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const access = await getAccess();
  const member = access.signedIn && access.admitted ? access : null;
  const admin = !!member && member.role === "admin" && !member.simulation;
  const gate: GateStatus = member ? "member" : access.signedIn ? "no-code" : "signed-out";

  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full`}>
      <body className="flex min-h-full flex-col">
        <SimulationBanner />
        {/* Active app time for the admin's cost report; not while an admin views someone else's account. */}
        <ActivityHeartbeat enabled={!!member && !member.simulation} />
        <GateProvider status={gate}>
          <DockProvider>
            <PhoneHeader account={access.signedIn ? null : <LogInButton />} />
            {/* pb-32: the page ends clear of the floating tab bar and its record button. */}
            <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-32 pt-8 sm:px-6">{children}</main>
            <TabBar signedIn={access.signedIn} admin={admin} />
            {/* The record button (voice orb and "Aa"): only for someone with an account to log into. */}
            {access.signedIn && <DockHost />}
          </DockProvider>
        </GateProvider>
      </body>
    </html>
  );
}
