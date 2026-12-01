import { Redirect, Stack } from "expo-router";

import { SessionPending } from "@/features/shell/SessionPending";
import { useSession } from "@/lib/auth/session";
import { useTheme } from "@/ui/tokens";

// "Change your numbers", over the app's page. Outside (tabs), so it repeats the gate: only a writable session changes them.
export default function NumbersLayout() {
  const { state } = useSession();
  // The page in the app's scheme behind every screen (Settings › Appearance).
  const theme = useTheme();
  if (state === "loading") return <SessionPending />;
  if (state !== "ready") return <Redirect href="/" />;
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.ink.bg } }} />;
}
