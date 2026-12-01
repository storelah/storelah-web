import { Stack } from "expo-router";

import { useStackMotion } from "@/ui/motion";
import { useTheme } from "@/ui/tokens";

// Sign-in, invite code and consent: full screens without a header; app/index.tsx moves the user between them. Drawn on
// the page in the app's scheme (Settings › Appearance, or the phone's).
export default function AuthLayout() {
  const motion = useStackMotion();
  const theme = useTheme();
  return <Stack screenOptions={{ ...motion, headerShown: false, contentStyle: { backgroundColor: theme.ink.bg } }} />;
}
