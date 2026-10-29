import { Redirect, Stack, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";

import { BackToTabs, HEADER_MATERIAL_DARK, headerTitle } from "@/features/shell/headers";
import { SessionPending } from "@/features/shell/SessionPending";
import { useSession } from "@/lib/auth/session";
import { useStackMotion } from "@/ui/motion";
import { DarkInkProvider, HOME } from "@/ui/tokens";

// Settings is pushed over the tabs from the gear on Notifications. Its first screen has nothing below it in this stack,
// so it draws its own back button (BackToTabs) to return to Notifications, or to Apps when opened cold.
// A screen past the first, opened cold (a deep link) or pushed from outside the stack with `withAnchor`, keeps the
// first screen below it, so its back button leads somewhere.
export const unstable_settings = { anchor: "index" };

// Settings sits on Notifications' black (Home's lower half): the dark header material, the band as the ground, and the
// dark inks for everything in it, its cards in the band's card grey.
export default function SettingsLayout() {
  const { state } = useSession();
  const motion = useStackMotion();
  // Settings sits outside (tabs), so it repeats the tabs' gate. While /api/me is loading (a cold deep link) it waits
  // in place; a lost session (or one that needs a code or consent) goes back through app/index.tsx instead of leaving
  // a skeleton screen with a live Delete Account row.
  if (state === "loading") {
    return (
      <DarkInkProvider>
        <SettingsStatusBar />
        <SessionPending />
      </DarkInkProvider>
    );
  }
  if (state !== "ready" && state !== "readOnly") return <Redirect href="/" />;

  return (
    <DarkInkProvider>
      <SettingsStatusBar />
      <Stack
        screenOptions={{
          ...HEADER_MATERIAL_DARK,
          ...motion,
          contentStyle: { backgroundColor: HOME.band },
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
    </DarkInkProvider>
  );
}

/**
 * Light status bar text over Settings' black, while Settings is in front. A page it pushes over itself from the root
 * (Templates, Chats, Voice) is light, so the root's dark text comes back there: this one unmounts as soon as the route
 * leaves Settings, though the layout below stays mounted.
 */
function SettingsStatusBar() {
  return useSegments()[0] === "settings" ? <StatusBar style="light" /> : null;
}
