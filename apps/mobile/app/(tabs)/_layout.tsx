import { Redirect, Tabs, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useLayoutEffect } from "react";
import { StyleSheet, View } from "react-native";
import { useDerivedValue, useSharedValue } from "react-native-reanimated";

import { DockOrb, DockOverlay, DockProvider } from "@/features/capture/Dock";
import { DockVeil } from "@/features/capture/Veil";
import { useOnboardingOnce } from "@/features/onboarding/useOnboarding";
import { atHome, DockSideButton, FloatingTabBar, type FloatingTabBarProps } from "@/features/shell/FloatingTabBar";
import { HomeShownContext, useHomeShown } from "@/features/shell/home-shown";
import { SessionPending } from "@/features/shell/SessionPending";
import { useActivityHeartbeat } from "@/lib/activity";
import { useUnsavedCount } from "@/lib/api/queries/captures";
import { useSession } from "@/lib/auth/session";
import { useAppPageFront } from "@/store/app-page";
import { useAppsEdit } from "@/store/apps-edit";
import { useDockPhase } from "@/store/dock";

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
  // How much of Home is on screen: Home writes it from its own transition (features/shell/home-shown.ts).
  const homeShown = useSharedValue(0);
  useActivityHeartbeat(state === "ready");
  useOnboardingOnce(inside);

  // Still asking /api/me (a cold start): wait here, so a deep link such as storelah://notifications?entry=42 keeps its
  // route.
  if (state === "loading") return <SessionPending />;
  // A lost session (or one that needs a code or consent) goes back through the gate in app/index.tsx.
  if (!inside) return <Redirect href="/" />;

  return (
    <DockProvider>
      <HomeShownContext.Provider value={homeShown}>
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
      </HomeShownContext.Provider>
    </DockProvider>
  );
}

/**
 * The veil, then the bar with the dock's orb in its middle; the tabs are locked while recording. The bar is the same
 * on every page (FloatingTabBar), so switching tabs or pushing a page never changes it; only Home's black fade behind
 * it follows Home in and out. The bell's red dot counts the Unsaved captures from the Notifications feed's own query
 * (useUnsavedCount). While an app page is in front, its Data button floats beside the pill (store/app-page.ts).
 */
function DockTabBar(props: FloatingTabBarProps) {
  const recording = useDockPhase() === "recording";
  const unsaved = useUnsavedCount();
  const notifications = props.state.routes[props.state.index]?.name === "notifications";
  const apps = props.state.routes.find((r) => r.name === "apps");
  const onHome = apps ? atHome(apps) : true;
  // The Apps stack has said which screens it holds (until it draws, it is taken to be on Home).
  const known = apps?.state != null;
  const homeShown = useHomeShown(0);
  // An app page in front (never Home, never Notifications): its Data button beside the pill.
  const page = useAppPageFront();
  const side =
    page && !notifications && !onHome ? (
      <DockSideButton
        icon="table"
        label={page.data ? "Back to overview" : "Data"}
        hint={page.data ? undefined : "Shows this app's entries"}
        active={page.data}
        locked={recording}
        onPress={page.toggleData}
        testID="app-data-button"
      />
    ) : null;
  // The band's black behind the dock comes and goes with Home itself (Notifications' list draws its own, TabBarEdge).
  const fade = useDerivedValue(() => (notifications ? 0 : homeShown.get()));
  // Home's transition says nothing on a tab switch (its screen is just shown again) nor on a cold start on an app page
  // (Home is under it, never drawn): there the stack's own state sets where it starts.
  useLayoutEffect(() => {
    if (!notifications) homeShown.set(onHome ? 1 : 0);
    // Only on a switch of tab and once the stack is known: within the Apps tab Home's transition drives it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notifications, known, homeShown]);
  return (
    <>
      <DockVeil />
      <NotificationsStatusBar shown={notifications && !recording} />
      <FloatingTabBar {...props} orb={<DockOrb />} locked={recording} fade={fade} unsaved={unsaved} side={side} />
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
