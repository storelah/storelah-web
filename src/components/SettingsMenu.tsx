"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { Logout01Icon, Settings01Icon, UserIcon } from "@hugeicons/core-free-icons";
import { cx } from "@/components/ui";
import { authClient } from "@/lib/auth-client";

const item = "flex w-full items-center gap-3 rounded-[var(--radius-md)] px-3 py-2.5 text-left text-sm text-ink-2 transition hover:bg-surface hover:text-ink";

/**
 * The account button in the header: opens a small menu with Profile and Log out.
 * Profile is offered only to admitted users, since that page needs access. Logs live in
 * the header itself (LogsDrawer).
 */
/** `tab`: drawn as the "You" item of the phone tab bar (MobileTabBar), with the menu opening upwards. */
export function SettingsMenu({ admitted, name, email, tab }: { admitted: boolean; name: string; email: string; tab?: boolean }) {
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
    ? [{ href: "/profile", label: "Profile", icon: UserIcon }]
    : [];

  return (
    <div ref={root} className={cx("relative", tab && "flex flex-1 justify-center")}>
      {tab ? (
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label="Account"
          onClick={() => setOpen((o) => !o)}
          className={cx("flex w-full flex-col items-center gap-1 py-2 text-[11px] font-medium outline-none transition", open ? "text-ink" : "text-ink-3")}
        >
          <span className={cx("flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold", open ? "bg-ink text-bg" : "bg-surface-2 text-ink-2")}>
            {(name.trim()[0] ?? "?").toUpperCase()}
          </span>
          You
        </button>
      ) : (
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
      )}
      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            initial={{ opacity: 0, y: tab ? 6 : -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: tab ? 6 : -6, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 420, damping: 30 }}
            className={cx(
              "absolute right-0 z-50 w-60 rounded-[var(--radius-lg)] border border-line bg-bg p-1.5",
              tab ? "bottom-full right-2 mb-3 origin-bottom-right shadow-[0_10px_30px_-12px_rgb(0_0_0_/_0.25)]" : "top-full mt-2 origin-top-right",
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
