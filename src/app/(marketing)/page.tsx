import Image from "next/image";
import { Reveal } from "@/components/landing/Reveal";
import { WaitlistForm } from "@/components/landing/WaitlistForm";
import { HeroPhone } from "@/components/landing/HeroPhone";
import { SpeakSequence } from "@/components/landing/SpeakSequence";
import { DeviceScene } from "@/components/landing/DeviceScene";
import { AppWheel } from "@/components/landing/AppWheel";

/** Order in the hero's CSS entrance (`.enter` in marketing.css): each step starts 80 ms after the last. */
const step = (i: number) => ({ "--i": i }) as React.CSSProperties;

/** Section headings: Manrope bold, tight. */
const H2 = "text-balance text-[2.5rem] font-bold leading-[1.02] tracking-[-0.045em] sm:text-6xl";

/**
 * The waitlist landing page: four scenes, each one screen tall (svh, so a phone's browser bars never cut one) and each
 * on its own background. Say it; you just speak; anything, on any device; join.
 */
export default function LandingPage() {
  return (
    <main>
      {/* 1. Hero (white): the line, the waitlist, and the app itself on a phone rising from the bottom of the screen. */}
      <section className="relative flex h-svh min-h-160 flex-col items-center overflow-hidden bg-white px-4">
        <header className="absolute inset-x-0 top-0 mx-auto flex h-16 max-w-6xl items-center px-5 sm:h-20 sm:px-8">
          <Image src="/brand/storelah-wordmark.svg" alt="storelah" width={101} height={20} priority className="h-5 w-auto" />
        </header>

        <div className="flex w-full flex-col items-center pt-[max(5.5rem,12svh)] text-center">
          <h1 style={step(0)} className="enter max-w-[13ch] text-balance text-[2.6rem] font-bold leading-[1.02] tracking-[-0.045em] text-ink sm:text-6xl lg:text-[4.25rem]">
            Say what you want to track.
          </h1>
          <div style={step(1)} id="join" className="enter mt-8 flex w-full justify-center">
            <WaitlistForm source="landing-hero" note="First 1,000 users get free credits." />
          </div>
        </div>

        <div className="phone-rise relative mt-9 w-[min(72vw,340px)] shrink-0 sm:mt-10 lg:w-[400px]">
          <HeroPhone />

          {/* Real pieces of the app beside the phone; they overlap only its frame. */}
          <div className="drift absolute right-[97%] top-[33%] hidden w-max items-center gap-3 rounded-2xl border border-[#e6e6e9] bg-white py-2.5 pl-2.5 pr-4 shadow-[0_10px_30px_-14px_rgb(10_10_10/0.22)] sm:flex">
            <Image src="/app-icons/wallet.webp" alt="" width={36} height={36} className="size-9" />
            <div className="text-left">
              <p className="text-[13px] font-semibold leading-tight tracking-[-0.01em] text-ink">Nasi lemak</p>
              <p className="text-[12px] leading-tight text-ink-2">RM 5.00 · Cash</p>
            </div>
            <span className="ml-1 rounded-full bg-[#eef2ff] px-2 py-1 text-[11px] font-semibold text-brand">Spending</span>
          </div>
          <div className="drift-late absolute left-[97%] top-[22%] hidden w-max items-center gap-3 rounded-2xl border border-[#e6e6e9] bg-white py-2.5 pl-2.5 pr-4 shadow-[0_10px_30px_-14px_rgb(10_10_10/0.22)] lg:flex">
            <Image src="/app-icons/dumbbell.webp" alt="" width={36} height={36} className="size-9" />
            <div className="text-left">
              <p className="text-[13px] font-semibold leading-tight tracking-[-0.01em] text-ink">Bench press</p>
              <p className="text-[12px] leading-tight text-ink-2">3 × 8 · 60 kg</p>
            </div>
            <span className="ml-1 rounded-full bg-[#eef2ff] px-2 py-1 text-[11px] font-semibold text-brand">Gym</span>
          </div>
        </div>
      </section>

      {/* 2. You just speak. (dark navy fluted glass) */}
      <Reveal as="section" className="fluted relative isolate flex h-svh min-h-136 items-center justify-center overflow-hidden px-4">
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

      {/* 3. Anything, on any device. (off-white): pinned while scrolling steps through the things people track. */}
      <DeviceScene
        heading={
          <>
            Anything you track.
            <br />
            <span className="text-ink-3">On any device.</span>
          </>
        }
      />

      {/* 4. Footer (black, one screen): every kind of app people could build, turning slowly; the basics below. */}
      <footer className="relative flex h-svh min-h-128 flex-col overflow-hidden bg-[#0a0a0a] px-5 sm:px-8">
        <div className="flex flex-1 items-center">
          <AppWheel />
        </div>
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 border-t border-white/10 py-6 text-[12px] text-white/45 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Image src="/brand/storelah-wordmark-reverse.svg" alt="storelah" width={81} height={16} className="h-4 w-auto" />
            <p className="mt-2">Apps within an app.</p>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            <a href="mailto:hello@storelah.com" className="rounded-sm text-white/70 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
              hello@storelah.com
            </a>
            <span>Made in Malaysia</span>
            <span>© 2026 storelah</span>
          </div>
        </div>
      </footer>
    </main>
  );
}
