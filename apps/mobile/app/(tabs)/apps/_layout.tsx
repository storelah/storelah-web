import { Stack } from "expo-router";

import { BuildAppButton } from "@/features/apps/BuildAppButton";
import { HEADER_MATERIAL } from "@/features/shell/headers";
import { COLORS } from "@/ui/tokens";

export default function AppsLayout() {
  return (
    <Stack screenOptions={{ ...HEADER_MATERIAL, contentStyle: { backgroundColor: COLORS.bg } }}>
      <Stack.Screen
        name="index"
        options={{ title: "Apps", headerLargeTitleEnabled: true, headerRight: () => <BuildAppButton /> }}
      />
      {/* The app page names itself (title, palette button) once its bundle loads. */}
      <Stack.Screen name="[slug]" options={{ title: "", headerBackTitle: "Apps" }} />
    </Stack>
  );
}
