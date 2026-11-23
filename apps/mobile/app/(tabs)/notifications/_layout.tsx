import { Stack } from "expo-router";
import type { ReactNode } from "react";

import { useNotificationsOnBand } from "@/features/logs/ground";
import { HEADER_MATERIAL, HEADER_MATERIAL_DARK, NOTIFICATIONS_HEADER } from "@/features/shell/headers";
import { useStackMotion } from "@/ui/motion";
import { COLORS, DarkInkProvider, HOME } from "@/ui/tokens";

// Notifications is a light page in light mode (the founder's of 17 Nov): the page's white, the light header material
// and the default inks. In dark mode it sits on Home's black: the dark header material, and the dark inks for
// everything in it (useNotificationsOnBand). "Pick a day" and the gear are the header's glass buttons
// (NOTIFICATIONS_HEADER).
export default function NotificationsLayout() {
  const motion = useStackMotion();
  // A light page in light mode (`board-v59` .notif: the page's white, the light header material, the default inks);
  // in dark mode on the band's black, as before.
  const band = useNotificationsOnBand();
  const Ink = band ? DarkInkProvider : PageInk;
  return (
    <Ink>
      <Stack
        screenOptions={{
          ...(band ? HEADER_MATERIAL_DARK : HEADER_MATERIAL),
          ...motion,
          contentStyle: { backgroundColor: band ? HOME.band : COLORS.bg },
        }}
      >
        <Stack.Screen
          name="index"
          options={{ ...NOTIFICATIONS_HEADER, title: "Notifications", headerLargeTitleEnabled: true }}
        />
      </Stack>
    </Ink>
  );
}

/** The default inks (the page's): nothing to re-declare. */
function PageInk({ children }: { children: ReactNode }) {
  return children;
}
