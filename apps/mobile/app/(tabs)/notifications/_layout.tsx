import { Stack } from "expo-router";

import { useStackMotion } from "@/ui/motion";
import { useTheme } from "@/ui/tokens";

// Notifications is drawn on the page in the app's scheme (board v103 `.notif`; Settings › Appearance): the page's white
// in light, the board's dark page (#121214) in dark, with the root's inks (ThemeRoot). It draws its own title in the
// page, as an app page does (board v120 round 93 `.n-top`: 700 28/34, Pick a day beside it), so it has no native
// header: no large title collapsing to a centred one (features/notifications/Timeline.tsx).
export default function NotificationsLayout() {
  const motion = useStackMotion();
  const theme = useTheme();
  return (
    <Stack screenOptions={{ ...motion, headerShown: false, contentStyle: { backgroundColor: theme.ink.bg } }}>
      <Stack.Screen name="index" options={{ title: "Notifications" }} />
    </Stack>
  );
}
