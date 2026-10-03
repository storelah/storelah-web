"use client";

/**
 * The phone's navigation, at the bottom where the thumb is: Build, Apps, Logs (a drawer, not a page) and You (the
 * account menu, opening upwards). Phones only; from the sm breakpoint the header carries the same items.
 * Steps aside while a build chat is open on the home page, whose prompt bar is pinned to the bottom then
 * (BuildPrompt sets data-chatting on <body>; globals.css hides [data-tabbar]).
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { DashboardSquare01Icon, Note01Icon, SparklesIcon } from "@hugeicons/core-free-icons";
import { LogsDrawer } from "@/components/LogsDrawer";
import { SettingsMenu } from "@/components/SettingsMenu";
import { cx } from "@/components/ui";

const tab = (active: boolean) => cx("flex flex-1 flex-col items-center gap-1 py-2 text-[11px] font-medium outline-none transition", active ? "text-ink" : "text-ink-3");

function Glyph({ icon, active }: { icon: IconSvgElement; active?: boolean }) {
  return (
    <span className={cx("flex h-6 w-11 items-center justify-center rounded-full transition", active && "bg-surface-2")}>
      <HugeiconsIcon icon={icon} size={20} strokeWidth={active ? 2 : 1.7} />
    </span>
  );
}

export function MobileTabBar({ name, email }: { name: string; email: string }) {
  const path = usePathname();
  const build = path === "/";
  const apps = path.startsWith("/apps");
  return (
    <nav
      data-tabbar
      aria-label="Main"
      // Above the record dock (z-50), so the account menu opens over the record button; under drawers (z-60).
      className="fixed inset-x-0 bottom-0 z-[55] border-t border-line/70 bg-bg/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl sm:hidden"
    >
      <div className="mx-auto flex max-w-md items-stretch px-2">
        <Link href="/" className={tab(build)} aria-current={build ? "page" : undefined}>
          <Glyph icon={SparklesIcon} active={build} />
          Build
        </Link>
        <Link href="/apps" className={tab(apps)} aria-current={apps ? "page" : undefined}>
          <Glyph icon={DashboardSquare01Icon} active={apps} />
          Apps
        </Link>
        <LogsDrawer
          triggerClassName={tab(false)}
          trigger={
            <>
              <Glyph icon={Note01Icon} />
              Logs
            </>
          }
        />
        <SettingsMenu tab admitted name={name} email={email} />
      </div>
    </nav>
  );
}
