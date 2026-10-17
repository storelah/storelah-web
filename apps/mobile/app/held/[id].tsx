import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect } from "react";

import { claimHeldSheet } from "@/features/capture/held/auto-open";
import { HeldSheet } from "@/features/capture/held/HeldSheet";
import { SessionPending } from "@/features/shell/SessionPending";
import { useSession } from "@/lib/auth/session";

// The held capture sheet (formSheet, registered in features/shell/RootStack.tsx): storelah://held/<captureId>?key=<dock card>. The
// dock opens it by itself when a capture comes back needs_confirmation (useHeldAutoOpen). It sits outside (tabs), so
// it repeats the gate: only a signed-in, admitted, writable session settles an entry. Closing goes back; opened cold
// on a deep link there is nothing behind it, so it replaces itself with Notifications, where the entry
// waits.
export default function HeldScreen() {
  const router = useRouter();
  const { state } = useSession();
  const { id, key } = useLocalSearchParams<{ id: string; key?: string }>();
  const captureId = typeof id === "string" ? id : "";
  const close = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/notifications");
  }, [router]);

  // One held sheet at a time: the route holds the dock's slot for as long as it is up, whatever it shows (the sheet,
  // the wait for the session, the way back through the gate), so however it ends (closed, swiped away, redirected)
  // the slot is freed and the next held capture can open.
  useEffect(() => (captureId ? claimHeldSheet(captureId) : undefined), [captureId]);

  if (state === "loading") return <SessionPending />;
  if (state !== "ready" || captureId === "") return <Redirect href="/" />;
  return <HeldSheet captureId={captureId} cardKey={typeof key === "string" ? key : undefined} onClose={close} />;
}
