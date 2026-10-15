import { Redirect, useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useCallback } from "react";

import { DesignViewBox } from "@/features/design/DesignViewBox";
import { SessionPending } from "@/features/shell/SessionPending";
import { useSession } from "@/lib/auth/session";

// The design sheet (formSheet, registered in features/shell/RootStack.tsx) over an app's page:
// storelah://apps/<slug>/design. It sits outside (tabs), so it repeats the gate: only a signed-in, admitted, writable
// session designs views. Closing goes back to the app's page; opened cold on a deep link there is nothing behind it, so
// it replaces itself with it.
export default function DesignScreen() {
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
  return <DesignViewBox slug={appSlug} onClose={close} />;
}
