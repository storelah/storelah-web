import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback } from "react";

import { RecordSheet, RecordSheetPlaceholder } from "@/features/record/RecordSheet";
import { SessionPending } from "@/features/shell/SessionPending";
import { useAppBundle } from "@/lib/api/queries/apps";
import { useSession } from "@/lib/auth/session";
import { DarkSheetInkProvider } from "@/ui/tokens";

// One entry of a table (formSheet, registered in features/shell/RootStack.tsx): storelah://record/<id>?app=&table=,
// opened from a row of the Data grid or of Home's band (`dark=1`: a dark sheet in both schemes, DARK_SHEET). It sits outside (tabs), so
// it repeats the gate: any admitted session may look; only a writable one edits and deletes. The app's bundle is
// usually cached by the page it was opened from; opened cold (a link), the sheet waits quietly while it loads.
export default function RecordScreen() {
  const router = useRouter();
  const { state } = useSession();
  const { id, app, table, dark } = useLocalSearchParams<{ id: string; app: string; table: string; dark?: string }>();
  const bundle = useAppBundle(typeof app === "string" ? app : "");
  const close = useCallback(() => {
    if (router.canGoBack()) router.back();
  }, [router]);

  if (state === "loading") return <SessionPending />;
  if ((state !== "ready" && state !== "readOnly") || typeof id !== "string" || id === "") return <Redirect href="/" />;
  const col = bundle.data?.collections.find((c) => c.key === table);
  const sheet = col ? (
    <RecordSheet key={id} col={col} id={id} canEdit={state === "ready"} onClose={close} />
  ) : (
    <RecordSheetPlaceholder missing={!bundle.isPending} />
  );
  return dark === "1" ? <DarkSheetInkProvider>{sheet}</DarkSheetInkProvider> : sheet;
}
