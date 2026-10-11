"use client";

/**
 * The computer's navigation (sm and up), down the left edge: the brand (back to Build), New app, Apps, Logs, Voice (the live voice agent), Templates (with
 * the components docs under it), then the
 * person's conversations with the builder, newest first, and their account at the foot. Collapsed it keeps a column
 * of icons; the conversations fold into one icon that opens them on the Logs page. Phones use MobileTabBar instead.
 *
 * Every row keeps its icon at the same x in both states and the labels only fade, so the width animates without
 * anything inside reflowing.
 */
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { BubbleChatIcon, DashboardSquare01Icon, Notification01Icon, Layers01Icon, PlusSignIcon, Shield01Icon, SidebarLeftIcon, VoiceIcon } from "@hugeicons/core-free-icons";
import { BrandMark, Wordmark } from "@/components/Brand";
import type { RecentConversation } from "@/components/BuildPrompt";
import { LogInButton } from "@/components/Nav";
import { SettingsMenu } from "@/components/SettingsMenu";
import { cx } from "@/components/ui";
import { onConversation, type ConversationTouch } from "@/lib/conversation-events";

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
  conversations,
}: {
  collapsed: boolean;
  onToggle: () => void;
  /** null for a signed-out visitor (Log in at the foot); `admitted: false` for one still without the pre-release code. */
  user: { name: string; email: string; admin?: boolean; admitted: boolean } | null;
  conversations: RecentConversation[];
}) {
  const path = usePathname();
  // Conversations the chat on this page has started or continued since the layout loaded the list (announced by
  // BuildPrompt; see conversation-events.ts). Kept here so collapsing the sidebar does not forget them.
  const [touches, setTouches] = useState<ConversationTouch[]>([]);
  useEffect(() => onConversation((t) => setTouches((all) => [t, ...all.filter((x) => x.id !== t.id)])), []);
  const list = withTouches(conversations, touches);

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
        <Item href="/logs" label="Logs" icon={Notification01Icon} active={path.startsWith("/logs")} collapsed={collapsed} />
        <Item href="/voice" label="Voice" icon={VoiceIcon} active={path.startsWith("/voice")} collapsed={collapsed} />
        <Item href="/templates" label="Templates" icon={Layers01Icon} active={path.startsWith("/templates") || path.startsWith("/docs")} collapsed={collapsed} />
        {user?.admin && <Item href="/admin" label="Admin" icon={Shield01Icon} active={path.startsWith("/admin")} collapsed={collapsed} />}
      </nav>

      <div className="mt-6 flex min-h-0 flex-1 flex-col">
        {collapsed ? (
          // Collapsed: one icon in place of the list, opening the conversations on the Logs page.
          <div className="px-3">
            <Item href="/chats" label="Chats" icon={BubbleChatIcon} active={path.startsWith("/chats")} collapsed />
          </div>
        ) : (
          <Suspense fallback={<Conversations list={list} active={null} />}>
            <ActiveConversations list={list} />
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

/**
 * The list loaded by the layout with the touched conversations moved (or added) to the top, newest first. A touch
 * without a title (an existing chat continued) only moves a conversation already in the list.
 */
function withTouches(conversations: RecentConversation[], touches: ConversationTouch[]): { id: string; title: string }[] {
  const titles = new Map(conversations.map((c) => [c.id, c.title]));
  for (const t of touches) if (t.title != null && !titles.has(t.id)) titles.set(t.id, t.title);
  const fresh = touches.filter((t) => titles.has(t.id)).map((t) => ({ id: t.id, title: titles.get(t.id) ?? "" }));
  return [...fresh, ...conversations.filter((c) => !fresh.some((f) => f.id === c.id))];
}

function ActiveConversations({ list }: { list: { id: string; title: string }[] }) {
  const path = usePathname();
  const open = useSearchParams().get("c");
  return <Conversations list={list} active={path === "/build" ? open : null} />;
}

function Conversations({ list, active }: { list: { id: string; title: string }[]; active: string | null }) {
  return (
    <section aria-labelledby="sidebar-conversations" className="flex min-h-0 flex-1 flex-col">
      <h2 id="sidebar-conversations" className="shrink-0 px-6 pb-1.5 text-xs font-medium whitespace-nowrap text-ink-3">
        Conversations
      </h2>
      {list.length === 0 ? (
        <p className="px-6 py-2 text-xs leading-5 text-ink-3">Your chats with the builder will be listed here.</p>
      ) : (
        <ul className="scrollbar-none min-h-0 flex-1 space-y-0.5 overflow-y-auto px-3 pb-3">
          {list.map((c) => {
            const current = c.id === active;
            return (
              <li key={c.id}>
                <Link
                  href={`/build?c=${c.id}`}
                  aria-current={current ? "page" : undefined}
                  title={c.title || "Untitled"}
                  className={cx(
                    "block truncate whitespace-nowrap rounded-[var(--radius-md)] px-3.5 py-2 text-sm transition-colors",
                    focus,
                    current ? "bg-surface-2 font-medium text-ink" : "text-ink-2 hover:bg-surface-2/60 hover:text-ink",
                  )}
                >
                  {c.title || "Untitled"}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
