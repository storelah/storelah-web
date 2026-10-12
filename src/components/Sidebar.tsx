"use client";

/**
 * The computer's navigation (sm and up), down the left edge: the brand (back to Build), New app, Apps, Logs, Voice (the
 * live voice agent), Chats (the conversations with the builder), Templates (with the components docs under it), then
 * the person's recent logs (the last few things they said or typed, newest first, each opening its entry on the Logs
 * page) and their account at the foot. Collapsed it keeps a column of icons and drops the recent logs (Logs is one
 * icon above). A signed-out visitor gets New app, Apps and Templates only, no recent logs, and Log in at the foot.
 * Phones use MobileTabBar instead.
 *
 * The recent logs come from the layout; when the record button reports a capture accepted or finished
 * (`capture:changed`) the page's server data is reloaded so the newest one appears.
 *
 * Every row keeps its icon at the same x in both states and the labels only fade, so the width animates without
 * anything inside reflowing.
 */
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { BubbleChatIcon, DashboardSquare01Icon, Notification01Icon, Layers01Icon, PlusSignIcon, Shield01Icon, SidebarLeftIcon, VoiceIcon } from "@hugeicons/core-free-icons";
import { BrandMark, Wordmark } from "@/components/Brand";
import { STATUS } from "@/components/CaptureLog";
import { LogInButton } from "@/components/Nav";
import { SettingsMenu } from "@/components/SettingsMenu";
import { cx } from "@/components/ui";
import type { RecentLog } from "@/lib/apps";
import { CAPTURE_CHANGED } from "@/lib/audio/capture-queue";
import { ago } from "@/lib/format";

const focus = "outline-none focus-visible:ring-2 focus-visible:ring-line-strong";

/** A label that fades out when the sidebar collapses (it is clipped by the narrowing sidebar rather than reflowed). */
function Label({ children, hidden }: { children: React.ReactNode; hidden: boolean }) {
  return <span className={cx("min-w-0 truncate whitespace-nowrap transition-opacity duration-200", hidden && "opacity-0")}>{children}</span>;
}

function Item({ href, label, icon, active, collapsed }: { href: string; label: string; icon: IconSvgElement; active: boolean; collapsed: boolean }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      // Collapsed, the name is still announced (aria-label) and shown on hover (title).
      aria-label={collapsed ? label : undefined}
      title={collapsed ? label : undefined}
      className={cx(
        "flex h-10 items-center gap-3 rounded-[var(--radius-md)] px-3.5 text-sm transition-colors",
        focus,
        active ? "bg-surface-2 font-medium text-ink" : "text-ink-2 hover:bg-surface-2/60 hover:text-ink",
      )}
    >
      <HugeiconsIcon icon={icon} size={20} strokeWidth={active ? 2 : 1.7} className="shrink-0" />
      <Label hidden={collapsed}>{label}</Label>
    </Link>
  );
}

export function Sidebar({
  collapsed,
  onToggle,
  user,
  logs,
  now,
}: {
  collapsed: boolean;
  onToggle: () => void;
  /** null for a signed-out visitor (Log in at the foot); `admitted: false` for one still without the pre-release code. */
  user: { name: string; email: string; admin?: boolean; admitted: boolean } | null;
  logs: RecentLog[];
  /** The server's clock for the render the logs came with. */
  now: number;
}) {
  const path = usePathname();
  const router = useRouter();
  // A new capture: reload the layout's data so it shows here. The Logs page refreshes itself (useLiveCaptures).
  useEffect(() => {
    if (path.startsWith("/logs")) return;
    const refresh = () => router.refresh();
    window.addEventListener(CAPTURE_CHANGED, refresh);
    return () => window.removeEventListener(CAPTURE_CHANGED, refresh);
  }, [path, router]);

  return (
    <aside
      aria-label="Sidebar"
      className="sticky top-0 flex h-dvh shrink-0 flex-col overflow-hidden border-r border-line bg-surface transition-[width] duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)] max-sm:hidden"
      style={{ width: "var(--sidebar-w)" }}
    >
      <div className="flex h-18 shrink-0 items-center px-3">
        {/* Open: the wordmark. Collapsed: just its sphere, in the slot the item icons line up with. The two cross-fade. */}
        <Link href="/build" aria-label="storelah, build a new app" className={cx("relative flex h-11 items-center rounded-[var(--radius-md)] px-2.5", focus)}>
          <BrandMark size={28} className={cx("absolute left-2.5 transition-opacity duration-200", !collapsed && "opacity-0")} />
          <Wordmark height={22} priority className={cx("transition-opacity duration-200", collapsed && "opacity-0")} />
        </Link>
      </div>

      <nav aria-label="Main" className="shrink-0 space-y-0.5 px-3">
        <Suspense fallback={<Item href="/build" label="New app" icon={PlusSignIcon} active={false} collapsed={collapsed} />}>
          <NewAppItem collapsed={collapsed} />
        </Suspense>
        <Item href="/apps" label="Apps" icon={DashboardSquare01Icon} active={path.startsWith("/apps")} collapsed={collapsed} />
        {/* A visitor has no logs, voice sessions or chats: only what they can browse before signing in. */}
        {user && (
          <>
            <Item href="/logs" label="Logs" icon={Notification01Icon} active={path.startsWith("/logs")} collapsed={collapsed} />
            <Item href="/voice" label="Voice" icon={VoiceIcon} active={path.startsWith("/voice")} collapsed={collapsed} />
            <Item href="/chats" label="Chats" icon={BubbleChatIcon} active={path.startsWith("/chats")} collapsed={collapsed} />
          </>
        )}
        <Item href="/templates" label="Templates" icon={Layers01Icon} active={path.startsWith("/templates") || path.startsWith("/docs")} collapsed={collapsed} />
        {user?.admin && <Item href="/admin" label="Admin" icon={Shield01Icon} active={path.startsWith("/admin")} collapsed={collapsed} />}
      </nav>

      <div className="mt-6 flex min-h-0 flex-1 flex-col">
        {user && !collapsed && (
          <Suspense fallback={<RecentLogs logs={logs} now={now} active={null} />}>
            <ActiveRecentLogs logs={logs} now={now} />
          </Suspense>
        )}
      </div>

      <div className="shrink-0 space-y-1 border-t border-line px-3 py-3">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className={cx("flex h-10 w-full items-center gap-3 rounded-[var(--radius-md)] px-3.5 text-sm text-ink-3 transition-colors hover:bg-surface-2/60 hover:text-ink", focus)}
        >
          <HugeiconsIcon icon={SidebarLeftIcon} size={20} strokeWidth={1.7} className={cx("shrink-0 transition-transform duration-300", collapsed && "rotate-180")} />
          <Label hidden={collapsed}>Collapse</Label>
        </button>
        {user ? (
          <SettingsMenu variant="sidebar" collapsed={collapsed} admitted={user.admitted} admin={user.admin} name={user.name} email={user.email} />
        ) : (
          <LogInButton variant="sidebar" collapsed={collapsed} />
        )}
      </div>
    </aside>
  );
}

/** "New app" is lit on the Build page only while no saved conversation is open there (`?c=`). */
function NewAppItem({ collapsed }: { collapsed: boolean }) {
  const path = usePathname();
  const open = useSearchParams().get("c");
  return <Item href="/build" label="New app" icon={PlusSignIcon} active={path === "/build" && !open} collapsed={collapsed} />;
}

/** The entry open on the Logs page (`?entry=`), lit in the list. */
function ActiveRecentLogs({ logs, now }: { logs: RecentLog[]; now: number }) {
  const path = usePathname();
  const entry = useSearchParams().get("entry");
  return <RecentLogs logs={logs} now={now} active={path.startsWith("/logs") ? entry : null} />;
}

/** What a row says under the words: the app it went to, or how it ended when it went nowhere, and when. */
function metaOf(log: RecentLog, now: number) {
  const where = log.appName && (log.status === "saved" || log.status === "confirmed") ? log.appName : (STATUS[log.status] ?? STATUS.failed).text;
  return `${where} · ${ago(new Date(log.createdAt).toISOString(), now).toLowerCase()}`;
}

function RecentLogs({ logs, now, active }: { logs: RecentLog[]; now: number; active: string | null }) {
  return (
    <section aria-labelledby="sidebar-recent-logs" className="flex min-h-0 flex-1 flex-col">
      <h2 id="sidebar-recent-logs" className="shrink-0 px-6 pb-1.5 text-xs font-medium whitespace-nowrap text-ink-3">
        Recent logs
      </h2>
      {logs.length === 0 ? (
        <p className="px-6 py-2 text-xs leading-5 text-ink-3">Things you log will show here.</p>
      ) : (
        <ul className="scrollbar-none min-h-0 flex-1 space-y-0.5 overflow-y-auto px-3 pb-3">
          {logs.map((log) => {
            const current = log.id === active;
            const said = log.transcript.trim();
            return (
              <li key={log.id}>
                <Link
                  href={`/logs?entry=${log.id}`}
                  aria-current={current ? "page" : undefined}
                  title={said || undefined}
                  className={cx(
                    "block rounded-[var(--radius-md)] px-3.5 py-2 transition-colors",
                    focus,
                    current ? "bg-surface-2 text-ink" : "text-ink-2 hover:bg-surface-2/60 hover:text-ink",
                  )}
                >
                  <span className={cx("block truncate whitespace-nowrap text-sm", current && "font-medium", !said && "italic text-ink-3")}>
                    {said || (log.status === "processing" ? "Listening back…" : "Nothing heard")}
                  </span>
                  <span className="mt-0.5 block truncate whitespace-nowrap text-xs text-ink-3">{metaOf(log, now)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
