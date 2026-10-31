import type { Metadata } from "next";
import { Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import { Reveal } from "@/components/landing/Reveal";
import { GridPattern } from "@/components/magicui/GridPattern";
import { WaitlistForm } from "@/components/landing/WaitlistForm";
import { HeroPhone } from "@/components/landing/HeroPhone";
import { SpeakSequence } from "@/components/landing/SpeakSequence";
import { ClaudeChat } from "@/components/landing/ClaudeChat";
import { FooterHiring } from "@/components/landing/FooterHiring";
import { getOpenPositions } from "@/lib/positions";
import { AppWheel } from "@/components/landing/AppWheel";
import { TravelOrb } from "@/components/landing/TravelOrb";
import { HoldUnlock } from "@/components/landing/HoldUnlock";
import { OpenAppButton } from "@/components/landing/OpenAppButton";
import { SignInNotice } from "@/components/landing/SignInNotice";
import { DESCRIPTION, SITE_NAME, siteOrigin } from "@/lib/site";

export const metadata: Metadata = { alternates: { canonical: "/" } };

/** Structured data for search engines: who we are (Organization), the site (WebSite) and what it is (SoftwareApplication). */
function JsonLd() {
  const url = siteOrigin();
  const data = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Organization", "@id": `${url}/#organization`, name: SITE_NAME, url, logo: `${url}/brand/storelah-sphere.svg`, email: "team@storelah.com" },
      { "@type": "WebSite", "@id": `${url}/#website`, name: SITE_NAME, url, description: DESCRIPTION, publisher: { "@id": `${url}/#organization` } },
      {
        "@type": "SoftwareApplication",
        name: SITE_NAME,
        url,
        description: DESCRIPTION,
        applicationCategory: "ProductivityApplication",
        operatingSystem: "Web",
        publisher: { "@id": `${url}/#organization` },
      },
    ],
  };
  // "<" escaped so nothing in the payload can close the script tag (docs: guides/json-ld).
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}

/** Order in the hero's CSS entrance (`.enter` in marketing.css): each step starts 80 ms after the last. */
const step = (i: number) => ({ "--i": i }) as React.CSSProperties;

/** A few softly filled cells in the hero grid, around the middle of a wide screen (columns, rows of 56 px). */
const GRID_SQUARES: [number, number][] = [
  [16, 2],
  [8, 8],
  [17, 9],
  [4, 5],
  [5, 10],
];

/** Section headings: Manrope bold, tight. */
const H2 = "text-balance text-[2.5rem] font-bold leading-[1.02] tracking-[-0.045em] sm:text-6xl";

/**
 * The waitlist landing page: four scenes, each one screen tall (svh, so a phone's browser bars never cut one) and each
 * on its own background. Say it; you just speak; then let Claude analyse it; the footer.
 */
export default async function LandingPage() {
  const positions = await getOpenPositions();
  return (
    <main>
      <JsonLd />
      {/* The record button that travels with the scroll from the hero to "You just speak.". */}
      <TravelOrb />
      {/* 1. Hero (white): the line, the waitlist, and the app itself on a phone rising from the bottom of the screen. */}
      <section className="relative isolate flex h-svh min-h-160 snap-start snap-always flex-col items-center overflow-hidden bg-white px-4">
        {/* A faint grid behind the headline and phone, fading out toward the edges (Magic UI Grid Pattern). */}
        <GridPattern
          width={56}
          height={56}
          squares={GRID_SQUARES}
          className="-z-10 fill-[#f6f7f9] stroke-[#eceef2] [mask-image:radial-gradient(52%_60%_at_50%_45%,#000_15%,transparent_80%)]"
        />
        <header className="absolute inset-x-0 top-0 mx-auto flex h-16 max-w-6xl items-center justify-between px-5 sm:h-20 sm:px-8">
          {/* Hold for 3 s: the early-access code box, for people given the pre-release code. */}
          <HoldUnlock />
          {/* By account: Open app for a member, Log out without the code; a visitor gets Log in only with the gate off. */}
          <Suspense fallback={null}>
            <OpenAppButton />
          </Suspense>
        </header>

        <div className="flex w-full flex-col items-center pt-[max(5.5rem,12svh)] text-center">
          {/* "Sign-in was cancelled. Try again.": Google sign-in came back here with ?error= (src/lib/sign-in-error.ts). */}
          <Suspense fallback={null}>
            <SignInNotice />
          </Suspense>
          <h1 style={step(0)} className="enter max-w-[13ch] text-balance text-[2.6rem] font-bold leading-[1.02] tracking-[-0.045em] text-ink sm:text-6xl lg:text-[4.25rem]">
            The simplest way to store data.
          </h1>
          <div style={step(1)} id="join" className="enter mt-8 flex w-full justify-center">
            <WaitlistForm source="landing-hero" note="First 1,000 users get free credits." />
          </div>
        </div>

        <div className="phone-rise relative mt-9 w-[min(72vw,340px)] shrink-0 sm:mt-10 lg:w-[400px]">
          <HeroPhone />

          {/* Real pieces of the app beside the phone, in the app's face; they overlap only its frame. A capture's row as
              Home's dark band draws it once saved, and a to-do as a light card on the sheet lists it. */}
          <div className="drift absolute right-[97%] top-[33%] hidden w-60 items-center gap-2 rounded-[20px] bg-[#0a0a0a] px-4 py-3 text-left font-[family-name:var(--font-geist-sans)] shadow-[0_10px_30px_-14px_rgb(10_10_10/0.45)] sm:flex">
            <svg viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="#4ade80" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <circle cx="12" cy="12" r="10" />
              <path d="m8 12.5 2.8 2.8L16.2 9.6" />
            </svg>
            <div className="min-w-0 flex-1">
              <p className="text-[16px] leading-[22px] text-white">Leg day</p>
              <p className="text-[12px] leading-4 text-[#8b8b94]">Saved to Exercise</p>
            </div>
            <span className="text-[16px] text-white">45 min</span>
          </div>
          <div className="drift-late absolute left-[97%] top-[22%] hidden w-60 rounded-[20px] border border-[#ececee] bg-[#f6f6f7] px-4 pb-3 pt-3 text-left font-[family-name:var(--font-geist-sans)] shadow-[0_10px_30px_-14px_rgb(10_10_10/0.22)] lg:block">
            <p className="text-[14px] leading-5 text-[#52525b]">Upcoming</p>
            <div className="mt-2 flex items-center gap-3">
              <span aria-hidden className="size-5 shrink-0 rounded-full border-[1.5px] border-[#c4c4cc]" />
              <div className="min-w-0 flex-1">
                <p className="text-[16px] leading-[22px] text-ink">Book the car service</p>
                <p className="text-[12px] leading-4 text-[#8b8b94]">Tomorrow</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. You just speak. (dark navy fluted glass) */}
      <Reveal as="section" className="fluted relative isolate flex h-svh snap-start snap-always min-h-136 items-center justify-center overflow-hidden px-4">
        <div aria-hidden className="absolute inset-0 -z-10">
          <div className="fluted-light" />
          <div className="fluted-ribs" />
          <div className="fluted-shade" />
        </div>
        <div className="flex w-full max-w-3xl flex-col items-center text-center">
          <h2 data-reveal className={`${H2} text-white`}>
            You just speak.
          </h2>
          <div data-reveal className="mt-10 w-full sm:mt-12">
            <SpeakSequence />
          </div>
        </div>
      </Reveal>

      {/* 3. Then let Claude analyse it. (off-white): Claude answers from the table just filled, then the way to connect it.
          On a phone it grows past one screen if it has to. */}
      <Reveal as="section" className="flex h-svh min-h-144 snap-start snap-always items-center justify-center overflow-hidden bg-paper px-4 max-sm:h-auto max-sm:min-h-svh max-sm:py-16">
        <div className="flex w-full max-w-3xl flex-col items-center text-center">
          <h2 data-reveal className={`${H2} text-ink`}>
            Then let Claude analyse it.
          </h2>
          <div data-reveal className="mt-10 w-full sm:mt-12">
            <ClaudeChat />
          </div>
          <Link
            data-reveal
            href="/claude"
            className="mt-8 flex h-12 items-center rounded-full bg-brand px-6 text-[13px] font-semibold uppercase tracking-[0.06em] text-white transition-colors hover:bg-brand-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:mt-10"
          >
            Connect Claude
          </Link>
        </div>
      </Reveal>

      {/* 4. Footer (black, one screen): kinds of data people keep, turning slowly; the co-founder line; the basics. */}
      <footer className="relative flex h-svh min-h-128 snap-start snap-always flex-col overflow-hidden bg-[#0a0a0a] px-5 max-sm:h-auto max-sm:min-h-svh sm:px-8">
        {/* The drum takes whatever height is left, so it gives way when the roles open below it. On a phone the roles
            are too long for one screen, so the drum keeps its height and the footer grows to fit them. */}
        <div className="flex min-h-0 flex-1 items-center max-sm:h-[58svh] max-sm:flex-none">
          <AppWheel className="h-full max-h-[30rem]" />
        </div>
        <div className="shrink-0 pb-8 max-sm:mt-auto sm:pb-10">
          <FooterHiring positions={positions} />
        </div>
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 border-t border-white/10 py-6 text-[12px] text-white/45 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Image src="/brand/storelah-wordmark-reverse.svg" alt="storelah" width={81} height={16} className="h-4 w-auto" />
            <p className="mt-2">The simplest way to store data.</p>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            <a href="mailto:team@storelah.com" className="rounded-sm text-white/70 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
              team@storelah.com
            </a>
            <Link href="/privacy" className="rounded-sm text-white/70 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
              Privacy
            </Link>
            <Link href="/claude" className="rounded-sm text-white/70 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
              Claude
            </Link>
            <span>Made in Malaysia</span>
            <span>© 2026 storelah</span>
          </div>
        </div>
      </footer>
    </main>
  );
}
