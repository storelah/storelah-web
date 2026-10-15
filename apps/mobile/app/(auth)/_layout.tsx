import { Stack } from "expo-router";

import { COLORS } from "@/ui/tokens";

// Sign-in, invite code and consent: full screens without a header; app/index.tsx moves the user between them.
export default function AuthLayout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: COLORS.bg } }} />;
}
