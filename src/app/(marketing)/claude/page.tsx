import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ConnectorLink } from "@/components/landing/ConnectorLink";
import { WaitlistForm } from "@/components/landing/WaitlistForm";
import { claudeConnectUrl } from "@storelah/shared/mcp/connected-ais";
import { mcpResourceUrl } from "@storelah/shared/mcp/scopes";
import { env } from "@/lib/env";
import { SITE_NAME } from "@/lib/site";

const title = "Connect storelah to Claude";
const description = "Add storelah to Claude in three steps, then ask Claude about your data.";

/** Its own share text; the picture stays the site's (opengraph-image.tsx). */
export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/claude" },
  openGraph: { title, description, siteName: SITE_NAME, type: "website", locale: "en_MY" },
  twitter: { card: "summary_large_image", title, description },
};

const stepTitle = "text-[1.25rem] font-bold tracking-[-0.03em] text-ink";
const body = "mt-2 text-[15px] leading-6 text-ink-2";

/**
 * How to add storelah to Claude: a help page for people who already have the app (linked quietly from the landing's
 * footer; the landing's own call is the waitlist, and a member connects from Settings → Connected AIs). Public,
 * because Claude's connector directory asks for setup documentation.
 * The steps are the ones Settings → Connected AIs gives a member (CONNECT_COPY in @storelah/shared/mcp/connected-ais,
 * web and phone): Claude's add-connector dialog filled in with storelah, or the link pasted as a custom connector, on
 * the web or the desktop app (the Claude phone app uses a connector but cannot add one); then Continue with Google on
 * /connect and Allow on /connect/consent. The link is the MCP endpoint, https://www.storelah.com/mcp in production,
 * built as Settings builds it, from BETTER_AUTH_URL (env.publicBaseUrl()), because it must be the resource its tokens
 * name (src/lib/auth.ts MCP_RESOURCE); never the bare domain: it redirects, and Claude drops the token on a
 * redirect to another host. storelah is pre-release, so the waitlist is here too. Static: the only script is the
 * copy button and the waitlist.
 */
export default function ClaudePage() {
  const url = mcpResourceUrl(env.publicBaseUrl());
  return (
    <main className="flex min-h-svh flex-col items-center bg-white px-5">
      <header className="flex h-16 w-full max-w-6xl items-center sm:h-20 sm:px-3">
        <Link href="/" aria-label="storelah home">
          <Image src="/brand/storelah-wordmark.svg" alt="storelah" width={101} height={20} priority className="h-5 w-auto" />
        </Link>
      </header>
      <article className="w-full max-w-2xl pt-8 pb-24 sm:pt-12">
        <h1 className="text-balance text-[2rem] font-bold leading-[1.05] tracking-[-0.045em] text-ink sm:text-[2.5rem]">{title}</h1>
        <p className="mt-3 text-[17px] leading-7 text-ink-2">Already have storelah? Add it to Claude, then ask Claude about anything you keep in it.</p>

        <ol className="mt-10 space-y-10">
          <li>
            <h2 className={stepTitle}>1. Add storelah to Claude</h2>
            <p className={body}>Open Claude on the web or the desktop app with storelah filled in, and add it.</p>
            <a
              href={claudeConnectUrl(url)}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 inline-flex h-12 items-center rounded-full bg-brand px-6 text-[13px] font-semibold uppercase tracking-[0.06em] text-white transition-colors hover:bg-brand-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              Open Claude
            </a>
            <p className={`${body} mt-6`}>Or add a custom connector in Claude yourself, with this link:</p>
            <div className="mt-3">
              <ConnectorLink url={url} />
            </div>
            <p className="mt-3 text-[13px] text-ink-3">Claude&apos;s Free plan allows one custom connector.</p>
          </li>
          <li>
            <h2 className={stepTitle}>2. Sign in</h2>
            <p className={body}>Claude sends you to storelah. Continue with Google, then choose Allow.</p>
          </li>
          <li>
            <h2 className={stepTitle}>3. Ask</h2>
            <p className={body}>Ask in any chat. It works in the Claude phone app too.</p>
          </li>
        </ol>

        <section className="mt-14 rounded-[18px] bg-paper px-5 py-8 sm:px-8">
          <h2 className={stepTitle}>No account yet?</h2>
          <p className={body}>storelah is in early access. Join the waitlist.</p>
          <WaitlistForm source="claude-page" note="First 1,000 users get free credits." className="mt-6" />
        </section>
      </article>
    </main>
  );
}
