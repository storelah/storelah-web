import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { ActivityHeartbeat } from "@/components/ActivityHeartbeat";
import { AppShell } from "@/components/AppShell";
import { DockHost, DockProvider } from "@/components/DockSlot";
import { MobileTabBar } from "@/components/MobileTabBar";
import { PhoneHeader } from "@/components/PhoneHeader";
import { LogInButton } from "@/components/Nav";
import { GateProvider, type GateStatus } from "@/components/auth/AccessGate";
import { SettingsMenu } from "@/components/SettingsMenu";
import { SimulationBanner } from "@/components/SimulationBanner";
import { getAccess } from "@/lib/access";
import { recentLogs } from "@/lib/apps";
import { currentTenantId } from "@/lib/db/tenant";
import { SIDEBAR_COLLAPSED, SIDEBAR_COOKIE } from "@/lib/sidebar";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "storelah",
  description: "Describe a tracker, get an app. Speak an entry, it lands in the right table.",
};

/**
 * One shell for everyone: the sidebar from sm up, and on a phone a slim header with the bottom tab bar and its record
 * button. Visitors (signed out, or still without the pre-release code) see every page, empty, and are asked to sign in
 * and enter the code when they try to do something (GateProvider). Members' latest logs are loaded for the sidebar.
 */
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const access = await getAccess();
  const member = access.signedIn && access.admitted ? access : null;
  const [logs, jar] = await Promise.all([
    // The sidebar is a convenience: if the list cannot be read, the page still renders, with an empty list.
    member
      ? currentTenantId()
          .then((tenantId) => recentLogs(tenantId))
          .catch(() => [])
      : [],
    cookies(),
  ]);

  const user = access.signedIn ? { name: access.name, email: access.email, admin: !!member && member.role === "admin", admitted: !!member } : null;
  // One clock for the render, so the sidebar's "5 min ago" is the same on the server and in the browser.
  const now = new Date().getTime();
  const gate: GateStatus = member ? "member" : access.signedIn ? "no-code" : "signed-out";

  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full`}>
      <body className="flex min-h-full flex-col">
        <SimulationBanner />
        {/* Active app time for the admin's cost report; not while an admin views someone else's account. */}
        <ActivityHeartbeat enabled={!!member && !member.simulation} />
        <GateProvider status={gate}>
          <DockProvider>
            <AppShell collapsed={jar?.get(SIDEBAR_COOKIE)?.value === SIDEBAR_COLLAPSED} user={user} logs={logs} now={now}>
              <PhoneHeader
                account={
                  user ? <SettingsMenu variant="avatar" admitted={user.admitted} admin={user.admin} name={user.name} email={user.email} /> : <LogInButton variant="avatar" />
                }
              />
              {/* pb-32: the page ends clear of the floating record button, and on a phone of the tab bar. */}
              <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-32 pt-8 sm:px-6">{children}</main>
              <MobileTabBar signedIn={!!user} />
              {/* The record button (voice orb and "Aa"): only for someone with an account to log into. */}
              {user && <DockHost />}
            </AppShell>
          </DockProvider>
        </GateProvider>
      </body>
    </html>
  );
}
