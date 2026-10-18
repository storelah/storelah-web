import { Stack } from "expo-router";

import { BuildAppButton } from "@/features/apps/BuildAppButton";
import { HEADER_MATERIAL } from "@/features/shell/headers";
import { useStackMotion } from "@/ui/motion";
import { COLORS } from "@/ui/tokens";

// Home is the stack's first screen: a cold deep link to an app (storelah://apps/<slug>) still has Home under it to go
// back to.
export const unstable_settings = { anchor: "index" };

export default function AppsLayout() {
  const motion = useStackMotion();
  return (
    <Stack screenOptions={{ ...HEADER_MATERIAL, ...motion, contentStyle: { backgroundColor: COLORS.bg } }}>
      {/* Home draws its own top (the sheet): no header, and its back title names it on the screens pushed over it. */}
      <Stack.Screen name="index" options={{ title: "Home", headerShown: false }} />
      {/* The apps grid, pushed over Home from the grid icon. Its own name, not a slug: slugs never hold "_". */}
      <Stack.Screen
        name="all_apps"
        options={{ title: "Apps", headerLargeTitleEnabled: true, headerRight: () => <BuildAppButton /> }}
      />
      {/* The app page names itself (title, palette button) once its bundle loads. */}
      <Stack.Screen name="[slug]" options={{ title: "" }} />
    </Stack>
  );
}
