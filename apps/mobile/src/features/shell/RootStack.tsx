// The app's root stack (app/_layout.tsx): the tabs, the stacks pushed over them (Templates, Settings, ...) and the
// sheets over an app. Its own module so a routing test can mount the real stack without the fonts, splash and providers.
import { Stack } from "expo-router";

import { useNotificationsOnBand } from "@/features/logs/ground";
import { HEADER_MATERIAL } from "@/features/shell/headers";
import { useStackMotion } from "@/ui/motion";
import { sheet, sheetDetentHaptics } from "@/ui/sheet";
import { COLORS, HOME } from "@/ui/tokens";

/** Every entry's sheet shares one id, so whichever entry is pushed, the open sheet is the one that shows it. */
const oneEntrySheet = () => "capture";
const oneRecordSheet = () => "record";

export function RootStack() {
  const motion = useStackMotion();
  const band = useNotificationsOnBand();
  return (
    // HEADER_MATERIAL for the screens that turn their header on here (Voice, not-found); no visible effect without one.
    <Stack screenOptions={{ ...HEADER_MATERIAL, ...motion, headerShown: false }} screenListeners={sheetDetentHaptics}>
      {/* Full pages pushed as cards, also when they're pushed over a sheet (a row's drawer, a record): with no
          presentation, expo-router draws a screen pushed over a modal route as a sheet too. */}
      <Stack.Screen name="numbers" options={{ presentation: "card" }} />
      <Stack.Screen name="setup" options={{ presentation: "card" }} />
      <Stack.Screen name="apps/[slug]/identity" options={sheet([0.6, 1])} />
      {/* A hold that only asks one question opens low (`short`, heldHref), so no white is left under its buttons. */}
      <Stack.Screen
        name="held/[id]"
        options={({ route }) =>
          sheet((route.params as { short?: string } | undefined)?.short === "1" ? [0.4, 1] : [0.6, 1])
        }
      />
      {/* One entry sheet at a time: a row pushes this route per tap, so taps landing while one is opening or open
          (quick taps, the same row twice, another row) would each stack another sheet. Singular, a second push brings
          the open sheet forward on the new entry instead. It fits its contents, on the detail's dark ground. */}
      <Stack.Screen
        name="capture/[id]"
        dangerouslySingular={oneEntrySheet}
        options={{
          ...sheet([1]),
          sheetAllowedDetents: "fitToContents",
          contentStyle: { backgroundColor: HOME.card },
        }}
      />
      {/* Notifications' "Pick a day": its month fits its contents, on Notifications' ground (white, or the band's
          dark in dark mode). */}
      <Stack.Screen
        name="pick-day"
        options={{
          ...sheet([1]),
          sheetAllowedDetents: "fitToContents",
          contentStyle: { backgroundColor: band ? HOME.card : COLORS.bg },
        }}
      />
      {/* One entry of a table (the Data grid's row, Home's band row): about 85% tall over the dimmed page, on the
          page's white, or on the band's dark ground when opened from Home (`dark=1`). One at a time, as an entry's
          capture sheet is. */}
      <Stack.Screen
        name="record/[id]"
        dangerouslySingular={oneRecordSheet}
        options={({ route }) => ({
          ...sheet([0.85, 1]),
          ...((route.params as { dark?: string } | undefined)?.dark === "1"
            ? { contentStyle: { backgroundColor: HOME.card } }
            : null),
        })}
      />
    </Stack>
  );
}
