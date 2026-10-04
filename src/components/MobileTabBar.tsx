"use client";

/**
 * The phone's navigation, at the bottom where the thumb is: Apps on the left, Logs on the right, and in the middle
 * a notch cut out of the bar's top edge where the record button sits, raised above the bar. The button is not drawn
 * here: it is the one CaptureDock the layout renders (DockHost), positioned to sit in this notch, so it keeps its
 * hold-to-talk behaviour and its captures in flight. Build is reached from the brand in the phone header, the account
 * from the avatar beside it.
 *
 * Phones only; from sm up the sidebar carries the same items. Steps aside while a build chat is open on the home page,
 * whose prompt bar is pinned to the bottom then (BuildPrompt sets data-chatting on <body>; globals.css hides
 * [data-tabbar], the record button included).
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { DashboardSquare01Icon, Notification01Icon } from "@hugeicons/core-free-icons";
import { cx } from "@/components/ui";

/**
 * The notch: a circle 40px across the bar's top edge, centred 6px below it, which leaves an even 8px ring around the
 * 64px button (CaptureDock places it to match). A mask, so the bar's own shadow follows the cut-out.
 */
const NOTCH = "radial-gradient(circle 40px at 50% 6px, transparent 39.5px, #000 40px)";

function Tab({ href, label, icon, active }: { href: string; label: string; icon: IconSvgElement; active: boolean }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cx(
        "flex flex-1 flex-col items-center justify-center gap-1 rounded-[var(--radius-md)] text-[11px] outline-none transition-colors focus-visible:bg-surface",
        active ? "font-semibold text-ink" : "font-medium text-ink-3 hover:text-ink-2",
      )}
    >
      <HugeiconsIcon icon={icon} size={22} strokeWidth={active ? 2 : 1.7} />
      {label}
    </Link>
  );
}

export function MobileTabBar() {
  const path = usePathname();
  return (
    <nav
      data-tabbar
      aria-label="Main"
      // Under the recording veil (z-40) and the record button (z-50), so recording blurs the bar like the rest of the page.
      className="fixed inset-x-0 bottom-0 z-30 sm:hidden"
      style={{ filter: "drop-shadow(0 -1px 0 var(--color-line)) drop-shadow(0 -8px 20px rgb(0 0 0 / 0.05))" }}
    >
      <div className="rounded-t-[var(--radius-xl)] bg-bg pb-[env(safe-area-inset-bottom)]" style={{ maskImage: NOTCH, WebkitMaskImage: NOTCH }}>
        {/* Three columns: the middle one is left empty for the record button. */}
        <div className="mx-auto grid h-16 max-w-md grid-cols-[1fr_6rem_1fr] px-3 pt-1">
          <Tab href="/apps" label="Apps" icon={DashboardSquare01Icon} active={path.startsWith("/apps")} />
          <span aria-hidden />
          <Tab href="/logs" label="Logs" icon={Notification01Icon} active={path.startsWith("/logs")} />
        </div>
      </div>
    </nav>
  );
}
