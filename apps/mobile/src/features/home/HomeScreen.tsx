// Home, the first screen after sign-in (app/(tabs)/apps/index.tsx): one app at a time, paged through the person's
// apps in the apps grid's order. The light top sheet shows the selected app at a glance (TopSheet); the dark band
// below holds the switcher and the app's Today card (TodayCard); the floating bar sits on the band with the capture
// orb. Captures made here are drawn inside Home rather than over it: recording turns the switcher's row into
// "Listening" and the Today card into the listening card, and each capture on its way is a row at the top of Today.
// The dock's state machine, recorder and queue are the same everywhere (features/capture/Dock.tsx); Home only draws
// them, flagged by useHomeStore.focused.
//
// Swiping sideways anywhere on Home moves between apps: a pan drives `progress` (the selected index, fractional
// mid-swipe) on the UI thread and settles on the nearest app with the finger's velocity; the switcher follows it.
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { useSharedValue, withSpring } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { localToday } from "@storelah/shared/format";

import { Starters } from "@/features/apps/Starters";
import { cardAppSlug } from "@/features/capture/JobCardStack";
import { useDock } from "@/features/capture/Dock";
import { useCaptureCards } from "@/features/capture/queue";
import { useFloatingTabBarInset } from "@/features/shell/FloatingTabBar";
import { ReadOnlyNotice } from "@/features/shell/ReadOnlyNotice";
import { useAppBundle, useApps } from "@/lib/api/queries/apps";
import { useSession } from "@/lib/auth/session";
import { LINKS } from "@/lib/links";
import { useHomeRows, useHomeStore } from "@/store/home";
import { Banner } from "@/ui/Banner";
import { haptic } from "@/ui/haptics";
import { SPRING_SETTLE, SPRING_SNAP } from "@/ui/motion";
import { COLORS, DarkInkProvider, HOME, SPACE } from "@/ui/tokens";

import { AppSwitcher } from "./AppSwitcher";
import { ListenCard, ListeningHeader } from "./Listening";
import { TodayCard, TodayCardLoading } from "./TodayCard";
import { glanceComponents, homeCollection } from "./today";
import { TopSheet } from "./TopSheet";

/** A swipe this long moves one app. */
const STEP = 140;
/** Past the first or last app the pager gives a little, then stops. */
const RUBBER = 0.25;
/** How far a flick carries (ms of its velocity), up to the next app either way. */
const FLING_MS = 120;

const NO_APPS: never[] = [];
const NO_CARDS: never[] = [];

export function HomeScreen() {
  const router = useRouter();
  const tabBarInset = useFloatingTabBarInset();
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

  // The pager. Set straight away the first time the apps are known; afterwards a change from a tap (or a capture
  // landing elsewhere) springs there, while a swipe has already sent it on its way.
  const progress = useSharedValue(index);
  const start = useSharedValue(0);
  /** Where a swipe sent the pager (-1: no swipe pending): its spring is already running there. */
  const swiped = useSharedValue(-1);
  const placed = useRef(false);
  useEffect(() => {
    if (apps.length === 0) return;
    const pending = swiped.get();
    if (!placed.current) {
      placed.current = true;
      progress.set(index);
    } else if (pending === index) {
      swiped.set(-1);
    } else if (pending === -1) {
      progress.set(withSpring(index, SPRING_SETTLE));
    }
    // Otherwise a later swipe is already on its way elsewhere: its own selection follows, and its spring stays.
  }, [index, apps.length, progress, swiped]);

  const choose = useCallback(
    (i: number, silent = false) => {
      const next = apps[i];
      if (!next) return;
      if (next.slug !== app?.slug) {
        // The person picked it; Home following a capture plays only that capture's own outcome.
        if (!silent) haptic.selection();
        select(next.slug);
      } else {
        // Back on the same app: a swipe's spring is already taking it there; a tap brings it back.
        if (swiped.get() !== i) progress.set(withSpring(i, SPRING_SETTLE));
        swiped.set(-1);
      }
    },
    [apps, app?.slug, select, progress, swiped],
  );

  const last = apps.length - 1;
  const pan = Gesture.Pan()
    .enabled(!recording && apps.length > 1)
    .activeOffsetX([-16, 16])
    .failOffsetY([-12, 12])
    .onBegin(() => {
      start.set(progress.get());
    })
    .onUpdate((e) => {
      const raw = start.get() - e.translationX / STEP;
      const over = raw < 0 ? raw : raw > last ? raw - last : 0;
      progress.set(raw - over + over * RUBBER);
    })
    .onEnd((e) => {
      const velocity = -e.velocityX / STEP;
      const aim = progress.get() + (velocity * FLING_MS) / 1000;
      // One app per swipe, however far or fast: a pager, not a reel.
      const from = Math.round(start.get());
      const target = Math.min(last, Math.max(0, from - 1, Math.min(from + 1, Math.round(aim))));
      swiped.set(target);
      progress.set(withSpring(target, { ...SPRING_SNAP, velocity }));
      scheduleOnRN(choose, target);
    });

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

  const shown = useMemo(() => (bundle.data ? glanceComponents(bundle.data.components) : []), [bundle.data]);
  const collection = bundle.data ? homeCollection(bundle.data, shown) : undefined;
  const today = bundle.data?.today ?? localToday();
  const slug = app?.slug;
  const open = useCallback(() => slug && router.push(LINKS.app(slug)), [router, slug]);
  const openAll = useCallback(() => slug && router.push(LINKS.app(slug, "data")), [router, slug]);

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
  return (
    <GestureDetector gesture={pan}>
      <ScrollView
        testID="home-scroll"
        // While recording the page holds still, as the veil keeps every other page (the recording ends where it began).
        scrollEnabled={!recording}
        style={styles.screen}
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={{ paddingBottom: tabBarInset }}
        scrollIndicatorInsets={{ bottom: tabBarInset }}
        showsVerticalScrollIndicator={false}
      >
        {/* The sheet's white continues above it when the page is pulled down. */}
        <View pointerEvents="none" style={styles.overscroll} />
        <View pointerEvents={recording ? "none" : "auto"}>
          <TopSheet bundle={bundle.data} appName={app?.name ?? null} onOpen={app ? open : null} today={today}>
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
          <View style={styles.notice}>
            <ReadOnlyNotice />
          </View>
        ) : null}
        <DarkInkProvider>
          <View style={styles.band}>
            {recording ? (
              <ListeningHeader />
            ) : apps.length > 0 ? (
              <AppSwitcher apps={apps} progress={progress} selected={index} onSelect={choose} />
            ) : null}
            <View style={styles.card}>
              {recording ? (
                <ListenCard meter={meter} />
              ) : bundle.data && collection ? (
                <TodayCard
                  bundle={bundle.data}
                  collection={collection}
                  cards={cards}
                  onDismiss={dismiss}
                  onOpenAll={openAll}
                />
              ) : loadingApp ? (
                <TodayCardLoading cards={cards} onDismiss={dismiss} />
              ) : null}
            </View>
          </View>
        </DarkInkProvider>
      </ScrollView>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: HOME.band },
  overscroll: { position: "absolute", left: 0, right: 0, top: -1000, height: 1000, backgroundColor: COLORS.bg },
  band: { paddingTop: SPACE.lg - SPACE.xs },
  notice: { paddingHorizontal: SPACE.md, paddingTop: SPACE.sm },
  card: { marginTop: SPACE.sm + SPACE.xs },
});
