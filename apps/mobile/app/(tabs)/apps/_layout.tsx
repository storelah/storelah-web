import { Stack } from "expo-router";

import { BuildAppButton } from "@/features/apps/BuildAppButton";
import { COLORS } from "@/ui/tokens";

export default function AppsLayout() {
  return (
    <Stack screenOptions={{ contentStyle: { backgroundColor: COLORS.bg } }}>
      <Stack.Screen
        name="index"
        options={{ title: "Apps", headerLargeTitleEnabled: true, headerRight: () => <BuildAppButton /> }}
      />
    </Stack>
  );
}
