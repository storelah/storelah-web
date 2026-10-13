"use client";

/**
 * The top bar on every screen size, iOS-style: the wordmark in the middle (back to Build) and, for a visitor, Log in on
 * the right (a signed-in account is Settings: the gear on Logs on a phone, the Profile tab from sm up). It sits flush
 * with the page while at the top and only gains a hairline and a frosted fill once the page scrolls under it, so a
 * fresh screen reads as one clean surface.
 * Not on the Docs page, which reads full screen on a phone with its own pinned contents (DocsNav).
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Wordmark } from "@/components/Brand";
import { cx } from "@/components/ui";

export function PhoneHeader({ account }: { account: ReactNode }) {
  const path = usePathname();
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  if (path === "/docs") return null;

  return (
    <header
      className={cx(
        "sticky top-0 z-30 transition-[background-color,box-shadow,backdrop-filter] duration-200",
        scrolled ? "bg-bg/80 shadow-[0_1px_0_var(--color-line)] backdrop-blur-xl" : "bg-bg",
      )}
    >
      {/* Equal side columns keep the wordmark centred. */}
      <div className="mx-auto grid h-14 max-w-5xl grid-cols-[6.5rem_1fr_6.5rem] items-center px-3 sm:h-16 sm:px-6">
        <span aria-hidden />
        <Link
          href="/build"
          aria-label="Storelah, back to Build"
          className="mx-auto rounded-[var(--radius-md)] px-2 py-1.5 outline-none focus-visible:ring-4 focus-visible:ring-surface-2"
        >
          <Wordmark height={20} priority />
        </Link>
        <div className="flex justify-end">{account}</div>
      </div>
    </header>
  );
}
