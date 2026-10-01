"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { segmented } from "@/components/ui";

const items = [
  { href: "/", label: "Build" },
  { href: "/apps", label: "Apps" },
];

export function Nav() {
  const path = usePathname();
  return (
    <nav className={segmented.track}>
      {items.map((it) => {
        const active = it.href === "/" ? path === "/" : path.startsWith(it.href);
        return (
          <Link key={it.href} href={it.href} className={segmented.item(active)}>
            {it.label}
          </Link>
        );
      })}
    </nav>
  );
}
