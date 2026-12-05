// Home, the first screen after sign-in (app/(tabs)/apps/index.tsx), built to `poc.html` homeInner (round 46). Home opens
// on the Shelf (./AppsPage.tsx): one white page with the wordmark and the profile button, the reminders line, a poster per app, the
// shelf's dots and Recently added. A poster opens its app's page (a route). One app's Home page can still be shown in
// Home's place, one app at a time, though nothing reaches it now (no tap since v88; since v92 a capture decided for an
// app lands on the Shelf, below; only tests call the store's `select`). Its app half (TopSheet: a back button and the
// app's name, its cards and "Open") sits over its Entries half (TodayCard: its
// paper with a torn top, the page's one list, which the app half scrolls with). The back button, the dock's Home and
// Android's back return to the Shelf. There is no sideways pager between apps: a shelf inside a pager would fight the finger. The
// floating bar sits over either with the capture orb.
//
// A recording started with a tap on an app's Home page is drawn inside it rather than over it: the Entries head turns
// into "Listening" and the rows into the listening card (the Shelf veils, as every other page does). A capture on its
// way is the floating card over the page (JobCardStack); once its app is decided Home comes forward to the Shelf (board
// v92, round 69: "going to the app's data section is the wrong UX"), from a page pushed over it or from Notifications
// too (follow.ts), scrolled to its top, and the shelf glides to the app's poster; once saved the entry's chip is tossed
// into the poster (DropChip.tsx) and its row leads Recently added.
// The dock's state machine, recorder and queue are the same everywhere (features/capture/Dock.tsx); Home tells it
// which app's page is in view (useHomeStore.shown).
//
// "Open ›" on an app's Home page opens the app page: it fades in over Home as the sheet's content fades out, driven by
// Home's own transition progress, which also turns the tab bar's fade from the paper to the page in step
// (features/shell/home-shown.ts).
import { useQueryClient } from "@tanstack/react-query";
import { useFocusEffect, useNavigation, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AppState,
  BackHandler,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import Animated, {
  FadeIn,
  SlideInRight,
  useAnimatedReaction,
  useReducedMotion,
  useDerivedValue,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useReanimatedTransitionProgress } from "react-native-screens/reanimated";

import { usePreviewOwnsVoice } from "@/features/capture/aimed-previews";
import { useDock } from "@/features/capture/Dock";
import { useCaptureCards } from "@/features/capture/queue";
import { FlowToast } from "@/features/numbers/FlowToast";
import { lookIndexes, sharesAt, useHomeLooks } from "@/features/shell/home-looks";
import { useHomeShown } from "@/features/shell/home-shown";
import { ReadOnlyNotice } from "@/features/shell/ReadOnlyNotice";
import { useAppBundle, useApps } from "@/lib/api/queries/apps";
import { useHomeNow } from "@/lib/api/queries/home";
import { qk } from "@/lib/api/queries/keys";
import { useSession } from "@/lib/auth/session";
import { LINKS } from "@/lib/links";
import { resetHome } from "@/renderer/tree/store";
import { hideTip, TipHost } from "@/renderer/tree/Tip";
import { useDockListening } from "@/store/dock";
import { useHomeRows, useHomeStore } from "@/store/home";
import { haptic } from "@/ui/haptics";
import { PortalScope } from "@/ui/Portal";
import { EASE_PAGER, EASE_UIKIT, SHEET_FADE_MS } from "@/ui/motion";
import { CapTextScale } from "@/ui/Text";
import { APPS_PAGE_LOOK, COLORS, LookProvider, lookOf, PaperInkProvider, SPACE, useShelfInk } from "@/ui/tokens";

import { AppsPage } from "./AppsPage";
import { BinLayer } from "./BinFlight";
import { bringHomeForward, followSlug } from "./follow";
import { ListenCard, ListeningHeader } from "./Listening";
import { TodayCard, TornTop } from "./TodayCard";
import { homeCards, homeCollection } from "./today";
import { TopSheet } from "./TopSheet";

const NO_APPS: never[] = [];
const NO_CARDS: never[] = [];
/** The Shelf's foot (`.shf-rc`): the last row clears the dock. */
export const SHELF_FOOT = 112;
/** How near the Shelf's end counts as its end in view (`poc.html` recentMore's 80 px root margin). */
export const SHELF_END_SLACK = 80;
/** An app's Home page comes in from the right over the Shelf, as a pushed page does; the Shelf fades back in. */
const PAGE_IN = SlideInRight.duration(320).easing(EASE_PAGER);
const SHELF_IN = FadeIn.duration(200);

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

/**
 * Pull to refresh on the Shelf (board v120, round 93): every read Home draws from, the apps and their bundles and money
 * facts (`apps`), the reminders and figures (`home`) and Recently added's rows (`collections`), read again; only the
 * reads on screen go out, the rest are marked old. The spinner holds until they land.
 */
function useHomeRefresh() {
  const client = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    const keys = [qk.apps, qk.homeNow, qk.collections];
    void Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey }))).finally(() =>
      setRefreshing(false),
    );
  }, [client]);
  return { refreshing, onRefresh };
}

type Comp = NonNullable<ReturnType<typeof useAppBundle>["data"]>["components"][number];

/**
 * Home's own copy of the shown app's card state back to its defaults (store.ts resetHome) whenever Home comes back into
 * view or the app comes back from the background: To-do's week reopens on this week with today picked, as the app page
 * reopens on the pay month it's in.
 */
function useResetOnReturn(slug: string, components: readonly Comp[] | undefined) {
  const latest = useRef(components);
  useEffect(() => {
    latest.current = components;
  }, [components]);
  useFocusEffect(
    useCallback(() => {
      const reset = () => {
        if (slug && latest.current) resetHome(slug, latest.current);
      };
      reset();
      // Back from the background only: Control Center or a system alert (`inactive`) leaves Home as it was.
      let was = AppState.currentState;
      const sub = AppState.addEventListener("change", (state) => {
        if (state === "active" && was === "background") reset();
        was = state;
      });
      return () => sub.remove();
    }, [slug]),
  );
}

export function HomeScreen() {
  const router = useRouter();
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

  // The apps' read failing with none kept is the Shelf's to say (AppsPage): an app's page is drawn only from apps read.
  const apps = useApps().data?.apps ?? NO_APPS;
  const chosen = useHomeStore((s) => s.slug);
  const landOn = useHomeStore((s) => s.landOn);
  const selectAppsPage = useHomeStore((s) => s.selectAppsPage);
  // Home is on the Shelf, where it opens, or on one app's Home page (the store's `select`). An app no longer there
  // (deleted) falls back to the first; with no apps (none yet, or still being read) there is only the Shelf.
  const onShelf = useHomeStore((s) => s.appsPage);
  // The Shelf scrolled to its end: Recently added shows six more, once each time the end comes into view.
  const [shelfEnd, setShelfEnd] = useState(0);
  const atEnd = useRef(false);
  const refresh = useHomeRefresh();
  const onShelfScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    const end = contentOffset.y + layoutMeasurement.height >= contentSize.height - SHELF_END_SLACK;
    if (end && !atEnd.current) setShelfEnd((n) => n + 1);
    atEnd.current = end;
  }, []);
  const at = onShelf
    ? -1
    : Math.max(
        apps.length ? 0 : -1,
        apps.findIndex((a) => a.slug === chosen),
      );
  const app = at < 0 ? null : (apps[at] ?? null);
  const appsPage = !app;
  // The page in the looks' order: the Shelf (0), then each app (1 … n).
  const index = at + 1;
  // The Shelf's read, started with Home whichever page it is on.
  useHomeNow({ enabled: apps.length > 0 });
  const bundle = useAppBundle(app?.slug ?? "");
  useResetOnReturn(app?.slug ?? "", bundle.data?.components);
  const tipSlug = app?.slug ?? "";
  // A tap's detail shows over Home and goes with the next touch, or on leaving: it isn't left for the app's page.
  useFocusEffect(
    useCallback(() => {
      if (tipSlug) return () => hideTip(tipSlug);
    }, [tipSlug]),
  );
  const onTouch = useCallback(() => {
    if (tipSlug) hideTip(tipSlug);
  }, [tipSlug]);

  const { phase, queue, meter } = useDock();
  const recording = phase === "recording";
  // A tap on the mic on an app's page listens in its band (a hold has its drawer; the Shelf veils), unless it records a
  // change from a preview open over the page, which draws its voice over that preview (aimed-previews.ts).
  const previewVoice = usePreviewOwnsVoice();
  const listening = useDockListening() === "listening" && !!app && !previewVoice;
  // A saved capture's row is Home's only while it draws its list: under a pushed screen (or on Notifications) the
  // floating card flies into its app instead, and a row already set down goes, taking its card (TodayCard's JobRow).
  const here = useHomeRows();
  const all = useCaptureCards(queue);
  const cards = here ? all : NO_CARDS;
  const dismiss = useCallback((key: string) => queue?.dismiss(key), [queue]);

  const shown = useMemo(() => (bundle.data ? homeCards(bundle.data) : []), [bundle.data]);

  // Home follows a capture made here and now (board v92 micGlide): once its app is decided (the card's last stage,
  // "Saving to To-do"), Home comes to the Shelf under the floating card, which stays where it is, scrolled to its top,
  // and the shelf glides to the app's poster. From a page pushed over Home (an app's page) or from Notifications, Home
  // comes forward first; under a screen over the tabs (Settings, a sheet) it stays where it is. Only once saved is the
  // entry's chip tossed into the poster (JobCardStack). Not while a new recording or typed entry is under way: it
  // follows once that is done.
  const navigation = useNavigation();
  const followed = useRef(new Set<string>());
  // Captures made from Home's first showing on; none before (one reported later, or sent late from the outbox).
  const since = useRef<number | null>(null);
  useEffect(() => {
    since.current ??= Date.now();
    if (phase !== "idle") return;
    for (const card of all) {
      if (followed.current.has(card.key)) continue;
      const slug = followSlug(card, since.current, Date.now());
      if (!slug) continue;
      followed.current.add(card.key);
      if (!apps.some((a) => a.slug === slug)) continue;
      // Home following a capture plays only that capture's own outcome: no tap of its own.
      if (bringHomeForward(navigation, useHomeStore.getState().focused)) landOn(slug);
    }
  }, [all, phase, apps, landOn, navigation]);
  // The glide: the Shelf to its top.
  const shelfScroll = useRef<ScrollView>(null);
  const reduced = useReducedMotion();
  const glide = useHomeStore((s) => s.glide);
  const glided = useRef(glide?.seq ?? 0);
  useEffect(() => {
    if (!glide || glide.seq === glided.current) return;
    glided.current = glide.seq;
    shelfScroll.current?.scrollTo({ y: 0, animated: !reduced });
  }, [glide, reduced]);

  const collection = bundle.data ? homeCollection(bundle.data, shown) : undefined;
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

  // The receipt in the shown app's look: Expenses' cyan, To-do's orange; the Shelf has none, only the page's own white.
  // The fade behind the dock is in the same look (`poc.html` paintDock), set whenever the page changes and each time
  // Home comes back into view. It is Home's to set only while Home is in view: an app page sets its own (AppPage,
  // onlyLook), and nothing a Home under it does (a sign-in by link can leave two in the stack) may change it.
  const look = appsPage ? APPS_PAGE_LOOK : lookOf(app?.templateSlug);
  const looks = useHomeLooks();
  const pageLooks = useMemo(() => [APPS_PAGE_LOOK, ...apps.map((a) => lookOf(a.templateSlug))], [apps]);
  const lookAt = useMemo(() => lookIndexes(pageLooks), [pageLooks]);
  useFocusEffect(
    useCallback(() => {
      looks.set(sharesAt(index, lookAt));
    }, [looks, index, lookAt]),
  );
  // Android's back, on an app's Home page: back to the Shelf, as the page's own back button.
  useFocusEffect(
    useCallback(() => {
      if (appsPage) return;
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        selectAppsPage();
        return true;
      });
      return () => sub.remove();
    }, [appsPage, selectAppsPage]),
  );
  const back = useCallback(() => {
    haptic.selection();
    selectAppsPage();
  }, [selectAppsPage]);
  const shelf = useShelfInk();

  // The list takes a saved capture's row (while the app's bundle comes too); while it cannot (no apps, the app failed or
  // has no table), the floating card flies into its app instead. Recording does not change it.
  const loadingApp = !!app && bundle.isPending;
  const inline = (!!bundle.data && !!collection) || loadingApp;
  const setInline = useHomeStore((s) => s.setInline);
  useEffect(() => {
    setInline(inline);
  }, [inline, setInline]);
  // Which app's page is in view: a tap on the mic listens in its band, and its saved captures are set down in its list.
  const setShown = useHomeStore((s) => s.setShown);
  const shownSlug = app?.slug ?? null;
  useEffect(() => {
    setShown(shownSlug);
  }, [shownSlug, setShown]);
  // Home's words grow with Dynamic Type only to TEXT_SCALE_CAP, as the app page's headers do. The lists keep the full range.
  return (
    <CapTextScale>
      <LookProvider look={look}>
        <View
          style={[styles.screen, { backgroundColor: appsPage ? shelf.page : look.paper }]}
          onTouchStart={onTouch}
          testID="home-screen"
        >
          <PortalScope>
            {tipSlug ? <TipHost slug={tipSlug} /> : null}
            {appsPage ? (
              <Animated.View key="shelf" entering={SHELF_IN} style={styles.page}>
                {/* The Shelf scrolls from under the status bar's strip, not behind it: iOS draws a pull's spinner at
                    the scroll view's top and didn't move it down by progressViewOffset, so from behind the strip it
                    never showed (round 93's simulator check). AppsPage keeps the status bar's height over its head;
                    that much of it sits above the scroll view's top, so the page rests where it did. */}
                <ScrollView
                  ref={shelfScroll}
                  style={{ marginTop: insets.top }}
                  showsVerticalScrollIndicator={false}
                  contentInsetAdjustmentBehavior="never"
                  contentContainerStyle={styles.shelf}
                  onScroll={onShelfScroll}
                  scrollEventThrottle={64}
                  // The system's own spinner and its haptic: no tint or title (RN #43388), as on every page.
                  refreshControl={<RefreshControl refreshing={refresh.refreshing} onRefresh={refresh.onRefresh} />}
                  testID="home-shelf-page"
                >
                  <View style={{ marginTop: -insets.top }} testID="home-shelf-content">
                    <AppsPage endSeq={shelfEnd} />
                  </View>
                </ScrollView>
                {/* What is said on the Shelf (the upgrade sheet's "Upgrades open soon", a sheet closed unsaved), over
                    the dock as on every page: an app's page has TodayCard's. */}
                <FlowToast />
              </Animated.View>
            ) : (
              <Animated.View key={app.slug} entering={PAGE_IN} style={styles.page}>
                <TodayCard
                  bundle={bundle.data}
                  collection={collection}
                  pending={loadingApp}
                  cards={cards}
                  onDismiss={dismiss}
                  onOpenAll={openAll}
                  listening={
                    listening ? (
                      <>
                        <ListeningHeader />
                        <ListenCard meter={meter} />
                      </>
                    ) : null
                  }
                  header={
                    <>
                      <View pointerEvents={recording ? "none" : "auto"}>
                        <TopSheet app={app} onBack={back} onOpen={open} leave={leave} />
                      </View>
                      <TornTop cut />
                      {session === "readOnly" ? (
                        <PaperInkProvider>
                          <View style={styles.notice}>
                            <ReadOnlyNotice />
                          </View>
                        </PaperInkProvider>
                      ) : null}
                    </>
                  }
                />
              </Animated.View>
            )}
            {/* The status bar's strip stays solid as the page scrolls under it (`poc.html` .sb-solid): the page's white. */}
            <View
              pointerEvents="none"
              style={[styles.statusBar, { height: insets.top, backgroundColor: shelf.page }]}
              testID="home-status-bar"
            />
            {/* A saved row's paper crumpling and flying into its app's name (BinFlight.tsx); takes no touches. */}
            <BinLayer stopped={recording} />
          </PortalScope>
        </View>
      </LookProvider>
    </CapTextScale>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.paper },
  page: { flex: 1 },
  // `.shf-rc`: the Shelf's foot clears the dock.
  shelf: { paddingBottom: SHELF_FOOT },
  statusBar: { position: "absolute", left: 0, right: 0, top: 0 },
  notice: { paddingHorizontal: SPACE.md, paddingTop: SPACE.sm },
});
