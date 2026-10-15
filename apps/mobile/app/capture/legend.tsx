import { useRouter } from "expo-router";
import { useCallback } from "react";

import { LogsLegend } from "@/features/logs/Legend";

// The key to the Logs icons (formSheet, registered in features/shell/RootStack.tsx), from the "i" in the Logs header. It shows no
// account data, so it needs no session gate. Opened cold, closing replaces it with Logs.
export default function LogsLegendScreen() {
  const router = useRouter();
  const close = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/logs");
  }, [router]);
  return <LogsLegend onClose={close} />;
}
