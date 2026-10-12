"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import { Sidebar } from "@/components/Sidebar";
import type { RecentLog } from "@/lib/apps";
import { SIDEBAR_COLLAPSED, SIDEBAR_COOKIE, SIDEBAR_WIDTH } from "@/lib/sidebar";

/**
 * The frame around every page, for members and visitors alike (a visitor sees the pages empty): the sidebar on the left from sm up, the page beside it. It owns the
 * collapsed state and publishes the sidebar's width as --sidebar-w, so the column beside it and the fixed record
 * button (which is not inside that column) both follow it. `collapsed` comes from the cookie, read by the layout.
 */
export function AppShell({
  collapsed: initial,
  user,
  logs,
  now,
  children,
}: {
  collapsed: boolean;
  user: { name: string; email: string; admin?: boolean; admitted: boolean } | null;
  logs: RecentLog[];
  /** The server's clock for this render, so the sidebar's "5 min ago" matches on hydration. */
  now: number;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(initial);

  function toggle() {
    const next = !collapsed;
    setCollapsed(next);
    // A year; the layout reads it on the next load. Not sensitive, so a plain readable cookie.
    document.cookie = `${SIDEBAR_COOKIE}=${next ? SIDEBAR_COLLAPSED : "open"}; path=/; max-age=31536000; samesite=lax`;
  }

  return (
    <div className="flex min-w-0 flex-1" style={{ "--sidebar-w": collapsed ? SIDEBAR_WIDTH.collapsed : SIDEBAR_WIDTH.open } as CSSProperties}>
      <Sidebar collapsed={collapsed} onToggle={toggle} user={user} logs={logs} now={now} />
      <div className="flex min-w-0 flex-1 flex-col">{children}</div>
    </div>
  );
}
