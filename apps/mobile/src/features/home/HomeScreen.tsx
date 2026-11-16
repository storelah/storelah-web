// Home, the first screen after sign-in (app/(tabs)/apps/index.tsx), built to `poc.html` homeInner: one app at a time,
// paged through the person's apps in the order the apps list keeps, after a first page, Home's apps page (what's due
// across the apps and each app as a card, ./AppsPage.tsx; Home opens on the first app, one page to its right), then one
// last "+" page whose card opens the templates gallery, where a new app starts (the owner's addition; none with no apps). The app half (TopSheet): the header, the cards on the one
// Pager (ui/Pager.tsx), the dots and "Open ›". The Entries half (TodayCard): blue paper with a torn top, the page's one
// list, which the app half scrolls with. The floating bar sits over it with the capture orb.
//
// A recording started with a tap on one of Home's app pages is drawn inside Home rather than over it: the Entries head
// turns into "Listening" and the rows into the listening card (the apps page and the "+" page veil, as every other page
// does). A capture on its way is the floating card over the page (JobCardStack); once its app is decided Home glides to
// that app under the card, coming forward first from a page pushed over it or from Notifications (follow.ts), and
// once saved the card is set down at the top of the app's list. The dock's state machine, recorder and queue are the
// same everywhere (features/capture/Dock.tsx); Home tells it which app page is in view (useHomeStore.shown).
//
// "Open ›" opens the app page: it fades in over Home as the sheet's content fades out, driven by Home's own transition
// progress, which also turns the tab bar's fade from the paper to the page in step (features/shell/home-shown.ts).
import { useFocusEffect, useNavigation, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, {
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { useReanimatedTransitionProgress } from "react-native-screens/reanimated";

import { localToday } from "@storelah/shared/format";

import { Starters } from "@/features/apps/Starters";
import { useDock } from "@/features/capture/Dock";
import { useCaptureCards } from "@/features/capture/queue";
import { lookIndexes, sharesAt, useHomeLooks } from "@/features/shell/home-looks";
import { useHomeShown } from "@/features/shell/home-shown";
import { ReadOnlyNotice } from "@/features/shell/ReadOnlyNotice";
import { useAppBundle, useApps } from "@/lib/api/queries/apps";
import { useHomeNow } from "@/lib/api/queries/home";
import { useSession } from "@/lib/auth/session";
import { LINKS } from "@/lib/links";
import { resetHome } from "@/renderer/tree/store";
import { hideTip, TipHost } from "@/renderer/tree/Tip";
import { useDockListening } from "@/store/dock";
import { useHomeRows, useHomeStore } from "@/store/home";
import { Banner } from "@/ui/Banner";
import { haptic } from "@/ui/haptics";
import { PortalScope } from "@/ui/Portal";
import { EASE_UIKIT, SHEET_FADE_MS } from "@/ui/motion";
import { CapTextScale } from "@/ui/Text";
import { APPS_PAGE_LOOK, BLUE_LOOK, COLORS, LookProvider, lookOf, PaperInkProvider, SPACE } from "@/ui/tokens";

import { BinLayer } from "./BinFlight";
import { bringHomeForward, followSlug } from "./follow";
import { ListenCard, ListeningHeader } from "./Listening";
import { TodayCard, TornTop } from "./TodayCard";
import { glanceComponents, homeCollection } from "./today";
import { TopSheet } from "./TopSheet";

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

  const { data, isError, refetch } = useApps();
  const apps = data?.apps ?? NO_APPS;
  const chosen = useHomeStore((s) => s.slug);
  const select = useHomeStore((s) => s.select);
  const selectPlus = useHomeStore((s) => s.selectPlus);
  const selectAppsPage = useHomeStore((s) => s.selectAppsPage);
  // The apps page, before the apps, and the "+" page, after them: only once they are read and there is one, so neither
  // flashes while they load. The pager's pages are the apps page (0), each app (1 … n) and the "+" page (n + 1). An app
  // no longer there (deleted) falls back to the first.
  const plus = useHomeStore((s) => s.plus) && apps.length > 0;
  const appsPage = useHomeStore((s) => s.appsPage) && apps.length > 0;
  const index = appsPage
    ? 0
    : plus
      ? apps.length + 1
      : 1 +
        Math.max(
          0,
          apps.findIndex((a) => a.slug === chosen),
        );
  const app = appsPage || plus ? null : (apps[index - 1] ?? null);
  // The apps page's read, started with Home so it's there by the time a swipe reaches it.
  const now = useHomeNow({ enabled: apps.length > 0 });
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
  // A tap on the mic on an app's page listens in its band (a hold has its drawer; the apps and "+" pages veil).
  const listening = useDockListening() === "listening" && !!app;
  // A saved capture's row is Home's only while it draws its list: under a pushed screen (or on Notifications) the
  // floating card flies into its app instead, and a hidden row must not dismiss a card that is still on its way.
  const here = useHomeRows();
  const all = useCaptureCards(queue);
  const cards = here ? all : NO_CARDS;
  const dismiss = useCallback((key: string) => queue?.dismiss(key), [queue]);

  const shown = useMemo(() => (bundle.data ? glanceComponents(bundle.data.components) : []), [bundle.data]);

  const choose = useCallback(
    (i: number, silent = false) => {
      if (apps.length === 0) return;
      if (i === 0) {
        if (appsPage) return;
        if (!silent) haptic.selection();
        selectAppsPage();
        return;
      }
      if (i === apps.length + 1) {
        if (plus) return;
        if (!silent) haptic.selection();
        selectPlus();
        return;
      }
      const next = apps[i - 1];
      if (!next || next.slug === app?.slug) return;
      // The person picked it; Home following a capture plays only that capture's own outcome.
      if (!silent) haptic.selection();
      select(next.slug);
    },
    [apps, app?.slug, plus, appsPage, select, selectPlus, selectAppsPage],
  );
  const openTemplates = useCallback(() => router.push(LINKS.templates), [router]);

  // Home follows a capture made here and now (`poc.html` v70 micGlide): once its app is decided (the card's last stage,
  // "Saving to To-do"), Home glides to that app under the floating card, which stays where it is. From a page pushed
  // over Home (an app's page) or from Notifications, Home comes forward first; under a screen over the tabs (Settings, a
  // sheet) it stays where it is. Only once saved is the card set down in the app's list (JobCardStack). Not while a new
  // recording or typed entry is under way: it follows once that is done.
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
      const at = apps.findIndex((a) => a.slug === slug);
      if (at < 0) continue;
      if (bringHomeForward(navigation as never, useHomeStore.getState().focused)) choose(at + 1, true);
    }
  }, [all, phase, apps, choose, navigation]);

  const collection = bundle.data ? homeCollection(bundle.data, shown) : undefined;
  // The "+" page has no app of its own: its date is the server's day, as the app before it read it. The apps page's is
  // its own read's.
  const before = useAppBundle(plus ? (apps.at(-1)?.slug ?? "") : "");
  const today = bundle.data?.today ?? before.data?.today ?? now.data?.day ?? localToday();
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

  // The receipt in the shown app's look: Expenses' cyan, To-do's orange (the "+" page's stays blue). Behind the list
  // each app's paper is a page of its own, as the prototype's slides each carry their paper, and the fade behind the dock
  // goes from one colour to the other with it (`poc.html` paintDock). They follow the pager's place (its `position`):
  // with the finger and its glide, and on the app picked whenever it lands or lays out again, so a keyboard under a page
  // pushed over Home can't leave them between apps; Home coming back into view puts them on the app picked too.
  // The fade is Home's to set only while Home is in view: an app page sets its own (AppPage, onlyLook), and nothing a
  // Home under it does (a sign-in by link can leave two in the stack) may change it.
  // The apps page has no receipt: the page's own white, behind it and behind the dock.
  const look = appsPage ? APPS_PAGE_LOOK : plus ? BLUE_LOOK : lookOf(app?.templateSlug);
  const position = useSharedValue(index);
  const moving = useSharedValue(false);
  const picked = useRef(index);
  // Standing still, the papers stand on the app picked: whenever it or the apps change, or Home lays out again. So no
  // Home, however many a stack holds (a sign-in by link leaves two), keeps a place the pager no longer has. A drag or a
  // glide (the pager's own effect has started it by now) has the say until it lands.
  const settle = useCallback(() => {
    if (!moving.get()) position.set(picked.current);
  }, [moving, position]);
  // The app picked, for the fade behind the dock while the pager is still.
  const pickedAt = useSharedValue(index);
  const inView = useSharedValue(false);
  const looks = useHomeLooks();
  const pageLooks = useMemo(
    () => (apps.length ? [APPS_PAGE_LOOK, ...apps.map((a) => lookOf(a.templateSlug)), BLUE_LOOK] : []),
    [apps],
  );
  const lookAt = useMemo(() => lookIndexes(pageLooks), [pageLooks]);
  useEffect(() => {
    picked.current = index;
    pickedAt.set(index);
    settle();
  }, [index, pageLooks, settle, pickedAt]);
  // Each time the pager comes to rest, and each time Home comes back, the strip is drawn afresh (its key).
  const [drawn, redraw] = useState(0);
  const bump = useCallback(() => redraw((n) => n + 1), []);
  useAnimatedReaction(
    () => moving.get(),
    (now, was) => {
      if (was && !now) scheduleOnRN(bump);
    },
  );
  useFocusEffect(bump);
  useFocusEffect(
    useCallback(() => {
      position.set(picked.current);
      looks.set(sharesAt(picked.current, lookAt));
      inView.set(true);
      return () => inView.set(false);
    }, [position, looks, lookAt, inView]),
  );
  useAnimatedReaction(
    () => (inView.get() ? sharesAt(moving.get() ? position.get() : pickedAt.get(), lookAt) : null),
    (shares) => {
      if (shares) looks.set(shares);
    },
    [lookAt],
  );
  const { width } = useWindowDimensions();
  const slide = useAnimatedStyle(() => {
    // The pager's place while it moves (a glide's first frame comes before it says so, so until the place reaches the
    // app), else the app picked itself. After a sign-in by link a view's animated style can stop reaching it, standing
    // where it was first drawn while every value says otherwise (the dock's papers did the same): the strip is drawn
    // afresh each time the pager comes to rest and Home comes back (its key), so it starts where it should stand.
    const at = moving.get() || Math.abs(position.get() - index) > 0.001 ? position.get() : index;
    return { transform: [{ translateX: -at * width }] };
  }, [index, width]);

  const noApps = data != null && apps.length === 0;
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
          style={[styles.screen, { backgroundColor: look.paper }]}
          onTouchStart={onTouch}
          onLayout={settle}
          testID="home-screen"
        >
          {pageLooks.length > 1 ? (
            <Animated.View
              key={drawn}
              pointerEvents="none"
              style={[styles.papers, { width: width * pageLooks.length }, slide]}
            >
              {pageLooks.map((l, i) => (
                <View key={i} style={{ width, backgroundColor: l.paper }} />
              ))}
            </Animated.View>
          ) : null}
          <PortalScope>
            {tipSlug ? <TipHost slug={tipSlug} /> : null}
            <TodayCard
              bundle={bundle.data}
              collection={collection}
              pending={loadingApp}
              cards={cards}
              onDismiss={dismiss}
              onOpenAll={openAll}
              blank={plus || appsPage}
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
                    <TopSheet
                      apps={apps}
                      index={index}
                      onSelect={choose}
                      onOpen={app ? open : null}
                      onNew={openTemplates}
                      today={today}
                      leave={leave}
                      position={position}
                      moving={moving}
                    >
                      {/* A failed refetch over cached data keeps the data (the list does the same); only nothing at all is a failure. */}
                      {isError && !data ? (
                        <Banner
                          tone="bad"
                          title="Your apps did not load"
                          message="Check your connection, then try again."
                          action={{ label: "Try Again", onPress: () => void refetch() }}
                        />
                      ) : noApps ? (
                        <Starters />
                      ) : undefined}
                    </TopSheet>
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
            {/* The status bar's strip stays white as the page scrolls under it (`poc.html` .sb-solid). */}
            <View pointerEvents="none" style={[styles.statusBar, { height: insets.top }]} testID="home-status-bar" />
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
  statusBar: { position: "absolute", left: 0, right: 0, top: 0, backgroundColor: COLORS.bg },
  // Each page's paper, side by side, sliding with the pager.
  papers: { position: "absolute", left: 0, top: 0, bottom: 0, flexDirection: "row" },
  notice: { paddingHorizontal: SPACE.md, paddingTop: SPACE.sm },
});
