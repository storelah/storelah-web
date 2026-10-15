import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { isSubscribed, validUnsubscribe } from "@/lib/waitlist";
import { UnsubscribeButton, Unsubscribed } from "@/components/landing/UnsubscribeButton";

export const metadata: Metadata = { title: "Unsubscribe · storelah", robots: { index: false, follow: false } };

/**
 * Where the email's "Unsubscribe" link lands. It asks once before acting, so a mail scanner that opens links cannot
 * unsubscribe anyone; the button POSTs to /api/waitlist/unsubscribe with the same signed id. Opened again once the
 * address is off the list, it says so instead of asking. Styled as the landing page.
 */
export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const id = Number(params.id);
  const token = typeof params.t === "string" ? params.t : "";
  const valid = validUnsubscribe(id, token);
  const subscribed = valid && (await isSubscribed(id));

  return (
    <main className="flex min-h-svh flex-col items-center bg-white px-5">
      <header className="flex h-16 w-full max-w-6xl items-center sm:h-20 sm:px-3">
        <Link href="/" aria-label="storelah home">
          <Image src="/brand/storelah-wordmark.svg" alt="storelah" width={101} height={20} priority className="h-5 w-auto" />
        </Link>
      </header>
      <div className="flex w-full max-w-md flex-1 flex-col items-center justify-center pb-24 text-center">
        {subscribed ? (
          <UnsubscribeButton id={id} token={token} />
        ) : valid ? (
          <Unsubscribed />
        ) : (
          <>
            <h1 className="text-balance text-[2rem] font-bold leading-[1.05] tracking-[-0.045em] text-ink sm:text-[2.5rem]">This link is not valid.</h1>
            <p className="mt-4 text-[15px] leading-6 text-ink-2">
              Reply to any email from us, or write to{" "}
              <a href="mailto:team@storelah.com" className="font-semibold text-ink underline underline-offset-2">
                team@storelah.com
              </a>
              , and we will take you off the list.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
