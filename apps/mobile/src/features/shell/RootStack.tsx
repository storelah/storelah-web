// The app's root stack (app/_layout.tsx): the tabs, the stacks pushed over them (Templates, Settings, ...) and the
// sheets over an app. Its own module so a routing test can mount the real stack without the fonts, splash and providers.
import { Stack } from "expo-router";

import { HEADER_MATERIAL } from "@/features/shell/headers";
import { useStackMotion } from "@/ui/motion";
import { sheet, sheetDetentHaptics } from "@/ui/sheet";
import { DARK_SHEET, useSchemed, useTheme } from "@/ui/tokens";

/** Every entry's sheet shares one id, so whichever entry is pushed, the open sheet is the one that shows it. */
const oneEntrySheet = () => "capture";
const oneRecordSheet = () => "record";

export function RootStack() {
  const motion = useStackMotion();
  // Every sheet is drawn on the page in the app's scheme (ui/sheet.ts); the dark sheets on DARK_SHEET's ground.
  const theme = useTheme();
  const darkSheet = useSchemed(DARK_SHEET);
  return (
    // HEADER_MATERIAL for the screens that turn their header on here (not-found); no visible effect without one. The
    // page in the app's scheme behind every screen and transition.
    <Stack
      screenOptions={{
        ...HEADER_MATERIAL,
        ...motion,
        headerShown: false,
        contentStyle: { backgroundColor: theme.ink.bg },
      }}
      screenListeners={sheetDetentHaptics}
    >
      {/* Full pages pushed as cards, also when they're pushed over a sheet (a row's drawer, a record): with no
          presentation, expo-router draws a screen pushed over a modal route as a sheet too. */}
      <Stack.Screen name="numbers" options={{ presentation: "card" }} />
      <Stack.Screen name="setup" options={{ presentation: "card" }} />
      <Stack.Screen name="apps/[slug]/identity" options={sheet([0.6, 1], theme)} />
      {/* A hold that only asks one question opens low (`short`, heldHref), so no white is left under its buttons. */}
      <Stack.Screen
        name="held/[id]"
        options={({ route }) =>
          sheet((route.params as { short?: string } | undefined)?.short === "1" ? [0.4, 1] : [0.6, 1], theme)
        }
      />
      {/* One entry sheet at a time: a row pushes this route per tap, so taps landing while one is opening or open
          (quick taps, the same row twice, another row) would each stack another sheet. Singular, a second push brings
          the open sheet forward on the new entry instead. It fits its contents, on the detail's dark ground
          (DARK_SHEET). */}
      <Stack.Screen
        name="capture/[id]"
        dangerouslySingular={oneEntrySheet}
        options={{
          ...sheet([1], theme),
          sheetAllowedDetents: "fitToContents",
          contentStyle: { backgroundColor: darkSheet.ground },
        }}
      />
      {/* Notifications' "Pick a day": its month fits its contents, on the page as Notifications is. */}
      <Stack.Screen name="pick-day" options={{ ...sheet([1], theme), sheetAllowedDetents: "fitToContents" }} />
      {/* One entry of a table (the Data grid's row, Home's band row): about 85% tall over the dimmed page, on the
          page, or on the dark sheet's ground (DARK_SHEET) with `dark=1`. One at a time, as an entry's capture sheet
          is. */}
      <Stack.Screen
        name="record/[id]"
        dangerouslySingular={oneRecordSheet}
        options={({ route }) => ({
          ...sheet([0.85, 1], theme),
          ...((route.params as { dark?: string } | undefined)?.dark === "1"
            ? { contentStyle: { backgroundColor: darkSheet.ground } }
            : null),
        })}
      />
    </Stack>
  );
}
