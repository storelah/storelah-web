import Image from "next/image";
import Link from "next/link";

/** The connect pages' frame: the landing page's header and a centred column, as the unsubscribe page has. */
export function ConnectShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-svh flex-col items-center bg-bg px-4">
      <header className="flex h-16 w-full max-w-6xl items-center sm:h-20 sm:px-3">
        <Link href="/" aria-label="storelah home">
          <Image src="/brand/storelah-wordmark.svg" alt="storelah" width={101} height={20} priority className="h-5 w-auto" />
        </Link>
      </header>
      <div className="flex w-full max-w-md flex-1 flex-col items-center justify-center pb-24 text-center">{children}</div>
    </main>
  );
}

export function ConnectTitle({ children }: { children: React.ReactNode }) {
  return <h1 className="text-balance text-[2rem] font-bold leading-[1.05] tracking-[-0.045em] text-ink sm:text-[2.5rem]">{children}</h1>;
}

export function ConnectText({ children }: { children: React.ReactNode }) {
  return <p className="mt-4 text-[15px] leading-6 text-ink-2">{children}</p>;
}

/** The pill buttons of the landing page, full width on a phone, in the design tokens (src/app/tokens.css). */
export const primaryButton =
  "flex h-12 w-full items-center justify-center rounded-full bg-brand px-6 text-[15px] font-semibold text-bg transition-colors hover:bg-brand-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-60";
export const secondaryButton =
  "flex h-12 w-full items-center justify-center rounded-full border border-line bg-bg px-6 text-[15px] font-semibold text-ink transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-60";
