import { Stack } from "expo-router";

import { HEADER_MATERIAL, NOTIFICATIONS_HEADER } from "@/features/shell/headers";
import { useStackMotion } from "@/ui/motion";
import { useTheme } from "@/ui/tokens";

// Notifications is drawn on the page in the app's scheme (board v103 `.notif`; Settings › Appearance): the page's white
// in light, the board's dark page (#121214) in dark, with the header material (the system's chrome material follows the
// scheme on its own) and the root's inks (ThemeRoot). Its one header button is "Pick a day" (NOTIFICATIONS_HEADER).
export default function NotificationsLayout() {
  const motion = useStackMotion();
  const theme = useTheme();
  return (
    <Stack screenOptions={{ ...HEADER_MATERIAL, ...motion, contentStyle: { backgroundColor: theme.ink.bg } }}>
      <Stack.Screen
        name="index"
        options={{ ...NOTIFICATIONS_HEADER, title: "Notifications", headerLargeTitleEnabled: true }}
      />
    </Stack>
  );
}
