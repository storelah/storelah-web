import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback } from "react";

import { CaptureDetail } from "@/features/logs/Detail";
import { SessionPending } from "@/features/shell/SessionPending";
import { useSession } from "@/lib/auth/session";

// One Notifications entry (formSheet, registered in features/shell/RootStack.tsx): storelah://capture/<captureId>,
// opened from a Notifications row, an app's Recordings row, or storelah://notifications?entry=<id>. It sits outside
// (tabs), so it repeats the gate: any admitted session may look (a read-only one too; the sheet keeps it from filing).
// Closing goes back; opened cold on a deep link there is nothing behind it, so it replaces itself with Notifications.
export default function CaptureDetailScreen() {
  const router = useRouter();
  const { state } = useSession();
  const { id } = useLocalSearchParams<{ id: string }>();
  const captureId = typeof id === "string" ? id : "";
  const close = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/notifications");
  }, [router]);

  if (state === "loading") return <SessionPending />;
  if ((state !== "ready" && state !== "readOnly") || captureId === "") return <Redirect href="/" />;
  return <CaptureDetail key={captureId} captureId={captureId} onClose={close} />;
}
