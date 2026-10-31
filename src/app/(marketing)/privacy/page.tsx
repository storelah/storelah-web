import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";

/** The share card stays the site's own (the marketing layout's openGraph and opengraph-image.tsx). */
export const metadata: Metadata = {
  title: "Privacy policy",
  description: "What storelah collects, who processes it, how long it is kept and how to delete it.",
  alternates: { canonical: "/privacy" },
};

const EFFECTIVE_DATE = "4 November 2026";

/**
 * Who handles your data for us, by kind and job: no vendor is named here. Which company does each job is in
 * docs/agents/working-notes.md ("Fixed decisions"), with the routing service's two routes in src/lib/ai/jev.ts and the
 * rest in the deploy's settings; keep this list in step with it. The sign-in buttons are named as people see them.
 */
const PROCESSORS: { name: string; purpose: string }[] = [
  { name: "Google sign-in", purpose: "Signs you in and gives us your Google account's name, email address and profile image." },
  { name: "Apple sign-in (when offered)", purpose: "Signs you in on Apple devices and gives us the name and email address you choose to share." },
  { name: "An AI speech-to-text service", purpose: "Turns your voice recordings into text." },
  {
    name: "An AI language service",
    purpose: "Files what you say into your apps, and in a voice conversation hears you and speaks the replies.",
  },
  {
    name: "An AI routing service, directly or through an AI gateway",
    purpose: "Reads the transcript of a capture to decide which app it belongs to and label it.",
  },
  { name: "A live audio service", purpose: "Carries the live audio of a voice conversation between your device and our voice assistant." },
  {
    name: "A tracing service",
    purpose:
      "Only when tracing is turned on: records the steps of a capture (the transcript and what was extracted, not the recording) so we can find and fix errors.",
  },
  { name: "The service that hosts our app", purpose: "Runs storelah and keeps its database." },
  { name: "A file storage service", purpose: "Stores your voice recordings." },
  { name: "An email service", purpose: "Sends our emails, such as the waitlist confirmation." },
];

const sectionTitle = "text-[1.25rem] font-bold tracking-[-0.03em] text-ink";
const body = "mt-3 text-[15px] leading-6 text-ink-2";
const list = "mt-3 list-disc space-y-2 pl-5 text-[15px] leading-6 text-ink-2";
const link = "font-semibold text-ink underline underline-offset-2";

/** The public privacy policy, linked from the landing footer and the app stores. Static: no client JS. Styled as the landing page. */
export default function PrivacyPage() {
  return (
    <main className="flex min-h-svh flex-col items-center bg-white px-5">
      <header className="flex h-16 w-full max-w-6xl items-center sm:h-20 sm:px-3">
        <Link href="/" aria-label="storelah home">
          <Image src="/brand/storelah-wordmark.svg" alt="storelah" width={101} height={20} priority className="h-5 w-auto" />
        </Link>
      </header>
      <article className="w-full max-w-2xl pt-8 pb-24 sm:pt-12">
        <h1 className="text-balance text-[2rem] font-bold leading-[1.05] tracking-[-0.045em] text-ink sm:text-[2.5rem]">Privacy policy</h1>
        <p className="mt-3 text-[13px] text-ink-3">Effective {EFFECTIVE_DATE}</p>
        <p className={body}>
          storelah keeps what you say or type as structured data you own. This page explains what we collect to do that,
          how we use it, who we provide it to, how long we keep it, and how you see and delete it.
        </p>

        <section className="mt-10">
          <h2 className={sectionTitle}>What we collect</h2>
          {/*
            Keep this list in step with what the app stores per person (src/lib/db/schema.ts and the Payload collections):
            auth_users / auth_sessions, the tenant's apps, records, captures and conversations, ai_usage_daily,
            latency_daily, voice_conversations, user_activity_daily, rate_limits, ai_usage_log, payload.waitlist, mcp_calls
            and the AI app connections (auth_oauth_clients, auth_oauth_consents, auth_oauth_refresh_tokens,
            auth_oauth_access_tokens; auth_jwks and the rest of auth_oauth_* hold no personal data).
          */}
          <ul className={list}>
            <li>Your account: the name, email address and profile image from your Google or Apple account.</li>
            <li>
              Sign-in sessions: the IP address and browser (user agent) of each device you are signed in on, to keep your
              account secure.
            </li>
            <li>
              What you put in: your apps, their entries, your voice recordings, their transcripts and what we extracted from
              them, and the chats saved from when storelah could build apps.
            </li>
            <li>
              Where an entry was made, only for tables that have a place column (such as a run&apos;s &quot;Where&quot;): your
              device&apos;s location when the entry is saved, with the place&apos;s name your phone looks up, if you allow
              location access. It is stored with that entry only, never in the background and never for other tables. You
              can turn it off in your device&apos;s settings at any time.
            </li>
            <li>
              Waitlist: the email address you enter on our home page, even if you never sign in, with your browser (user
              agent) and a salted hash of your IP address (never the address itself) to spot abuse. Unsubscribing (there is
              a link in every email) stops the emails, but we keep the address, marked as unsubscribed, so it is not emailed
              again. To have it removed, email{" "}
              <a href="mailto:team@storelah.com" className={link}>
                team@storelah.com
              </a>
              .
            </li>
            <li>
              Usage: how many captures, voice conversations and AI requests you make, how long they take, and how many
              seconds a day you actively use the app, so we can apply fair-use limits and understand our costs.
            </li>
            <li>
              AI apps you connect yourself: which app, what you allowed it to do (read your data, or
              also change entries) and when you connected it, with the sign-in tokens that let it act for you. To stop
              abuse, requests that register or introduce an AI app are counted per minute by a salted hash of your IP
              address, never the address itself.
            </li>
            <li>
              What a connected AI app did: for each request it made, which kind of request (for example &quot;read
              entries&quot;), in which app, when, and whether it worked. Never what it asked for or what it got back.
            </li>
            <li>
              AI request samples: for every AI request that fails and a small sample of the others, a shortened copy of
              what was sent and returned (for example a transcript), so we can find and fix errors.
            </li>
          </ul>
          <p className={body}>We do not sell your data and we do not use it for advertising.</p>
        </section>

        <section className="mt-10">
          <h2 className={sectionTitle}>How we use it</h2>
          <p className={body}>
            When you record or type an entry, we send it to outside AI services. One turns a recording into text, one
            decides which app and table the entry belongs in, and one reads it to fill in the entry. The entry is then
            saved in your app.
          </p>
          <p className={body}>
            In a voice conversation, the live audio goes to our voice assistant, which uses an AI service to hear you and
            speak its replies.
          </p>
        </section>

        <section className="mt-10">
          <h2 className={sectionTitle}>Who we provide it to</h2>
          <p className={body}>
            We provide your data only to the kinds of services below. They work for us and handle your data on our
            behalf, only for the purpose listed. storelah asks your permission before it first sends what you say or type
            to the AI services.
          </p>
          <dl className="mt-4 divide-y divide-line border-y border-line">
            {PROCESSORS.map((p) => (
              <div key={p.name} className="py-3 sm:grid sm:grid-cols-[14rem_1fr] sm:gap-4">
                <dt className="text-[15px] font-semibold text-ink">{p.name}</dt>
                <dd className="mt-1 text-[15px] leading-6 text-ink-2 sm:mt-0">{p.purpose}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="mt-10">
          <h2 className={sectionTitle}>How long we keep it</h2>
          {/*
            The 14 days is the debug log's purge age (USAGE_CALL_LOG_DAYS, src/lib/usage/queue.ts); the 90 days is the AI
            activity log's (ACTIVITY_DAYS, src/lib/mcp/connections.ts purgeOldActivity). Change each together with its code.
          */}
          <p className={body}>
            We keep your account, apps, entries, recordings, transcripts and saved chats for as long as your account
            exists. AI request samples are deleted after 14 days. Usage is kept as daily totals per person.
          </p>
          <p className={body}>
            A connected AI app stays connected until you disconnect it. What connected AI apps did is kept for 90 days,
            then deleted. In Settings, under Connected AIs, Disconnect removes an app&apos;s access at once (and its
            sign-in tokens), and Clear activity deletes the record of what they did.
          </p>
        </section>

        <section className="mt-10">
          <h2 className={sectionTitle}>Seeing and deleting your data</h2>
          <p className={body}>
            You can see your apps, their entries and what you said in the storelah app at any time, and change or delete
            an entry there. To ask what else we hold about you, write to{" "}
            <a href="mailto:team@storelah.com" className={link}>
              team@storelah.com
            </a>
            .
          </p>
          {/*
            The in-app path is the mobile Settings "Delete Account" (apps/mobile/app/settings/delete-account.tsx), which calls
            Better Auth's deleteUser (src/lib/auth.ts). The scope below must match what account-delete.test.ts asserts
            (src/lib/account-delete.ts); an emailed request is handled the same way.
          */}
          <p className={body}>
            To delete your account in the storelah app, open Settings and tap Delete account. You may be asked to sign in
            again to confirm it&apos;s you. You can also email{" "}
            <a href="mailto:team@storelah.com" className={link}>
              team@storelah.com
            </a>{" "}
            from the address you sign in with and we will delete it for you. Either way, that removes your workspace (apps
            and entries), your recordings and their transcripts, and clears the details stored with your usage records.
            Aggregate usage counts, which no longer contain what you said or saved, are kept.
          </p>
        </section>

        <section className="mt-10">
          <h2 className={sectionTitle}>Contact</h2>
          <p className={body}>
            Questions or requests about your data: write to{" "}
            <a href="mailto:team@storelah.com" className={link}>
              team@storelah.com
            </a>
            .
          </p>
        </section>
      </article>
    </main>
  );
}
