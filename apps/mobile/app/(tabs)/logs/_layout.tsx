import { Stack } from "expo-router";

import { SettingsButton } from "@/features/shell/headers";
import { COLORS } from "@/ui/tokens";

export default function LogsLayout() {
  return (
    <Stack screenOptions={{ contentStyle: { backgroundColor: COLORS.bg } }}>
      <Stack.Screen
        name="index"
        options={{ title: "Logs", headerLargeTitleEnabled: true, headerRight: () => <SettingsButton /> }}
      />
    </Stack>
  );
}
