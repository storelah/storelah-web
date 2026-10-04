"use client";

import SpecularButton from "@/components/reactbits/SpecularButton";
import { SettingsMenu } from "@/components/SettingsMenu";
import { authClient } from "@/lib/auth-client";

/**
 * The right side of the top bar for visitors who are not admitted yet: Log in, or the account menu once signed in.
 * Admitted users navigate from the sidebar (computer) or the bottom tab bar (phone) instead (AppShell).
 */
export function Nav({ user }: { user: { name: string; email: string } | null }) {
  return user ? (
    <SettingsMenu admitted={false} name={user.name} email={user.email} />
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
  );
}
