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
    <div className="flex items-center gap-2 sm:gap-3">
      {admitted && (
        <nav className={segmented.track}>
          {items.map((it) => {
            const active = it.href === "/" ? path === "/" : path.startsWith(it.href);
            return (
              // On a phone the logo already leads to Build, so its tab is left out and the bar is just Apps and Logs.
              <Link key={it.href} href={it.href} className={cx(segmented.item(active), it.href === "/" && "max-sm:hidden")}>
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
