import { Redirect, useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useCallback } from "react";

import { SessionPending } from "@/features/shell/SessionPending";
import { IdentityEditor } from "@/features/structure/IdentityEditor";
import { useSession } from "@/lib/auth/session";

// The name and icon sheet (formSheet, registered in features/shell/RootStack.tsx) over an app's page:
// storelah://apps/<slug>/identity. It sits outside (tabs), so it repeats the gate: only a signed-in, admitted, writable
// session edits an app. Closing goes back; opened cold on a deep link there is nothing behind it, so it replaces itself
// with the app's page.
export default function IdentityScreen() {
  const router = useRouter();
  const { state } = useSession();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const appSlug = typeof slug === "string" ? slug : "";
  const close = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace(`/apps/${encodeURIComponent(appSlug)}` as Href);
  }, [router, appSlug]);

  if (state === "loading") return <SessionPending />;
  if (state !== "ready" || appSlug === "") return <Redirect href="/" />;
  return <IdentityEditor slug={appSlug} onClose={close} />;
}
