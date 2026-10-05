"use client";

/**
 * The phone's top bar, iOS-style: the brand mark on the left (back to Build), the section's name in the middle, the
 * account on the right. It sits flush with the page while at the top and only gains a hairline and a frosted fill once
 * the page scrolls under it, so a fresh screen reads as one clean surface. Phones only; from sm up the sidebar takes over.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { cx } from "@/components/ui";

/** The name shown for each section; an app's own page shows its name in its own header, so the bar names the section. */
function sectionOf(path: string): string {
  if (path === "/") return "Build";
  const first = path.split("/")[1];
  return { apps: "Apps", logs: "Logs", chats: "Chats", admin: "Admin", profile: "Profile", docs: "Docs" }[first] ?? "";
}

export function PhoneHeader({ account }: { account: ReactNode }) {
  const path = usePathname();
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={cx(
        "sticky top-0 z-30 transition-[background-color,box-shadow,backdrop-filter] duration-200 sm:hidden",
        scrolled ? "bg-bg/80 shadow-[0_1px_0_var(--color-line)] backdrop-blur-xl" : "bg-bg",
      )}
    >
      <div className="grid h-14 grid-cols-[3rem_1fr_3rem] items-center px-2">
        <Link
          href="/"
          aria-label="storelah, back to Build"
          className="flex h-11 w-11 items-center justify-center rounded-full outline-none focus-visible:ring-4 focus-visible:ring-surface-2"
        >
          <span aria-hidden className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-ink text-[15px] font-semibold leading-none text-bg">
            s
          </span>
        </Link>
        <p className="truncate text-center text-[15px] font-semibold tracking-tight text-ink">{sectionOf(path)}</p>
        <div className="flex justify-end">{account}</div>
      </div>
    </header>
  );
}
