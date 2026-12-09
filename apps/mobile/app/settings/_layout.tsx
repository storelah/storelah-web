import { Redirect, Stack } from "expo-router";

import { HEADER_MATERIAL, headerTitle } from "@/features/shell/headers";
import { SessionPending } from "@/features/shell/SessionPending";
import { useSession } from "@/lib/auth/session";
import { useStackMotion } from "@/ui/motion";
import { useTheme } from "@/ui/tokens";

// Settings is pushed over the tabs from Home's profile button. Its first screen draws its own head in the page (board
// v120 round 93: the round back button and "Settings" in an app page's 28/34, no native large title collapsing to a
// centred one; PageHead), its Back returning to the tabs, or to Apps when opened cold. Connected AIs draws the same head
// (board v127 `SCREENS.cais`); Delete Account and Licences keep the native bar with its back button.
// A screen past the first, opened cold (a deep link) or pushed from outside the stack with `withAnchor`, keeps the
// first screen below it, so its back button leads somewhere.
export const unstable_settings = { anchor: "index" };

// Settings is drawn on the page in the app's scheme (Settings › Appearance): the page's white or the dark page, the
// header material (the system's chrome material follows the scheme on its own), the root's inks (ThemeRoot) and the
// root's status bar. It was drawn on Notifications' black from when Notifications was black, then light only (30 Nov).
export default function SettingsLayout() {
  const { state } = useSession();
  const motion = useStackMotion();
  const theme = useTheme();
  // Settings sits outside (tabs), so it repeats the tabs' gate. While /api/me is loading (a cold deep link) it waits
  // in place; a lost session (or one that needs a code or consent) goes back through app/index.tsx instead of leaving
  // a skeleton screen with a live Delete Account row.
  if (state === "loading") {
    return <SessionPending />;
  }
  if (state !== "ready" && state !== "readOnly") return <Redirect href="/" />;

  return (
    <Stack
      screenOptions={{
        ...HEADER_MATERIAL,
        ...motion,
        contentStyle: { backgroundColor: theme.ink.bg },
        headerBackButtonDisplayMode: "minimal",
      }}
    >
      <Stack.Screen name="index" options={{ title: headerTitle("Settings"), headerShown: false }} />
      <Stack.Screen name="connected-ais" options={{ title: headerTitle("Connected AIs"), headerShown: false }} />
      <Stack.Screen name="delete-account" options={{ title: headerTitle("Delete Account") }} />
      <Stack.Screen name="licences" options={{ title: headerTitle("Licences") }} />
    </Stack>
  );
}
