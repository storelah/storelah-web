import { Stack } from "expo-router";
import { ReanimatedScreenProvider } from "react-native-screens/reanimated";

import { HEADER_MATERIAL } from "@/features/shell/headers";
import { OPENED_FROM_SHEET } from "@/lib/links";
import { SHEET_FADE_MS, useStackMotion } from "@/ui/motion";
import { useTheme } from "@/ui/tokens";

// Home is the stack's first screen: a cold deep link to an app (storelah://apps/<slug>) still has Home under it to go
// back to.
export const unstable_settings = { anchor: "index" };

/** An app page opened from Home's sheet fades in over it instead of sliding. */
const FROM_SHEET = { animation: "fade", animationDuration: SHEET_FADE_MS } as const;

export default function AppsLayout() {
  const motion = useStackMotion();
  // The page in the app's scheme behind every screen and transition (Settings › Appearance).
  const theme = useTheme();
  return (
    // The screens report their transition's progress on the UI thread (HomeScreen hands Home's to the tab bar).
    <ReanimatedScreenProvider>
      <Stack screenOptions={{ ...HEADER_MATERIAL, ...motion, contentStyle: { backgroundColor: theme.ink.bg } }}>
        {/* Home draws its own top (the sheet): no header, and its back title names it on the screens pushed over it. */}
        <Stack.Screen name="index" options={{ title: "Home", headerShown: false }} />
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
