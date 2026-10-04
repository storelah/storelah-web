"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx, segmented } from "@/components/ui";

const TABS = [
  { href: "/admin", label: "Users" },
  { href: "/admin/usage", label: "Usage" },
  { href: "/admin/models", label: "Models" },
];

export function AdminTabs() {
  const path = usePathname();
  return (
    <nav className={segmented.track} aria-label="Admin">
      {TABS.map((t) => {
        const active = t.href === "/admin" ? path === "/admin" : path.startsWith(t.href);
        return (
          <Link key={t.href} href={t.href} className={cx(segmented.item(active))} aria-current={active ? "page" : undefined}>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
