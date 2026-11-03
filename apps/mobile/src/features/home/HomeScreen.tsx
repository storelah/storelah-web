// Home, the first screen after sign-in (app/(tabs)/apps/index.tsx): one app at a time, paged through the person's
// apps in the apps grid's order. The light top sheet shows the selected app at a glance (TopSheet); the dark band
// below holds the switcher and the app's Today card (TodayCard); the floating bar sits on the band with the capture
// orb. Captures made here are drawn inside Home rather than over it: recording turns the switcher's row into
// "Listening" and the Today card into the listening card, and each capture on its way is a row at the top of Today.
// The dock's state machine, recorder and queue are the same everywhere (features/capture/Dock.tsx); Home only draws
// them, flagged by useHomeStore.focused.
//
// Swiping sideways on the sheet moves between apps: its cards sit on the one Pager (ui/Pager.tsx), a page per app, and a
// swipe that lands selects that app. The switcher follows the selected index on `progress`.
//
// The band keeps fixed spacing (features/home/layout.ts HOME_BAND): 12 pt from the sheet's edge to the switcher's pill
// (an 11 pt gap over its 44 pt row), 12 pt from the row to the Today card, and the card's foot at least 24 pt over the
// dock's top. The sheet is as tall as its glance, at most sheetHeight (layout.ts), and the Today card lists as many
// whole rows as fit between it and the dock.
//
// "Open <app>" at the sheet's foot opens the app page: it fades in over Home as the sheet's content fades out, driven by
// Home's own transition progress, which also turns the tab bar from the band's look to the glass in step
// (features/shell/home-shown.ts).
//
// A drag up on the band raises it like a drawer over the sheet, up to the status bar, and the Today list then scrolls
// through every entry, loading more as it goes (features/home/drawer.tsx says how the band, the list and this pager
// hand the touches off). Raised, the pager is off; scrolled back to the top and pulled down, the band goes back to rest.
// The floating bar and its orb stay over it either way.
import { useFocusEffect, useNavigation, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, useWindowDimensions, View, type LayoutChangeEvent } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Animated, {
  useAnimatedReaction,
  useAnimatedRef,
  useDerivedValue,
  useScrollOffset,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useReanimatedTransitionProgress } from "react-native-screens/reanimated";

import { localToday } from "@storelah/shared/format";

import { Starters } from "@/features/apps/Starters";
import { cardAppSlug } from "@/features/capture/JobCardStack";
import { useDock } from "@/features/capture/Dock";
import { useCaptureCards } from "@/features/capture/queue";
import { useFloatingTabBarHeight, useFloatingTabBarInset } from "@/features/shell/FloatingTabBar";
import { useHomeShown } from "@/features/shell/home-shown";
import { ReadOnlyNotice } from "@/features/shell/ReadOnlyNotice";
import { useAppBundle, useApps } from "@/lib/api/queries/apps";
import { useSession } from "@/lib/auth/session";
import { LINKS } from "@/lib/links";
import { useHomeRows, useHomeStore } from "@/store/home";
import { Banner } from "@/ui/Banner";
import { haptic } from "@/ui/haptics";
import { EASE_UIKIT, SHEET_FADE_MS, SPRING_SETTLE, SPRING_SNAP } from "@/ui/motion";
import { CapTextScale } from "@/ui/Text";
import { COLORS, DarkInkProvider, HOME, SPACE } from "@/ui/tokens";

import { AppSwitcher, SWITCHER_HEIGHT } from "./AppSwitcher";
import { BinLayer } from "./BinFlight";
import { DrawerScrollProvider, useBandDrawer } from "./drawer";
import { ListenCard, ListeningHeader } from "./Listening";
import { drawerLift, HOME_BAND, openRoom, sheetHeight, todayRoom } from "./layout";
import { TodayCard, TodayCardLoading, type TodayDrawer } from "./TodayCard";
import { glanceComponents, homeCollection } from "./today";
import { TopSheet } from "./TopSheet";

/** How long "+ New" stays lit once reached, before the pager springs back (Build covers Home by then). */
const NEW_RETURN_MS = 450;

const NO_APPS: never[] = [];
const NO_CARDS: never[] = [];

/**
 * Home's own stack transition, 0..1 of Home on screen, or null outside a native stack (tests). A screen in the stack
 * gets it from the Apps stack's ReanimatedScreenProvider (app/(tabs)/apps/_layout.tsx).
 */
function useHomeTransition() {
  try {
    return useReanimatedTransitionProgress();
  } catch {
    return null;
  }
}

type TransitionEvent = { data?: { closing?: boolean } };
const UIKIT_FADE = { duration: SHEET_FADE_MS, easing: EASE_UIKIT };

/**
 * Hands Home's transition to `homeShown`, on the UI thread, frame by frame: Home disappearing under a page (closing)
 * counts down, reappearing counts up, the back swipe's progress included. Every transition opens with a start event
 * (0), the moment the native transition begins: from it `homeShown` runs toward the transition's end on its own, timed
 * as a fade is, because a fade (an app opened from the sheet, every push under Reduce Motion) reports no frames, only a
 * jump from its start to its end as it begins, which is not taken. A transition that reports frames takes over from its
 * first one. When a transition ends, its end is set outright (also for one shown without animation: a tab switch).
 */
function useReportHomeShown(homeShown: SharedValue<number>, onHidden: () => void) {
  const transition = useHomeTransition();
  useAnimatedReaction(
    () => (transition ? { p: transition.progress.get(), closing: transition.closing.get() } : null),
    (now, was) => {
      if (!now || !was) return;
      if (now.p <= 0) {
        if (was.p > 0 || was.closing !== now.closing) homeShown.set(withTiming(now.closing ? 0 : 1, UIKIT_FADE));
        return;
      }
      if (now.p >= 1 && was.p <= 0) return;
      homeShown.set(now.closing ? 1 - now.p : now.p);
    },
  );
  const navigation = useNavigation();
  useEffect(
    () =>
      navigation.addListener("transitionEnd" as never, (e: TransitionEvent) => {
        homeShown.set(e.data?.closing ? 0 : 1);
        if (e.data?.closing) onHidden();
      }),
    [navigation, homeShown, onHidden],
  );
}

export function HomeScreen() {
  const router = useRouter();
  const tabBarInset = useFloatingTabBarInset();
  const barHeight = useFloatingTabBarHeight();
  const { height: screen } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const homeShown = useHomeShown();
  const { state: session } = useSession();
  const setFocused = useHomeStore((s) => s.setFocused);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, [setFocused]),
  );

  const { data, isError, refetch } = useApps();
  const apps = data?.apps ?? NO_APPS;
  const chosen = useHomeStore((s) => s.slug);
  const select = useHomeStore((s) => s.select);
  const index = Math.max(
    0,
    apps.findIndex((a) => a.slug === chosen),
  );
  const app = apps[index] ?? null;
  const bundle = useAppBundle(app?.slug ?? "");

  const { phase, queue, meter } = useDock();
  const recording = phase === "recording";
  // The capture rows are Home's only while it draws them: under a pushed screen (or on Notifications) the floating cards have
  // them, and a hidden row must not dismiss a card that is still flying to its tile.
  const here = useHomeRows();
  const all = useCaptureCards(queue);
  const cards = here ? all : NO_CARDS;
  const dismiss = useCallback((key: string) => queue?.dismiss(key), [queue]);

  // The band's drawer: raised over the sheet by a drag up, while there is a list to raise (features/home/drawer.tsx).
  const shown = useMemo(() => (bundle.data ? glanceComponents(bundle.data.components) : []), [bundle.data]);
  const listed = !recording && !!bundle.data && !!homeCollection(bundle.data, shown);
  const [bandTop, setBandTop] = useState(0);
  const onBand = useCallback((e: LayoutChangeEvent) => setBandTop(e.nativeEvent.layout.y), []);
  const lift = drawerLift(bandTop, insets.top);
  // The band's place is measured in the page's content; a page scrolled down (large text) has already carried it that
  // far up, so the drawer travels that much less (read on the UI thread; the page holds still while the band is up).
  const pageRef = useAnimatedRef<Animated.ScrollView>();
  const pageY = useScrollOffset(pageRef);
  const {
    raised,
    pan: bandPan,
    scroll,
    bandStyle,
    toggle,
    reset,
  } = useBandDrawer({
    enabled: listed && lift > 0,
    lift,
    scrolled: pageY,
  });
  // Recording turns the list into the listening card, and another app brings another list: the band goes back to rest.
  useEffect(() => {
    if (recording) reset();
  }, [recording, reset]);
  const bandSlug = useRef(app?.slug);
  useEffect(() => {
    if (bandSlug.current === app?.slug) return;
    bandSlug.current = app?.slug;
    reset();
  }, [app?.slug, reset]);

  // Where the switcher sits. Set straight away the first time the apps are known; afterwards it springs to the selection.
  const progress = useSharedValue(index);
  const placed = useRef(false);
  useEffect(() => {
    if (apps.length === 0) return;
    if (!placed.current) {
      placed.current = true;
      progress.set(index);
    } else {
      progress.set(withSpring(index, SPRING_SETTLE));
    }
  }, [index, apps.length, progress]);

  const choose = useCallback(
    (i: number, silent = false) => {
      const next = apps[i];
      if (!next || next.slug === app?.slug) return;
      // The person picked it; Home following a capture plays only that capture's own outcome.
      if (!silent) haptic.selection();
      select(next.slug);
    },
    [apps, app?.slug, select],
  );

  // "+ New" opens Build, as Apps' "+" does; the switcher goes back to the app in view while Build covers Home.
  const openNew = useCallback(() => {
    haptic.selection();
    router.push(LINKS.build);
    progress.set(
      withSequence(withSpring(apps.length, SPRING_SNAP), withDelay(NEW_RETURN_MS, withSpring(index, SPRING_SETTLE))),
    );
  }, [router, progress, apps.length, index]);

  // A capture filed into another app than the one in view, made while Home was in front: Home moves to it, so the
  // entry is seen landing. One that landed while Home was hidden does not move it on the way back.
  const followed = useRef(new Set<string>());
  const since = useRef(0);
  const focused = useHomeStore((st) => st.focused);
  useEffect(() => {
    if (focused) since.current = Date.now();
  }, [focused]);
  useEffect(() => {
    for (const card of cards) {
      if (card.state !== "filed" || card.late || card.createdAt < since.current || followed.current.has(card.key))
        continue;
      followed.current.add(card.key);
      const slug = cardAppSlug(card);
      const at = slug ? apps.findIndex((a) => a.slug === slug) : -1;
      if (at >= 0 && slug !== app?.slug) choose(at, true);
    }
  }, [cards, apps, app?.slug, choose]);

  const collection = bundle.data ? homeCollection(bundle.data, shown) : undefined;
  const today = bundle.data?.today ?? localToday();
  const slug = app?.slug;
  // My data on the table the card names (it otherwise opens on the one picked there last).
  const tableKey = collection?.key;
  const openAll = useCallback(() => slug && router.push(LINKS.app(slug, "data", tableKey)), [router, slug, tableKey]);

  // Opening the app out of the sheet: the sheet's content fades out with Home's transition until Home is out of sight.
  const opening = useSharedValue(false);
  // Out of sight under the page (its transition has ended): the sheet is itself again for the way back.
  const onHidden = useCallback(() => {
    opening.set(false);
  }, [opening]);
  useReportHomeShown(homeShown, onHidden);
  const open = useCallback(() => {
    if (!slug || opening.get()) return;
    opening.set(true);
    router.push(LINKS.appFromSheet(slug));
  }, [router, slug, opening]);
  const leave = useDerivedValue(() => (opening.get() ? 1 - homeShown.get() : 0));

  // Today's room: the band under the sheet (as tall as its glance, at most sheetHeight) down to the dock's top (the bar's
  // height ends there, the raised orb included), less the switcher and the band's fixed gaps.
  const [switcherH, setSwitcherH] = useState<number>(SWITCHER_HEIGHT);
  const [noticeH, setNoticeH] = useState(0);
  const [sheetH, setSheetH] = useState(() => sheetHeight(screen));
  const reach = screen - barHeight - noticeH;
  const room = todayRoom(reach - sheetH, switcherH);
  // The page itself scrolls only when it is taller than the screen (very large text, the starters): otherwise a drag
  // up on the sheet is the glance's own scroll, never the page's.
  const [pageH, setPageH] = useState({ content: 0, view: 0 });
  const overflows = pageH.content > pageH.view + 1;
  const onPageSize = useCallback((_w: number, h: number) => setPageH((p) => ({ ...p, content: h })), []);
  const onPageLayout = useCallback((e: LayoutChangeEvent) => {
    const view = e.nativeEvent.layout.height;
    setPageH((p) => ({ ...p, view }));
  }, []);
  const onSwitcher = useCallback((e: LayoutChangeEvent) => setSwitcherH(e.nativeEvent.layout.height), []);
  const drawer = useMemo<TodayDrawer>(
    () => ({ open: raised, room: openRoom(screen, insets.top, switcherH), bottomInset: tabBarInset, onToggle: toggle }),
    [raised, screen, insets.top, switcherH, tabBarInset, toggle],
  );
  const onNotice = useCallback((e: LayoutChangeEvent) => setNoticeH(e.nativeEvent.layout.height), []);

  const noApps = data != null && apps.length === 0;
  // The Today card draws the capture rows (a loading shell of it too, while the app's bundle comes); while it cannot
  // (no apps, the app failed or has no table), the floating cards keep showing them. Recording does not change it: the
  // floating stack only shows while idle anyway, and flipping it would flash the stack over Home as a recording ends.
  const loadingApp = !!app && bundle.isPending;
  const inline = (!!bundle.data && !!collection) || loadingApp;
  const setInline = useHomeStore((s) => s.setInline);
  useEffect(() => {
    setInline(inline);
  }, [inline, setInline]);
  // Home is laid out in shares of the screen (the fixed sheet, the band, rows that fit over the dock), so its words grow
  // with Dynamic Type only to TEXT_SCALE_CAP: past that they were cut off. The app page and the lists keep the full range.
  return (
    <CapTextScale>
      <Animated.ScrollView
          ref={pageRef}
          testID="home-scroll"
          // While recording the page holds still, as the veil keeps every other page (the recording ends where it began).
          scrollEnabled={!recording && overflows && !raised}
          onContentSizeChange={onPageSize}
          onLayout={onPageLayout}
          style={styles.screen}
          contentInsetAdjustmentBehavior="never"
          // At least the screen's height, so the band runs down to the bar and its gaps can share what is left.
          contentContainerStyle={[styles.content, { paddingBottom: barHeight }]}
          scrollIndicatorInsets={{ bottom: tabBarInset }}
          showsVerticalScrollIndicator={false}
        >
          {/* The sheet's white continues above it when the page is pulled down. */}
          <View pointerEvents="none" style={styles.overscroll} />
          <View pointerEvents={recording ? "none" : "auto"}>
            <TopSheet
              apps={apps}
              index={index}
              onSwipe={choose}
              bundle={bundle.data}
              appName={app?.name ?? null}
              onOpen={app ? open : null}
              today={today}
              leave={leave}
              onHeight={setSheetH}
            >
              {/* A failed refetch over cached data keeps the data (Today does the same); only nothing at all is a failure. */}
              {isError && !data ? (
                <Banner
                  tone="bad"
                  title="Your apps did not load"
                  message="Check your connection, then try again."
                  action={{ label: "Try Again", onPress: () => void refetch() }}
                />
              ) : noApps ? (
                <Starters />
              ) : bundle.isError && !bundle.data ? (
                <Banner
                  tone="bad"
                  title={`${app?.name ?? "This app"} did not load`}
                  message="Check your connection, then try again."
                  action={{ label: "Try Again", onPress: () => void bundle.refetch() }}
                />
              ) : undefined}
            </TopSheet>
          </View>
          {/* Inset on the band, and only when there is one: no empty padding shifts the band. */}
          {session === "readOnly" ? (
            <View style={styles.notice} onLayout={onNotice}>
              <ReadOnlyNotice />
            </View>
          ) : null}
          <DarkInkProvider>
            <DrawerScrollProvider value={scroll}>
              <GestureDetector gesture={bandPan}>
                <Animated.View style={[styles.band, bandStyle]} onLayout={onBand} testID="home-band">
                  <View pointerEvents="none" style={[styles.bandFill, { bottom: -screen }]} />
                  <View style={styles.aboveSwitcher} testID="home-band-gap" />
                  <View onLayout={onSwitcher}>
                    {recording ? (
                      <ListeningHeader />
                    ) : apps.length > 0 ? (
                      <AppSwitcher apps={apps} progress={progress} selected={index} onSelect={choose} onNew={openNew} />
                    ) : null}
                  </View>
                  <View style={styles.belowSwitcher} testID="home-band-gap" />
                  <View testID="home-today-slot">
                    {recording ? (
                      <ListenCard meter={meter} />
                    ) : bundle.data && collection ? (
                      <TodayCard
                        bundle={bundle.data}
                        collection={collection}
                        cards={cards}
                        onDismiss={dismiss}
                        onOpenAll={openAll}
                        room={room}
                        drawer={drawer}
                      />
                    ) : loadingApp ? (
                      <TodayCardLoading cards={cards} onDismiss={dismiss} room={room} />
                    ) : null}
                  </View>
                  <View style={styles.foot} testID="home-band-gap" />
                  {/* A saved row's paper crumpling and flying into its app's name (BinFlight.tsx); takes no touches. */}
                  <BinLayer stopped={recording} />
                </Animated.View>
              </GestureDetector>
            </DrawerScrollProvider>
          </DarkInkProvider>
      </Animated.ScrollView>
    </CapTextScale>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: HOME.band },
  overscroll: { position: "absolute", left: 0, right: 0, top: -1000, height: 1000, backgroundColor: COLORS.bg },
  content: { flexGrow: 1 },
  // Fills the screen under the sheet down to the bar's top edge. The gaps above and below the switcher are fixed; the
  // foot runs from the card to the dock (rows stop HOME_BAND.aboveOrb over its top).
  band: { flexGrow: 1 },
  // The band's own dark, behind its content: raised, it covers the light sheet as a sheet of its own. It runs a screen
  // past the band's box, since the raised list reaches past the band's resting height (TodayCard's absolute list).
  bandFill: { position: "absolute", top: 0, left: 0, right: 0, backgroundColor: HOME.band },
  aboveSwitcher: { height: HOME_BAND.aboveSwitcher },
  belowSwitcher: { height: HOME_BAND.belowSwitcher },
  foot: { flexGrow: 1, flexShrink: 0, flexBasis: HOME_BAND.aboveOrb },
  notice: { paddingHorizontal: SPACE.md, paddingTop: SPACE.sm },
});
