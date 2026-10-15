import { Redirect, Stack, useRouter, type Href } from "expo-router";
import { StyleSheet } from "react-native";

import { SessionPending } from "@/features/shell/SessionPending";
import { useSession } from "@/lib/auth/session";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { COLORS } from "@/ui/tokens";

const APPS = "/apps" as Href;

// The gallery is pushed over the tabs (from Settings, or "Browse All Templates" on an empty Apps page). Its first
// screen has nothing below it in this stack, so it draws its own back button; opened cold (a deep link), it goes to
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

export default function TemplatesLayout() {
  const { state } = useSession();
  // Outside (tabs), so it repeats the tabs' gate: wait while /api/me loads (a cold deep link), and send a lost session
  // back through app/index.tsx.
  if (state === "loading") return <SessionPending />;
  if (state !== "ready" && state !== "readOnly") return <Redirect href="/" />;

  return (
    <Stack screenOptions={{ contentStyle: { backgroundColor: COLORS.bg }, headerBackButtonDisplayMode: "minimal" }}>
      <Stack.Screen
        name="index"
        options={{ title: "Templates", headerLargeTitleEnabled: true, headerLeft: () => <BackToTabs /> }}
      />
      <Stack.Screen name="[slug]" options={{ title: "", headerLargeTitleEnabled: true }} />
    </Stack>
  );
}

const styles = StyleSheet.create({
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
});
