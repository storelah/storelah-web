import { Redirect, useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useCallback } from "react";

import { SessionPending } from "@/features/shell/SessionPending";
import { PublishSheet } from "@/features/structure/PublishTemplate";
import { useSession } from "@/lib/auth/session";

// The publish sheet (formSheet, registered in features/shell/RootStack.tsx) over an app's Settings:
// storelah://apps/<slug>/publish. It sits outside (tabs), so it repeats the gate: only a signed-in, admitted, writable
// session publishes. Closing goes back to the Settings view; opened cold on a deep link there is nothing behind it, so
// it replaces itself with it.
export default function PublishScreen() {
  const router = useRouter();
  const { state } = useSession();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const appSlug = typeof slug === "string" ? slug : "";
  const close = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace(`/apps/${encodeURIComponent(appSlug)}?view=structure` as Href);
  }, [router, appSlug]);

  if (state === "loading") return <SessionPending />;
  if (state !== "ready" || appSlug === "") return <Redirect href="/" />;
  return <PublishSheet slug={appSlug} onClose={close} />;
}
