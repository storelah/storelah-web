"use client";

/**
 * The phone's navigation, as a floating pill like Instagram's: inset from the screen's edges and lifted clear of the
 * home indicator, fully rounded so it sits inside an iPhone's rounded screen corners instead of running square into
 * them. Icons only (each named for screen readers); the current one sits on a soft grey capsule. Apps and Logs on the
 * left, Templates and Chats on the right, and in the middle the record button. The button is not drawn here: it
 * is the one CaptureDock the layout renders (DockHost), positioned over the middle slot, so it keeps its hold-to-talk
 * behaviour and its captures in flight. Build is reached from the Apps page and the wordmark in the phone header.
 *
 * A signed-out visitor has no logs, chats or record button: the pill holds just Apps and Templates (Build stays on the
 * Apps page's button and the header's wordmark, as for members).
 *
 * Phones only; from sm up the sidebar carries the same items. Steps aside while a build chat is open on the home page,
 * whose prompt bar is pinned to the bottom then (BuildPrompt sets data-chatting on <body>; globals.css hides
 * [data-tabbar], the record button included).
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { BubbleChatIcon, DashboardSquare01Icon, Layers01Icon, Notification01Icon } from "@hugeicons/core-free-icons";
import { cx } from "@/components/ui";

function Tab({ href, label, icon, active }: { href: string; label: string; icon: IconSvgElement; active: boolean }) {
  return (
    <Link
      href={href}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      className="flex items-center justify-center outline-none"
    >
      <span
        className={cx(
          "flex h-12 w-full max-w-16 items-center justify-center rounded-full transition-colors duration-200",
          active ? "bg-surface-2 text-ink" : "text-ink-2 active:bg-surface",
        )}
      >
        <HugeiconsIcon icon={icon} size={24} strokeWidth={active ? 2 : 1.7} />
      </span>
    </Link>
  );
}

export function MobileTabBar({ signedIn }: { signedIn: boolean }) {
  const path = usePathname();
  const apps = <Tab href="/apps" label="Apps" icon={DashboardSquare01Icon} active={path.startsWith("/apps")} />;
  const templates = <Tab href="/templates" label="Templates" icon={Layers01Icon} active={path.startsWith("/templates") || path.startsWith("/docs")} />;
  return (
    <nav
      data-tabbar
      aria-label="Main"
      // Under the recording veil (z-40) and the record button (z-50), so recording blurs the bar like the rest of the page.
      // Lifted by the home-indicator inset (at least 12px where a phone has none); CaptureDock centres the record button
      // on the same line.
      className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30 sm:hidden"
    >
      <div
        className={cx(
          "mx-auto grid h-16 items-center rounded-full border border-line/80 bg-bg/85 px-2 shadow-[0_12px_32px_-12px_rgb(0_0_0/0.22)] backdrop-blur-xl",
          signedIn ? "max-w-md grid-cols-[1fr_1fr_4.5rem_1fr_1fr]" : "max-w-44 grid-cols-2",
        )}
      >
        {signedIn ? (
          <>
            {apps}
            <Tab href="/logs" label="Logs" icon={Notification01Icon} active={path.startsWith("/logs")} />
            {/* The middle slot, left empty for the record button. */}
            <span aria-hidden />
            {templates}
            <Tab href="/chats" label="Chats" icon={BubbleChatIcon} active={path.startsWith("/chats")} />
          </>
        ) : (
          <>
            {apps}
            {templates}
          </>
        )}
      </div>
    </nav>
  );
}
