import type { Metadata } from "next";
import Link from "next/link";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { MobileTabBar } from "@/components/MobileTabBar";
import { Nav } from "@/components/Nav";
import { getAccess } from "@/lib/access";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "storelah",
  description: "Describe a tracker, get an app. Speak an entry, it lands in the right table.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const access = await getAccess();
  const tabBar = access.signedIn && access.admitted;
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full`}>
      <body className="min-h-full flex flex-col">
        {/* overflow-x-clip: the Log in button's glow reaches past the screen edge, which would make a phone page scroll sideways. */}
        <header className="sticky top-0 z-30 overflow-x-clip border-b border-line/70 bg-bg/80 backdrop-blur-xl">
          <div className="mx-auto flex h-18 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
            <Link href="/" className="flex items-center gap-2.5 text-base font-medium tracking-tight">
              <span aria-hidden className="flex h-7 w-7 items-center justify-center rounded-[9px] bg-ink text-sm font-semibold leading-none text-bg">s</span>
              storelah
            </Link>
            <Nav user={access.signedIn ? { name: access.name, email: access.email } : null} admitted={access.signedIn && access.admitted} />
          </div>
        </header>
        {/* On a phone the page ends clear of the tab bar too. */}
        <main className={`mx-auto w-full max-w-5xl flex-1 px-4 pb-32 pt-8 sm:px-6 ${tabBar ? "max-sm:pb-48" : ""}`}>{children}</main>
        {tabBar && <MobileTabBar name={access.name} email={access.email} />}
      </body>
    </html>
  );
}
