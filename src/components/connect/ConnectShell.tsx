import Image from "next/image";
import Link from "next/link";

/** The connect pages' frame: the landing page's header and a centred column, in the design system's tokens and type scale. */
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
  return <h1 className="text-balance text-2xl font-bold leading-tight tracking-tight text-ink sm:text-3xl">{children}</h1>;
}

export function ConnectText({ children }: { children: React.ReactNode }) {
  return <p className="mt-4 text-base leading-6 text-ink-2">{children}</p>;
}
