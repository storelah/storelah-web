import { Stack } from "expo-router";

import { AddButton } from "@/features/shell/headers";
import { COLORS } from "@/ui/tokens";

export default function AppsLayout() {
  return (
    <Stack screenOptions={{ contentStyle: { backgroundColor: COLORS.bg } }}>
      <Stack.Screen
        name="index"
        options={{ title: "Apps", headerLargeTitleEnabled: true, headerRight: () => <AddButton /> }}
      />
    </Stack>
  );
}
