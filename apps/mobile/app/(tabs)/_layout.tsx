import { Redirect, Tabs } from "expo-router";
import { StyleSheet, View } from "react-native";

import { DockOrb, DockOverlay, DockProvider } from "@/features/capture/Dock";
import { DockVeil } from "@/features/capture/Veil";
import { useOnboardingOnce } from "@/features/onboarding/useOnboarding";
import { FloatingTabBar } from "@/features/shell/FloatingTabBar";
import { SessionPending } from "@/features/shell/SessionPending";
import { useActivityHeartbeat } from "@/lib/activity";
import { useSession } from "@/lib/auth/session";

// The signed-in shell: Apps and Logs under one floating bar, with the capture dock's orb in its middle and the capture
// cards and text field floating over every tab screen. Tab switches never animate (04-DESIGN-SYSTEM.md). While
// recording, the veil covers the tab screens but not the bar: it is drawn just before the bar, in the tab view's own
// layer, so the orb stays on top of it and the waveform (in the overlay) above both.
export default function TabsLayout() {
  const { state } = useSession();
  const inside = state === "ready" || state === "readOnly";
  useActivityHeartbeat(state === "ready");
  useOnboardingOnce(inside);

  // Still asking /api/me (a cold start): wait here, so a deep link such as storelah://logs?entry=42 keeps its route.
  if (state === "loading") return <SessionPending />;
  // A lost session (or one that needs a code or consent) goes back through the gate in app/index.tsx.
  if (!inside) return <Redirect href="/" />;

  return (
    <DockProvider>
      <View style={styles.root}>
        <Tabs
          tabBar={(props) => (
            <>
              <DockVeil />
              <FloatingTabBar {...props} orb={<DockOrb />} />
            </>
          )}
          screenOptions={{ headerShown: false, animation: "none" }}
        >
          <Tabs.Screen name="apps" options={{ title: "Apps" }} />
          <Tabs.Screen name="logs" options={{ title: "Logs" }} />
        </Tabs>
        <DockOverlay />
      </View>
    </DockProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
