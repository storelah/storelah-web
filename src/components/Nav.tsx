"use client";

import { HugeiconsIcon } from "@hugeicons/react";
import { Login01Icon } from "@hugeicons/core-free-icons";
import { cx } from "@/components/ui";
import { authClient } from "@/lib/auth-client";

const signIn = () => authClient.signIn.social({ provider: "google", callbackURL: "/apps" });

/**
 * Log in, for a visitor inside the app shell: a small pill in the phone header ("avatar", where a member's avatar
 * sits), or a row at the foot of the sidebar ("sidebar"; just the icon while it is collapsed).
 */
export function LogInButton({ variant, collapsed }: { variant: "avatar" | "sidebar"; collapsed?: boolean }) {
  if (variant === "avatar") {
    return (
      <button type="button" onClick={signIn} className="h-9 rounded-[var(--radius-pill)] bg-ink px-4 text-sm font-medium text-bg outline-none transition active:scale-95 focus-visible:ring-4 focus-visible:ring-surface-2">
        Log in
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={signIn}
      aria-label={collapsed ? "Log in" : undefined}
      title={collapsed ? "Log in" : undefined}
      className="flex h-10 w-full items-center gap-3 rounded-[var(--radius-md)] px-3.5 text-sm font-medium text-ink transition-colors outline-none hover:bg-surface-2/60 focus-visible:ring-2 focus-visible:ring-line-strong"
    >
      <HugeiconsIcon icon={Login01Icon} size={20} strokeWidth={1.8} className="shrink-0" />
      <span className={cx("whitespace-nowrap transition-opacity duration-200", collapsed && "opacity-0")}>Log in</span>
    </button>
  );
}
