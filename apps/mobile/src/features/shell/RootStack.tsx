// The app's root stack (app/_layout.tsx): the tabs, the stacks pushed over them (Build, Templates, Settings, ...) and the
// sheets over an app. Its own module so a routing test can mount the real stack without the fonts, splash and providers.
import { Stack } from "expo-router";

import { HEADER_MATERIAL } from "@/features/shell/headers";
import { useStackMotion } from "@/ui/motion";
import { sheet, sheetDetentHaptics } from "@/ui/sheet";
import { HOME } from "@/ui/tokens";

/** Every entry's sheet shares one id, so whichever entry is pushed, the open sheet is the one that shows it. */
const oneEntrySheet = () => "capture";
const oneRecordSheet = () => "record";

export function RootStack() {
  const motion = useStackMotion();
  return (
    // HEADER_MATERIAL for the screens that turn their header on here (Chats, Voice, not-found); no visible effect without one.
    <Stack screenOptions={{ ...HEADER_MATERIAL, ...motion, headerShown: false }} screenListeners={sheetDetentHaptics}>
      <Stack.Screen name="onboarding" options={{ presentation: "fullScreenModal" }} />
      {/* One Build at a time. Its pick (store/build-pick.ts) is app-wide and cleared when Build closes, so a second
          Build pushed over the first (Build > Browse All > a template > "Customise Template") would wipe the first's
          pick on closing. Pushing /build?template= while a Build is open brings that Build forward with the new
          pick instead. */}
      <Stack.Screen name="build" dangerouslySingular />
      {/* Full pages pushed as cards, also when they're pushed over a sheet (a row's drawer, a record): with no
          presentation, expo-router draws a screen pushed over a modal route as a sheet too. */}
      <Stack.Screen name="numbers" options={{ presentation: "card" }} />
      <Stack.Screen name="setup" options={{ presentation: "card" }} />
      <Stack.Screen name="apps/[slug]/design" options={sheet([0.6, 1])} />
      <Stack.Screen name="apps/[slug]/identity" options={sheet([0.6, 1])} />
      <Stack.Screen name="apps/[slug]/publish" options={sheet([1])} />
      <Stack.Screen name="held/[id]" options={sheet([0.6, 1])} />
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
