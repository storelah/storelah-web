import { Stack } from "expo-router";
import { ReanimatedScreenProvider } from "react-native-screens/reanimated";

import { BuildAppButton } from "@/features/apps/BuildAppButton";
import { HEADER_MATERIAL } from "@/features/shell/headers";
import { OPENED_FROM_SHEET } from "@/lib/links";
import { SHEET_FADE_MS, useStackMotion } from "@/ui/motion";
import { COLORS } from "@/ui/tokens";

// Home is the stack's first screen: a cold deep link to an app (storelah://apps/<slug>) still has Home under it to go
// back to.
export const unstable_settings = { anchor: "index" };

/** An app page opened from Home's sheet grows out of it: the page fades in over the sheet instead of sliding. */
const FROM_SHEET = { animation: "fade", animationDuration: SHEET_FADE_MS } as const;

export default function AppsLayout() {
  const motion = useStackMotion();
  return (
    // The screens report their transition's progress on the UI thread (HomeScreen hands Home's to the tab bar).
    <ReanimatedScreenProvider>
      <Stack screenOptions={{ ...HEADER_MATERIAL, ...motion, contentStyle: { backgroundColor: COLORS.bg } }}>
        {/* Home draws its own top (the sheet): no header, and its back title names it on the screens pushed over it. */}
        <Stack.Screen name="index" options={{ title: "Home", headerShown: false }} />
        {/* The apps grid, pushed over Home from the grid icon. Its own name, not a slug: slugs never hold "_". */}
        <Stack.Screen
          name="all_apps"
          options={{ title: "Apps", headerLargeTitleEnabled: true, headerRight: () => <BuildAppButton /> }}
        />
        {/* The app page names itself (title, palette button) once its bundle loads. */}
        <Stack.Screen
          name="[slug]"
          options={({ route }) => ({
            title: "",
            ...((route.params as { from?: string } | undefined)?.from === OPENED_FROM_SHEET ? FROM_SHEET : null),
          })}
        />
      </Stack>
    </ReanimatedScreenProvider>
  );
}
