"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import SpecularButton from "@/components/reactbits/SpecularButton";
import { Button, segmented } from "@/components/ui";
import { authClient } from "@/lib/auth-client";

const items = [
  { href: "/", label: "Build" },
  { href: "/apps", label: "Apps" },
];

export function Nav({ signedIn, admitted }: { signedIn: boolean; admitted: boolean }) {
  const path = usePathname();
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  return (
    <div className="flex items-center gap-3">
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
        </nav>
      )}
      {signedIn ? (
        <Button
          variant="secondary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await authClient.signOut();
            router.push("/");
            router.refresh();
            setBusy(false);
          }}
        >
          Log out
        </Button>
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
