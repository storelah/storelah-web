"use client";

/**
 * The phone's navigation, at the bottom where the thumb is: Apps and Logs on the left, Build and Chats on the right,
 * and in the middle the record button, raised on a bump of the bar itself (like a tab bar with a centre action). The
 * button is not drawn here: it is the one CaptureDock the layout renders (DockHost), positioned over the bump, so it
 * keeps its hold-to-talk behaviour and its captures in flight. The account is the avatar in the phone header.
 *
 * Phones only; from sm up the sidebar carries the same items. Steps aside while a build chat is open on the home page,
 * whose prompt bar is pinned to the bottom then (BuildPrompt sets data-chatting on <body>; globals.css hides
 * [data-tabbar], the record button included).
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { BubbleChatIcon, DashboardSquare01Icon, Notification01Icon, SparklesIcon } from "@hugeicons/core-free-icons";
import { cx } from "@/components/ui";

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
      // The filter draws one outline and shadow around the bar and its bump together, so they read as one shape.
      className="fixed inset-x-0 bottom-0 z-30 sm:hidden"
      style={{ filter: "drop-shadow(0 -1px 0 var(--color-line)) drop-shadow(0 -8px 20px rgb(0 0 0 / 0.05))" }}
    >
      {/* The bump: a circle of the bar's own white, 76px across, centred 6px under the bar's top edge, where CaptureDock
          centres the 64px record button. It leaves a solid 6px white ring around the button, never a see-through gap. */}
      <span aria-hidden className="absolute left-1/2 top-[-32px] h-[76px] w-[76px] -translate-x-1/2 rounded-full bg-bg" />
      <div className="relative rounded-t-[var(--radius-xl)] bg-bg pb-[env(safe-area-inset-bottom)]">
        {/* Five columns: the middle one is left empty for the record button. */}
        <div className="mx-auto grid h-16 max-w-md grid-cols-[1fr_1fr_5rem_1fr_1fr] px-2 pt-1">
          <Tab href="/apps" label="Apps" icon={DashboardSquare01Icon} active={path.startsWith("/apps")} />
          <Tab href="/logs" label="Logs" icon={Notification01Icon} active={path.startsWith("/logs")} />
          <span aria-hidden />
          <Tab href="/" label="Build" icon={SparklesIcon} active={path === "/"} />
          <Tab href="/chats" label="Chats" icon={BubbleChatIcon} active={path.startsWith("/chats")} />
        </div>
      </div>
    </nav>
  );
}
