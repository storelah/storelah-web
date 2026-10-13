"use client";

/**
 * The app's navigation on every screen size, as one floating pill like Instagram's: inset from the screen's edges and
 * lifted clear of the home indicator, fully rounded so it sits inside a phone's rounded screen corners. Icons only
 * (each named for screen readers and with a tooltip); the current one sits on a soft grey capsule.
 *
 *   Phone:         Apps · [record button] · Logs
 *   sm and up:     Apps · Build · [record button] · Logs · Profile   (+ a round Admin button for an admin)
 *
 * A phone's bar holds three places and nothing more: Build is the Apps page's "+" button there, and Settings (the
 * account, Chats, templates, Admin, Log out) is the gear at the top right of Logs, which shows for anyone signed in
 * (also before the pre-release code); from sm up Settings is the Profile tab. The record button is not drawn here: it
 * is the one CaptureDock the layout renders (DockHost), positioned over the middle slot, so it keeps its tap-to-talk
 * behaviour and its captures in flight. An admin also gets a separate round Admin button beside the bar. A signed-out
 * visitor has no logs, profile or record button: the pill holds Apps, Build and Log in.
 *
 * Steps aside while a build chat is open, whose prompt bar is pinned to the bottom then (BuildPrompt sets
 * data-chatting on <body>; globals.css hides [data-tabbar], the record button included).
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { DashboardSquare01Icon, Login01Icon, Notification01Icon, PlusSignIcon, Shield01Icon, UserIcon } from "@hugeicons/core-free-icons";
import { authClient, currentPage } from "@/lib/auth-client";
import { cx } from "@/components/ui";

const pill = (active: boolean) =>
  cx(
    "flex h-12 w-full max-w-16 items-center justify-center rounded-full transition-colors duration-200",
    active ? "bg-surface-2 text-ink" : "text-ink-2 hover:bg-surface active:bg-surface",
  );

function Tab({ href, label, icon, active, className }: { href: string; label: string; icon: IconSvgElement; active: boolean; className?: string }) {
  return (
    <Link href={href} aria-label={label} title={label} aria-current={active ? "page" : undefined} className={cx("flex items-center justify-center outline-none", className)}>
      <span className={pill(active)}>
        <HugeiconsIcon icon={icon} size={24} strokeWidth={active ? 2 : 1.7} />
      </span>
    </Link>
  );
}

export function TabBar({ signedIn, admin }: { signedIn: boolean; admin: boolean }) {
  const path = usePathname();
  const apps = <Tab href="/apps" label="Apps" icon={DashboardSquare01Icon} active={path.startsWith("/apps")} />;
  const build = (className?: string) => <Tab href="/build" label="Build" icon={PlusSignIcon} active={path === "/build"} className={className} />;
  return (
    <>
      <nav
        data-tabbar
        aria-label="Main"
        // Under the recording veil (z-40) and the record button (z-50), so recording blurs the bar like the rest of the
        // page. Lifted by the home-indicator inset (at least 12px where a device has none); CaptureDock centres the
        // record button on the same line.
        className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30"
      >
        <div
          className={cx(
            "mx-auto grid h-16 items-center rounded-full border border-line/80 bg-bg/85 px-2 shadow-[0_12px_32px_-12px_rgb(0_0_0/0.22)] backdrop-blur-xl",
            // On a phone Build and Profile are hidden, so the three that are left spread over three equal columns of a
            // wide pill rather than bunching in the middle.
            signedIn ? "max-w-sm grid-cols-3 px-4 sm:max-w-md sm:grid-cols-[1fr_1fr_4.5rem_1fr_1fr] sm:px-2" : "max-w-60 grid-cols-3",
          )}
        >
          {signedIn ? (
            <>
              {apps}
              {build("max-sm:hidden")}
              {/* The middle slot, left empty for the record button. */}
              <span aria-hidden />
              <Tab href="/logs" label="Logs" icon={Notification01Icon} active={path.startsWith("/logs")} />
              <Tab href="/profile" label="Profile" icon={UserIcon} active={path.startsWith("/profile") || path.startsWith("/chats")} className="max-sm:hidden" />
            </>
          ) : (
            <>
              {apps}
              {build()}
              <button
                type="button"
                aria-label="Log in"
                title="Log in"
                onClick={() => void authClient.signIn.social({ provider: "google", callbackURL: currentPage() })}
                className="flex items-center justify-center outline-none"
              >
                <span className={pill(false)}>
                  <HugeiconsIcon icon={Login01Icon} size={24} strokeWidth={1.7} />
                </span>
              </button>
            </>
          )}
        </div>
      </nav>
      {/* Admin, apart from the bar: a round button beside it from sm up. A phone reaches Admin from Settings. */}
      {signedIn && admin && (
        <Link
          data-tabbar
          href="/admin"
          aria-label="Admin"
          title="Admin"
          aria-current={path.startsWith("/admin") ? "page" : undefined}
          className={cx(
            "fixed z-30 flex h-12 w-12 items-center justify-center rounded-full border border-line/80 bg-bg/85 shadow-[0_12px_32px_-12px_rgb(0_0_0/0.22)] backdrop-blur-xl outline-none transition-colors focus-visible:ring-4 focus-visible:ring-surface-2 max-sm:hidden",
            "left-[calc(50%+14rem+0.75rem)] bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+0.5rem)]",
            path.startsWith("/admin") ? "text-ink" : "text-ink-2 hover:text-ink",
          )}
        >
          <HugeiconsIcon icon={Shield01Icon} size={22} strokeWidth={1.8} />
        </Link>
      )}
    </>
  );
}
