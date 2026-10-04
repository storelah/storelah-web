import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { AppShell } from "@/components/AppShell";
import { DockHost, DockProvider } from "@/components/DockSlot";
import { MobileTabBar } from "@/components/MobileTabBar";
import { Nav } from "@/components/Nav";
import { SettingsMenu } from "@/components/SettingsMenu";
import { SimulationBanner } from "@/components/SimulationBanner";
import { getAccess } from "@/lib/access";
import { listConversations } from "@/lib/conversations";
import { currentTenantId } from "@/lib/db/tenant";
import { SIDEBAR_COLLAPSED, SIDEBAR_COOKIE } from "@/lib/sidebar";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "storelah",
  description: "Describe a tracker, get an app. Speak an entry, it lands in the right table.",
};

/** The wordmark; on every screen it leads back to Build ("/"). */
function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2.5 rounded-[var(--radius-md)] text-base font-medium tracking-tight outline-none focus-visible:ring-4 focus-visible:ring-surface-2">
      <span aria-hidden className="flex h-7 w-7 items-center justify-center rounded-[9px] bg-ink text-sm font-semibold leading-none text-bg">
        s
      </span>
      storelah
    </Link>
  );
}

/**
 * Two shells. Visitors (signed out, or waiting for the pre-release code) get the top bar with Log in or Settings.
 * Admitted users get the app shell: the sidebar from sm up, and on a phone a slim header (brand, account) with the
 * bottom tab bar and its record button. Their conversations are loaded here for the sidebar.
 */
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const access = await getAccess();
  const member = access.signedIn && access.admitted ? access : null;
  const [conversations, jar] = member
    ? await Promise.all([
        // The sidebar is a convenience: if the list cannot be read, the page still renders, with an empty list.
        currentTenantId()
          .then((tenantId) => listConversations(tenantId, member.userId, 30))
          .catch(() => []),
        cookies(),
      ])
    : [[], null];

  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full`}>
      <body className="flex min-h-full flex-col">
        <SimulationBanner />
        {member ? (
          <DockProvider>
            <AppShell collapsed={jar?.get(SIDEBAR_COOKIE)?.value === SIDEBAR_COLLAPSED} user={{ name: member.name, email: member.email, admin: member.role === "admin" }} conversations={conversations}>
              <header className="sticky top-0 z-30 border-b border-line/70 bg-bg/80 backdrop-blur-xl sm:hidden">
                <div className="flex h-14 items-center justify-between gap-3 pl-4 pr-2">
                  <Brand />
                  <SettingsMenu variant="avatar" admitted admin={member.role === "admin"} name={member.name} email={member.email} />
                </div>
              </header>
              {/* pb-32: the page ends clear of the floating record button, and on a phone of the tab bar. */}
              <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-32 pt-8 sm:px-6">{children}</main>
              <MobileTabBar />
              <DockHost />
            </AppShell>
          </DockProvider>
        ) : (
          <>
            {/* overflow-x-clip: the Log in button's glow reaches past the screen edge, which would make a phone page scroll sideways. */}
            <header className="sticky top-0 z-30 overflow-x-clip border-b border-line/70 bg-bg/80 backdrop-blur-xl">
              <div className="mx-auto flex h-18 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
                <Brand />
                <Nav user={access.signedIn ? { name: access.name, email: access.email } : null} />
              </div>
            </header>
            <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-32 pt-8 sm:px-6">{children}</main>
          </>
        )}
      </body>
    </html>
  );
}
