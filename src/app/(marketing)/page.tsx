import type { Metadata } from "next";
import { Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import { Reveal } from "@/components/landing/Reveal";
import { GridPattern } from "@/components/magicui/GridPattern";
import { WaitlistForm } from "@/components/landing/WaitlistForm";
import { HeroStage } from "@/components/landing/HeroStage";
import { SpeakSequence } from "@/components/landing/SpeakSequence";
import { ClaudeChat } from "@/components/landing/ClaudeChat";
import { DemoPhone } from "@/components/landing/DemoPhone";
import { MeshBackdrop } from "@/components/landing/MeshBackdrop";
import { TemplateCards } from "@/components/landing/TemplateCards";
import { FooterHiring } from "@/components/landing/FooterHiring";
import ShinyText from "@/components/reactbits/ShinyText";
import { getOpenPositions } from "@/lib/positions";
import { HoldUnlock } from "@/components/landing/HoldUnlock";
import { OpenAppButton } from "@/components/landing/OpenAppButton";
import { SignInNotice } from "@/components/landing/SignInNotice";
import { DESCRIPTION, SITE_NAME, SLOGAN, siteOrigin } from "@/lib/site";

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
const FOOT_LINK = "rounded-sm text-white/70 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";

/**
 * The waitlist landing page, each scene one screen tall (svh, so a phone's browser bars never cut one) and on its own
 * background: say it; you just speak; then let Claude analyse it; see it in the app; our templates (each opens its
 * tour, /tour/[slug]); more to come; the footer.
 */
export default async function LandingPage() {
  const positions = await getOpenPositions();
  return (
    <main>
      <JsonLd />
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
            {SLOGAN}
          </h1>
          <div style={step(1)} id="join" className="enter mt-8 flex w-full justify-center">
            <WaitlistForm source="landing-hero" note="First 1,000 users get free credits." />
          </div>
        </div>

        <div className="phone-rise relative mt-9 w-[min(72vw,340px)] shrink-0 sm:mt-10 lg:w-[400px]">
          <HeroStage />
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
          <div data-reveal className="mt-9 w-full sm:mt-11">
            <SpeakSequence />
          </div>
        </div>
      </Reveal>

      {/* 3. Then let Claude analyse it. (white): the conversation straight on the page; it grows past one screen if it has to.
          "Claude" in Claude's orange with a band of light sweeping across it (React Bits ShinyText), as the founder chose. */}
      <Reveal as="section" className="flex min-h-svh snap-start snap-always items-center justify-center bg-white px-4 py-16">
        <div className="flex w-full max-w-3xl flex-col items-center text-center">
          <h2 data-reveal className={`${H2} text-ink`}>
            Then let <ShinyText text="Claude" color="#d97757" shineColor="#ffc4a8" speed={2} delay={1.2} /> analyse it.
          </h2>
          <div data-reveal className="mt-10 w-full sm:mt-13">
            <ClaudeChat />
          </div>
        </div>
      </Reveal>

      {/* 4. See it in the app: the live phone on the mesh gradient, a cursor opening Expenses and looking around it. */}
      <Reveal as="section" id="live" className="relative isolate flex h-svh snap-start snap-always items-center justify-center overflow-hidden px-4">
        <MeshBackdrop seed={7} className="mesh-live absolute inset-0 -z-10" />
        <div className="flex w-full flex-col items-center text-center">
          <p data-reveal className="live-line">
            See it in the app.
          </p>
          <div data-reveal className="live-phone">
            <DemoPhone demo="visuals" lazy title="storelah's Expenses: Open, then a look around the app, a cursor showing each tap" />
          </div>
        </div>
      </Reveal>

      {/* 5. Our templates: a row of tall cards, each its app as it opens; a ready one opens its tour. */}
      <Reveal as="section" id="templates" className="templates relative isolate flex h-svh snap-start snap-always flex-col justify-center overflow-hidden bg-white px-4">
        <h2 data-reveal className={`${H2} text-center text-ink`}>
          Our templates.
        </h2>
        <div data-reveal>
          <TemplateCards />
        </div>
      </Reveal>

      {/* 6. More to come: one line between the templates and the footer. */}
      <Reveal as="section" className="grid snap-start place-items-center bg-white px-4 py-28 text-center sm:py-40">
        <h2 data-reveal className={`${H2} text-ink`}>
          More templates are coming soon.
        </h2>
      </Reveal>

      {/* 7. Footer (black): the co-founder line and the basics. */}
      <footer className="snap-end bg-[#0a0a0a] px-5 pt-10 max-sm:pb-15 sm:px-8">
        <div className="pb-7">
          <FooterHiring positions={positions} />
        </div>
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 border-t border-white/10 py-6 text-[12px] text-white/45 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Image src="/brand/storelah-wordmark-reverse.svg" alt="storelah" width={81} height={16} className="h-4 w-auto" />
            <p className="mt-2">{SLOGAN}</p>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            <a href="mailto:team@storelah.com" className={FOOT_LINK}>
              team@storelah.com
            </a>
            <Link href="/privacy" className={FOOT_LINK}>
              Privacy
            </Link>
            {/* For people who already have the app: how to add storelah to Claude (a help page). */}
            <Link href="/claude" className={FOOT_LINK}>
              Connect Claude
            </Link>
            <span>© 2026 storelah</span>
          </div>
        </div>
      </footer>
    </main>
  );
}
