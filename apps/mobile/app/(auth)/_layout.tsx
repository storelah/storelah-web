import { Stack } from "expo-router";

import { useStackMotion } from "@/ui/motion";
import { COLORS } from "@/ui/tokens";

// Sign-in, invite code and consent: full screens without a header; app/index.tsx moves the user between them.
export default function AuthLayout() {
  const motion = useStackMotion();
  return <Stack screenOptions={{ ...motion, headerShown: false, contentStyle: { backgroundColor: COLORS.bg } }} />;
}
