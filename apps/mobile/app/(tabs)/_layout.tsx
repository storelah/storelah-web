import { Redirect, Tabs, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { StyleSheet, View } from "react-native";

import { DockOrb, DockOverlay, DockProvider } from "@/features/capture/Dock";
import { DockVeil } from "@/features/capture/Veil";
import { useOnboardingOnce } from "@/features/onboarding/useOnboarding";
import { FloatingTabBar, type FloatingTabBarProps } from "@/features/shell/FloatingTabBar";
import { SessionPending } from "@/features/shell/SessionPending";
import { useActivityHeartbeat } from "@/lib/activity";
import { useSession } from "@/lib/auth/session";
import { useAppsEdit } from "@/store/apps-edit";
import { useDockPhase } from "@/store/dock";
import { useHomeFocused } from "@/store/home";

// The signed-in shell: Apps (Home first, the grid and each app pushed over it) and Notifications under one floating bar, with the capture dock's orb in its middle and the capture
// cards and text field floating over every tab screen. Tab switches never animate (04-DESIGN-SYSTEM.md). While
// recording, the veil covers the tab screens but not the bar: it is drawn just before the bar, in the tab view's own
// layer, so the orb stays on top of it and the waveform (in the overlay) above both. The tabs hold still meanwhile, as
// they do under the web's veil: the recording ends on the page it started on. Home draws no veil (its band turns into the
// listening card) and holds still on its own: no scrolling, paging or taps on its sheet until the recording ends.
export default function TabsLayout() {
  const { state } = useSession();
  // The apps grid's trash bar takes the bar's place while the grid is in edit mode.
  const editing = useAppsEdit((s) => s.editing);
  const inside = state === "ready" || state === "readOnly";
  useActivityHeartbeat(state === "ready");
  useOnboardingOnce(inside);

  // Still asking /api/me (a cold start): wait here, so a deep link such as storelah://notifications?entry=42 keeps its
  // route.
  if (state === "loading") return <SessionPending />;
  // A lost session (or one that needs a code or consent) goes back through the gate in app/index.tsx.
  if (!inside) return <Redirect href="/" />;

  return (
    <DockProvider>
      <View style={styles.root}>
        <Tabs
          tabBar={(props) => <DockTabBar {...props} hidden={editing} />}
          screenOptions={{ headerShown: false, animation: "none" }}
        >
          <Tabs.Screen name="apps" options={{ title: "Apps" }} />
          <Tabs.Screen name="notifications" options={{ title: "Notifications" }} />
        </Tabs>
        <DockOverlay />
      </View>
    </DockProvider>
  );
}

/** The veil, then the bar with the dock's orb in its middle; the tabs are locked while recording. */
function DockTabBar(props: FloatingTabBarProps) {
  const recording = useDockPhase() === "recording";
  // On Home the bar sits straight on its band, which holds still under it. Notifications is black too, but its list
  // scrolls under the bar, so there it is the glass pill in the dark material. The tab in front decides first: Home
  // reports its own focus a moment after a switch away from it, and Notifications must not take the band's look then.
  const home = useHomeFocused();
  const notifications = props.state.routes[props.state.index]?.name === "notifications";
  return (
    <>
      <DockVeil />
      <NotificationsStatusBar shown={notifications && !recording} />
      <FloatingTabBar
        {...props}
        orb={<DockOrb />}
        locked={recording}
        tone={notifications ? "dark" : home ? "band" : "light"}
      />
    </>
  );
}

/**
 * Light status bar text over Notifications' black, while it is the tab in front and nothing but a sheet (an entry's,
 * a held one's) is over it. Settings, pushed over the tabs, is black too and lights its own (app/settings/_layout.tsx);
 * a light page pushed over the tabs (Templates, Chats) brings back the root's dark text, and so does the recording
 * veil, which is light (Veil.tsx): the caller passes `shown` false while recording.
 */
function NotificationsStatusBar({ shown }: { shown: boolean }) {
  const top = useSegments()[0];
  const light = shown && (top === "(tabs)" || top === "capture" || top === "held");
  return light ? <StatusBar style="light" /> : null;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
