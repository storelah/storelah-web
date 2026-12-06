import { Redirect, Tabs } from "expo-router";
import { useLayoutEffect } from "react";
import { StyleSheet, View } from "react-native";
import { useDerivedValue, useSharedValue } from "react-native-reanimated";

import { isLayoutFixed } from "@storelah/shared/templates/spec";

import { useDataBarHeight } from "@/features/app/data-bar";
import { DockOrb, DockOverlay, DockProvider } from "@/features/capture/Dock";
import { DockVeil } from "@/features/capture/Veil";
import { useFlowToast } from "@/features/numbers/FlowToast";
import { TourHost } from "@/features/onboarding/Tour";
import {
  atHome,
  dataInFront,
  dockShows,
  FloatingTabBar,
  type FloatingTabBarProps,
} from "@/features/shell/FloatingTabBar";
import { BLUE_SHARES, HomeLooksContext, useHomeLooks } from "@/features/shell/home-looks";
import { HomeShownContext, useHomeShown } from "@/features/shell/home-shown";
import { SessionPending } from "@/features/shell/SessionPending";
import { UndoRing } from "@/features/shell/UndoRing";
import { useActivityHeartbeat } from "@/lib/activity";
import { useAppBundle } from "@/lib/api/queries/apps";
import { useUnsavedCount } from "@/lib/api/queries/captures";
import { useSession } from "@/lib/auth/session";
import { useDockPhase } from "@/store/dock";

// The signed-in shell: Apps (Home first, each app pushed over it) and Notifications under one floating bar, with the capture dock's orb in its middle and the capture
// cards and text field floating over every tab screen. Tab switches never animate (04-DESIGN-SYSTEM.md). While
// recording, the veil covers the tab screens but not the bar: it is drawn just before the bar, in the tab view's own
// layer, so the orb stays on top of it and the waveform (in the overlay) above both. The tabs hold still meanwhile, as
// they do under the web's veil: the recording ends on the page it started on. Home draws no veil (its band turns into the
// listening card) and holds still on its own: no scrolling, paging or taps on its sheet until the recording ends.
export default function TabsLayout() {
  const { state } = useSession();
  const inside = state === "ready" || state === "readOnly";
  // How much of Home is on screen: Home writes it from its own transition (features/shell/home-shown.ts).
  const homeShown = useSharedValue(0);
  // Which app's look Home's receipt is in: Home writes it as it pages (features/shell/home-looks.ts).
  const homeLooks = useSharedValue(BLUE_SHARES);
  useActivityHeartbeat(state === "ready");

  // Still asking /api/me (a cold start): wait here, so a deep link such as storelah://notifications?entry=42 keeps its
  // route.
  if (state === "loading") return <SessionPending />;
  // A lost session (or one that needs a code or consent) goes back through the gate in app/index.tsx.
  if (!inside) return <Redirect href="/" />;

  return (
    <DockProvider>
      <HomeShownContext.Provider value={homeShown}>
        <HomeLooksContext.Provider value={homeLooks}>
          <View style={styles.root}>
            <Tabs
              tabBar={(props) => <DockTabBar {...props} />}
              screenOptions={{ headerShown: false, animation: "none" }}
            >
              <Tabs.Screen name="apps" options={{ title: "Apps" }} />
              <Tabs.Screen name="notifications" options={{ title: "Notifications" }} />
            </Tabs>
            <DockOverlay />
            {/* The first open's tour (round 93), once per account: over the tabs and the dock. */}
            <TourHost />
          </View>
        </HomeLooksContext.Provider>
      </HomeShownContext.Provider>
    </DockProvider>
  );
}

/**
 * The veil, then the bar with the dock's orb in its middle; the tabs are locked while recording. The bar is the same
 * on every page (FloatingTabBar), so switching tabs or pushing a page never changes it; only Home's black fade behind
 * it follows Home in and out. The bell's red dot counts the Unsaved captures from the Notifications feed's own query
 * (useUnsavedCount). Behind it, the page's ground fades in: Home's paper with Home, a pushed page's white otherwise.
 * A fixed app's Data has no bar at all, as it draws its own (dockShows).
 *
 * Then the undo ring (features/shell/UndoRing.tsx), drawn here so it stands over every fade at the foot: the bar's
 * (Home's paper, a page's white) and a screen's own (Notifications' TabBarEdge), which a ring drawn by the screen sat
 * under (round 88, the phone check). Over Data's own bar where the dock is off. Under a preview card's dim the card
 * draws its own (FlowToast `ring`), and while recording the page steps back under the veil, so it does too.
 */
function DockTabBar(props: FloatingTabBarProps) {
  const recording = useDockPhase() === "recording";
  const covered = useFlowToast((s) => s.covered > 0);
  const dataBar = useDataBarHeight();
  const unsaved = useUnsavedCount();
  const front = props.state.routes[props.state.index];
  // The app whose Data is in front, from the bundle its page already reads.
  const dataSlug = dataInFront(props.state.routes.find((r) => r.name === "apps")) ?? "";
  const dataApp = useAppBundle(front?.name === "apps" ? dataSlug : "").data;
  const notifications = front?.name === "notifications";
  const apps = props.state.routes.find((r) => r.name === "apps");
  const onHome = apps ? atHome(apps) : true;
  // The Apps stack has said which screens it holds (until it draws, it is taken to be on Home).
  const known = apps?.state != null;
  const homeShown = useHomeShown(0);
  const looks = useHomeLooks();
  // The paper behind the dock comes and goes with Home itself (Notifications' list draws its own, TabBarEdge).
  const fade = useDerivedValue(() => (notifications ? 0 : homeShown.get()));
  // A light page pushed over Home (an app) fades the dock into its white as Home leaves.
  const pageFade = useDerivedValue(() => (notifications ? 0 : 1 - homeShown.get()));
  // Home's transition says nothing on a tab switch (its screen is just shown again) nor on a cold start on an app page
  // (Home is under it, never drawn): there the stack's own state sets where it starts.
  useLayoutEffect(() => {
    if (!notifications) homeShown.set(onHome ? 1 : 0);
    // Only on a switch of tab and once the stack is known: within the Apps tab Home's transition drives it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notifications, known, homeShown]);
  const hidden = props.hidden || !dockShows(front, () => isLayoutFixed(dataApp?.app.config));
  return (
    <>
      <DockVeil />
      <FloatingTabBar
        {...props}
        hidden={hidden}
        orb={<DockOrb />}
        locked={recording}
        fade={fade}
        looks={looks}
        pageFade={pageFade}
        unsaved={unsaved}
      />
      {covered || recording ? null : <UndoRing above={hidden ? dataBar : undefined} />}
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
