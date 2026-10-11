"use client";

import { Analytics01Icon, ArrowLeft02Icon, Coins01Icon, UserGroupIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";

type Page = { href: string; label: string; icon: IconSvgElement; active: (path: string) => boolean };

/** The app's admin pages. Users is the dashboard (/admin) and owns /admin/users/:id; the others own their subpaths. */
const PAGES: Page[] = [
  { href: "/admin", label: "Users", icon: UserGroupIcon, active: (p) => p === "/admin" || p === "/admin/" || p.startsWith("/admin/users/") },
  { href: "/admin/usage", label: "Usage", icon: Analytics01Icon, active: (p) => p === "/admin/usage" || p.startsWith("/admin/usage/") },
  { href: "/admin/costs", label: "Costs", icon: Coins01Icon, active: (p) => p === "/admin/costs" || p.startsWith("/admin/costs/") },
];

/** The back button and the page buttons; the current page is marked with aria-current, which the styles key on. */
export function AdminNavLinks() {
  const pathname = usePathname() ?? "";
  return (
    <div className="admin-nav">
      <Link href="/build" className="admin-nav__back" prefetch={false}>
        <HugeiconsIcon icon={ArrowLeft02Icon} size={18} strokeWidth={1.8} aria-hidden />
        <span>Back to app</span>
      </Link>
      <ul className="admin-nav__list" aria-label="Admin pages">
        {PAGES.map((page) => {
          const current = page.active(pathname);
          return (
            <li key={page.href}>
              <Link href={page.href} className="admin-nav__item" aria-current={current ? "page" : undefined} prefetch={false}>
                <HugeiconsIcon icon={page.icon} size={18} strokeWidth={1.8} aria-hidden />
                <span>{page.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
