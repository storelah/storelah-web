"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogsDrawer } from "@/components/LogsDrawer";
import SpecularButton from "@/components/reactbits/SpecularButton";
import { SettingsMenu } from "@/components/SettingsMenu";
import { cx, segmented } from "@/components/ui";
import { authClient } from "@/lib/auth-client";

const items = [
  { href: "/", label: "Build" },
  { href: "/apps", label: "Apps" },
];

export function Nav({ user, admitted }: { user: { name: string; email: string } | null; admitted: boolean }) {
  const path = usePathname();

  return (
    // Admitted users on a phone navigate from the bottom tab bar (MobileTabBar); the header keeps only the brand.
    <div className={cx("flex items-center gap-2 sm:gap-3", admitted && "max-sm:hidden")}>
      {admitted && (
        <nav className={segmented.track}>
          {items.map((it) => {
            const active = it.href === "/" ? path === "/" : path.startsWith(it.href);
            return (
              <Link key={it.href} href={it.href} className={segmented.item(active)}>
                {it.label}
              </Link>
            );
          })}
          {/* Not a page: opens a drawer with everything said so far, from wherever the user is. */}
          <LogsDrawer />
        </nav>
      )}
      {user ? (
        <SettingsMenu admitted={admitted} name={user.name} email={user.email} />
      ) : (
        <SpecularButton
          size="sm"
          radius={999}
          tint="#0a0a0a"
          tintOpacity={1}
          baseColor="#3f3f46"
          lineColor="#ffffff"
          textColor="#ffffff"
          onClick={() => authClient.signIn.social({ provider: "google", callbackURL: "/" })}
        >
          Log in
        </SpecularButton>
      )}
    </div>
  );
}
