"use client";

/**
 * The top bar on every screen size, iOS-style: the wordmark in the middle, a link home to the landing page ("/"; a
 * member sees it with "Open app" to come back). Settings is the gear on Notifications on a phone and the Profile tab from sm up.
 * It sits flush with the page while at the top and only gains a hairline and a frosted fill once the page scrolls
 * under it, so a fresh screen reads as one clean surface.
 * Not on the Docs page while it is shown (DOCS_SHOWN), which reads full screen on a phone with its own pinned contents (DocsNav).
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { DOCS_SHOWN } from "@/app/(app)/docs/shown";
import { Wordmark } from "@/components/Brand";
import { cx } from "@/components/ui";

export function PhoneHeader() {
  const path = usePathname();
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // The docs page pins its own nav at the top; while it is hidden (a 404), the header stays.
  if (DOCS_SHOWN && path === "/docs") return null;

  return (
    <header
      className={cx(
        "sticky top-0 z-30 transition-[background-color,box-shadow,backdrop-filter] duration-200",
        scrolled ? "bg-bg/80 shadow-[0_1px_0_var(--color-line)] backdrop-blur-xl" : "bg-bg",
      )}
    >
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-center px-3 sm:h-16 sm:px-6">
        <Link
          href="/"
          aria-label="storelah home"
          className="rounded-[var(--radius-md)] px-2 py-1.5 outline-none focus-visible:ring-4 focus-visible:ring-surface-2"
        >
          <Wordmark height={20} priority />
        </Link>
      </div>
    </header>
  );
}
