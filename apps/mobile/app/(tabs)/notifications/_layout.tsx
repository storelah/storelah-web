import { Stack } from "expo-router";

import { HEADER_MATERIAL_DARK, SETTINGS_HEADER } from "@/features/shell/headers";
import { useStackMotion } from "@/ui/motion";
import { DarkInkProvider, HOME } from "@/ui/tokens";

// Notifications sits on Home's black (its lower half): the dark header material, and the dark inks for everything in
// it. The gear is the header's glass button (SETTINGS_HEADER).
export default function NotificationsLayout() {
  const motion = useStackMotion();
  return (
    <DarkInkProvider>
      <Stack screenOptions={{ ...HEADER_MATERIAL_DARK, ...motion, contentStyle: { backgroundColor: HOME.band } }}>
        <Stack.Screen
          name="index"
          options={{ ...SETTINGS_HEADER, title: "Notifications", headerLargeTitleEnabled: true }}
        />
      </Stack>
    </DarkInkProvider>
  );
}
