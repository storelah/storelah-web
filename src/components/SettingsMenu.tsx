"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { BubbleChatIcon, Logout01Icon, Settings01Icon, Shield01Icon, UserIcon } from "@hugeicons/core-free-icons";
import { cx } from "@/components/ui";
import { authClient } from "@/lib/auth-client";

const item = "flex w-full items-center gap-3 rounded-[var(--radius-md)] px-3 py-2.5 text-left text-sm text-ink-2 transition hover:bg-surface hover:text-ink";

/**
 * The account menu: who is signed in, Profile and Chats (the conversations with the builder; only for admitted users,
 * since those pages need access) and Log out.
 * Drawn three ways, by where it sits:
 *  - "header": the Settings pill in the top bar, for visitors not yet admitted (menu drops down).
 *  - "avatar": the round initial at the right of the phone's slim header (menu drops down).
 *  - "sidebar": the row at the foot of the computer sidebar, name and email beside the initial, or the initial alone
 *    when the sidebar is collapsed (menu opens upwards).
 */
export function SettingsMenu({
  admitted,
  name,
  email,
  variant = "header",
  collapsed,
  admin,
}: {
  admitted: boolean;
  /** Adds the Admin link. Never set while simulating another account (the effective user is then not an admin). */
  admin?: boolean;
  name: string;
  email: string;
  variant?: "header" | "avatar" | "sidebar";
  collapsed?: boolean;
}) {
  const router = useRouter();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  async function logOut() {
    setLeaving(true);
    await authClient.signOut();
    setOpen(false);
    router.push("/");
    router.refresh();
    setLeaving(false);
  }

  const links: { href: string; label: string; icon: IconSvgElement }[] = admitted
    ? [{ href: "/profile", label: "Profile", icon: UserIcon }, { href: "/chats", label: "Chats", icon: BubbleChatIcon }, ...(admin ? [{ href: "/admin", label: "Admin", icon: Shield01Icon }] : [])]
    : [];
  const up = variant === "sidebar";
  const initial = <Initial name={name} active={open} />;

  return (
    <div ref={root} className="relative">
      {variant === "header" ? (
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label="Settings"
          onClick={() => setOpen((o) => !o)}
          className={cx(
            "flex h-11 items-center gap-2 rounded-[var(--radius-pill)] px-3.5 text-sm font-medium transition outline-none focus-visible:ring-4 focus-visible:ring-surface-2 sm:px-5",
            open ? "bg-surface-2 text-ink" : "bg-surface text-ink hover:bg-surface-2",
          )}
        >
          <HugeiconsIcon icon={Settings01Icon} size={18} strokeWidth={1.8} />
          <span className="max-sm:hidden">Settings</span>
        </button>
      ) : variant === "avatar" ? (
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label="Account"
          onClick={() => setOpen((o) => !o)}
          className="flex h-11 w-11 items-center justify-center rounded-full outline-none focus-visible:ring-4 focus-visible:ring-surface-2"
        >
          {initial}
        </button>
      ) : (
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={collapsed ? `Account: ${name}` : "Account"}
          title={collapsed ? name : undefined}
          onClick={() => setOpen((o) => !o)}
          className={cx(
            "flex h-12 w-full items-center gap-3 overflow-hidden rounded-[var(--radius-md)] px-2 text-left outline-none transition focus-visible:ring-2 focus-visible:ring-line-strong",
            open ? "bg-surface-2" : "hover:bg-surface-2/70",
          )}
        >
          {initial}
          <span className={cx("min-w-0 flex-1 transition-opacity duration-200", collapsed && "opacity-0")}>
            <span className="block truncate text-sm font-medium text-ink">{name}</span>
            <span className="block truncate text-xs text-ink-3">{email}</span>
          </span>
        </button>
      )}
      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            initial={{ opacity: 0, y: up ? 6 : -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: up ? 6 : -6, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 420, damping: 30 }}
            className={cx(
              "absolute z-50 w-60 rounded-[var(--radius-lg)] border border-line bg-bg p-1.5",
              up ? "bottom-full left-0 mb-2 origin-bottom-left shadow-[0_10px_30px_-12px_rgb(0_0_0_/_0.25)]" : "right-0 top-full mt-2 origin-top-right",
            )}
          >
            <div className="px-3 pb-2 pt-2.5">
              <p className="truncate text-sm font-medium text-ink">{name}</p>
              <p className="truncate text-xs text-ink-3">{email}</p>
            </div>
            {links.map((l) => (
              <Link key={l.href} href={l.href} role="menuitem" onClick={() => setOpen(false)} className={cx(item, path.startsWith(l.href) && "bg-surface text-ink")}>
                <HugeiconsIcon icon={l.icon} size={17} strokeWidth={1.8} />
                {l.label}
              </Link>
            ))}
            <div className="mx-3 my-1.5 border-t border-line" />
            <button type="button" role="menuitem" onClick={logOut} disabled={leaving} className={cx(item, "disabled:opacity-50")}>
              <HugeiconsIcon icon={Logout01Icon} size={17} strokeWidth={1.8} />
              {leaving ? "Logging out…" : "Log out"}
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** The person's initial in a small disc: dark while their menu is open. */
function Initial({ name, active }: { name: string; active: boolean }) {
  return (
    <span
      aria-hidden
      className={cx("flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold transition-colors", active ? "bg-ink text-bg" : "bg-surface-2 text-ink-2")}
    >
      {(name.trim()[0] ?? "?").toUpperCase()}
    </span>
  );
}
