// The app's root stack (app/_layout.tsx): the tabs, the stacks pushed over them (Build, Templates, Settings, ...) and the
// sheets over an app. Its own module so a routing test can mount the real stack without the fonts, splash and providers.
import { Stack } from "expo-router";

import { HEADER_MATERIAL } from "@/features/shell/headers";
import { useStackMotion } from "@/ui/motion";
import { sheet, sheetDetentHaptics } from "@/ui/sheet";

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
      <Stack.Screen name="apps/[slug]/design" options={sheet([0.6, 1])} />
      <Stack.Screen name="apps/[slug]/identity" options={sheet([0.75, 1])} />
      <Stack.Screen name="apps/[slug]/publish" options={sheet([1])} />
      <Stack.Screen name="held/[id]" options={sheet([0.6, 1])} />
      <Stack.Screen name="capture/[id]" options={sheet([0.5, 1])} />
      <Stack.Screen name="capture/legend" options={sheet([0.6, 1])} />
    </Stack>
  );
}
