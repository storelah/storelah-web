import { Redirect, Stack } from "expo-router";

import { SessionPending } from "@/features/shell/SessionPending";
import { useSession } from "@/lib/auth/session";
import { COLORS } from "@/ui/tokens";

// Setup's screens, pushed over the template page. Outside (tabs), so it repeats the gate: only a writable session makes an app.
export default function SetupLayout() {
  const { state } = useSession();
  if (state === "loading") return <SessionPending />;
  if (state !== "ready") return <Redirect href="/" />;
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: COLORS.bg } }} />;
}
