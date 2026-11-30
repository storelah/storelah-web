import { Redirect, Stack } from "expo-router";

import { BackToTabs, HEADER_MATERIAL, headerTitle } from "@/features/shell/headers";
import { SessionPending } from "@/features/shell/SessionPending";
import { useSession } from "@/lib/auth/session";
import { useStackMotion } from "@/ui/motion";
import { COLORS } from "@/ui/tokens";

// Settings is pushed over the tabs from the gear on Notifications. Its first screen has nothing below it in this stack,
// so it draws its own back button (BackToTabs) to return to Notifications, or to Apps when opened cold.
// A screen past the first, opened cold (a deep link) or pushed from outside the stack with `withAnchor`, keeps the
// first screen below it, so its back button leads somewhere.
export const unstable_settings = { anchor: "index" };

// Settings is a light page, as the rest of the app (founder, 30 Nov: "turn the settings page into light mode for now with
// white bg"): the page's white, the light header material, the default inks and the root's dark status bar text. It
// was drawn on Notifications' black from when Notifications was black.
export default function SettingsLayout() {
  const { state } = useSession();
  const motion = useStackMotion();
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
        contentStyle: { backgroundColor: COLORS.bg },
        headerBackButtonDisplayMode: "minimal",
      }}
    >
      <Stack.Screen
        name="index"
        options={{ title: headerTitle("Settings"), headerLargeTitleEnabled: true, headerLeft: () => <BackToTabs /> }}
      />
      <Stack.Screen name="connected-ais" options={{ title: headerTitle("Connected AIs") }} />
      <Stack.Screen name="delete-account" options={{ title: headerTitle("Delete Account") }} />
    </Stack>
  );
}
