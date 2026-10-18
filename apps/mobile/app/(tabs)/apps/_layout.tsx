import { Stack } from "expo-router";

import { BuildAppButton } from "@/features/apps/BuildAppButton";
import { HEADER_MATERIAL } from "@/features/shell/headers";
import { useStackMotion } from "@/ui/motion";
import { COLORS } from "@/ui/tokens";

export default function AppsLayout() {
  const motion = useStackMotion();
  return (
    <Stack screenOptions={{ ...HEADER_MATERIAL, ...motion, contentStyle: { backgroundColor: COLORS.bg } }}>
      <Stack.Screen
        name="index"
        options={{ title: "Apps", headerLargeTitleEnabled: true, headerRight: () => <BuildAppButton /> }}
      />
      {/* The app page names itself (title, palette button) once its bundle loads. */}
      <Stack.Screen name="[slug]" options={{ title: "", headerBackTitle: "Apps" }} />
    </Stack>
  );
}
