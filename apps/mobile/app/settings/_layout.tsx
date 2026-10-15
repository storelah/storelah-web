import { Redirect, Stack, useRouter, type Href } from "expo-router";
import { StyleSheet } from "react-native";

import { SessionPending } from "@/features/shell/SessionPending";
import { useSession } from "@/lib/auth/session";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { COLORS } from "@/ui/tokens";

const APPS = "/apps" as Href;

// Settings is pushed over the tabs from the gear on Logs. Its first screen has nothing below it in this stack, so it
// draws its own back button to return to Logs. Opened cold (a deep link), there is nothing to go back to: it goes to
// Apps instead, so the screen is never a dead end.
function BackToTabs() {
  const router = useRouter();
  return (
    <PressableScale
      onPress={() => (router.canGoBack() ? router.back() : router.replace(APPS))}
      accessibilityRole="button"
      accessibilityLabel="Back"
      style={styles.back}
    >
      <Icon name="back" size={24} />
    </PressableScale>
  );
}

export default function SettingsLayout() {
  const { state } = useSession();
  // Settings sits outside (tabs), so it repeats the tabs' gate. While /api/me is loading (a cold deep link) it waits
  // in place; a lost session (or one that needs a code or consent) goes back through app/index.tsx instead of leaving
  // a skeleton screen with a live Delete Account row.
  if (state === "loading") return <SessionPending />;
  if (state !== "ready" && state !== "readOnly") return <Redirect href="/" />;

  return (
    <Stack screenOptions={{ contentStyle: { backgroundColor: COLORS.bg }, headerBackButtonDisplayMode: "minimal" }}>
      <Stack.Screen
        name="index"
        options={{ title: "Settings", headerLargeTitleEnabled: true, headerLeft: () => <BackToTabs /> }}
      />
      <Stack.Screen name="delete-account" options={{ title: "Delete Account" }} />
    </Stack>
  );
}

const styles = StyleSheet.create({
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
});
