import { Stack } from "expo-router";

import { HEADER_MATERIAL_DARK, SettingsButton } from "@/features/shell/headers";
import { useStackMotion } from "@/ui/motion";
import { DarkInkProvider, HOME } from "@/ui/tokens";

// Notifications sits on Home's black (its lower half): the dark header material, and the dark inks for everything in
// it, the header's gear included.
export default function NotificationsLayout() {
  const motion = useStackMotion();
  return (
    <DarkInkProvider>
      <Stack screenOptions={{ ...HEADER_MATERIAL_DARK, ...motion, contentStyle: { backgroundColor: HOME.band } }}>
        <Stack.Screen
          name="index"
          options={{ title: "Notifications", headerLargeTitleEnabled: true, headerRight: () => <SettingsButton /> }}
        />
      </Stack>
    </DarkInkProvider>
  );
}
