// One app's page (web apps/[slug]/page.tsx + AppView.tsx): the bundle from GET /api/apps/:slug, the app's palette on
// its components (the canvas stays white), the bar ("‹ Apps", the name, the Settings button) and the view itself, its
// cards stacked under the bar, in a plain ScrollView padded clear of the floating dock. While the page is focused the
// capture dock files into this app. Three views: Overview and Data, switched by the "Overview | Data" control under
// the bar, and Settings behind the bar's gear; an old link to Recordings opens the Overview.
//
// A fixed template's page (board v93) has the band instead of the bar (`TemplateBar`: back, the name, "+" for Settings,
// the page dots) and swipes sideways to the next app in the shelf's order, on the same tab (`PageSwipe`).
import { Stack, useFocusEffect, useNavigation, useRouter, type Href } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { RefreshControl, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useAnimatedReaction, useSharedValue } from "react-native-reanimated";

import { listsOf } from "@storelah/shared/templates/data-view";
import { isLayoutFixed } from "@storelah/shared/templates/spec";
import { activeTheme } from "@storelah/shared/theme/palettes";

import { useFloatingTabBarInset } from "@/features/shell/FloatingTabBar";
import { onlyLook, useHomeLooks } from "@/features/shell/home-looks";
import { useHomeShown } from "@/features/shell/home-shown";
import { ReadOnlyNotice } from "@/features/shell/ReadOnlyNotice";
import { ApiFailure } from "@/lib/api/client";
import { useAppBundle, useApps } from "@/lib/api/queries/apps";
import { qk } from "@/lib/api/queries/keys";
import { useSession } from "@/lib/auth/session";
import { LINKS } from "@/lib/links";
import { Segmented } from "@/renderer/blocks/Segmented";
import { TileRegistryContext } from "@/renderer/tile-registry";
import { WhitePageContext } from "@/renderer/tree/card";
import { TreeScrollContext } from "@/renderer/tree/scroll";
import { FlowToast } from "@/features/numbers/FlowToast";
import { resetPeriods } from "@/renderer/tree/store";
import { hideTip, TipHost } from "@/renderer/tree/Tip";
import { remeasureBinTargets } from "@/store/bin-targets";
import { useDockTarget } from "@/store/dock-target";
import { useHomeStore } from "@/store/home";
import { Banner } from "@/ui/Banner";
import { PortalScope } from "@/ui/Portal";
import { Skeleton } from "@/ui/Skeleton";
import { AppThemeProvider, COLORS, LookProvider, lookOf, RADII, SPACE, useInk } from "@/ui/tokens";

import { BarTitle, SettingsButton } from "./AppHeader";
import { ConnectSheet } from "./ConnectSheet";
import { PageSwipe } from "./PageSwipe";
import { pageOrder, swipes, swipeTarget, type PageDir } from "./pages";
import { useScrollAnchor } from "./scroll-anchor";
import { leaveHub, useSettingsHub } from "./settings-hub";
import { TemplateBar, TemplatePageHead, useTemplateBarHeight } from "./TemplateBar";
import { hasTemplateData, TemplateData } from "./TemplateData";
import { ViewBody } from "./ViewBody";

/** The phone's app page views: the Overview, Data (`data`) and Settings (`structure`, as the URL has kept it). */
export const PAGE_VIEWS = ["overview", "data", "structure"] as const;
export type PageView = (typeof PAGE_VIEWS)[number];

/**
 * `?view=` as one of the app page's views (a deep link opens on one); anything else (missing, unknown, repeated, or
 * the old `recordings`, which the phone's app page no longer has) is the overview.
 */
export function parseView(raw: string | string[] | undefined): PageView {
  return PAGE_VIEWS.find((v) => v === raw) ?? "overview";
}

/** The control under the bar: the Overview and the tables' Data (Settings is the bar's gear). */
const SWITCH = [
  { value: "overview", label: "Overview" },
  { value: "data", label: "Data" },
] as const satisfies { value: PageView; label: string }[];

const noop = () => {};

/** An app of lists (To-do), whose rows are to-dos. */
const hasLists = (config: unknown): boolean => listsOf(config).length > 0;

function Loading() {
  return (
    <View testID="app-loading" style={styles.loading}>
      <Skeleton height={44} radius={RADII.pill} />
      <Skeleton height={160} radius={RADII.lg} />
      <Skeleton height={160} radius={RADII.lg} />
    </View>
  );
}

/** Where an app page was opened, so its back goes back there (`openedFrom`). */
export type OpenedFrom = "home" | "notifications";

/**
 * Whether a screen's removal is a step back: the page's back button (`router.back`, GO_BACK), the bar's or the back
 * swipe's (native-stack's POP), not the Apps tab's POP_TO_TOP or a navigation elsewhere.
 */
export const isBack = (action: string | undefined): boolean => action === "GO_BACK" || action === "POP";

export function AppPage({
  slug,
  view,
  onView,
  f,
  onFilters,
  table,
  add = false,
  onAdded,
  onPage,
  openedFrom = "home",
}: {
  slug: string;
  view: PageView;
  onView: (view: PageView) => void;
  /** The Overview's page filters from the route (`?f=`). */
  f?: readonly string[];
  /** Replaces the route's page filters (the filter chips). */
  onFilters?: (f: string[]) => void;
  /** The table Data opens on, from the route (`?table=`). */
  table?: string;
  /** Data opens its add drawer, from the route (`?add=1`). */
  add?: boolean;
  /** That drawer closed. */
  onAdded?: () => void;
  /** Another app's page, on this tab: a swipe (with the side it came from) or a dot (none). */
  onPage?: (slug: string, dir: PageDir | null) => void;
  /**
   * Where the page was opened: Home (its posters, the Templates page, a link) or Notifications (a reminder's card), where
   * its back goes back to, on the tab and at the place it was left.
   */
  openedFrom?: OpenedFrom;
}) {
  const router = useRouter();
  const tabBarInset = useFloatingTabBarInset();
  const { state } = useSession();
  const { data: bundle, error, isPending, refetch } = useAppBundle(slug);
  const qc = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  // Pull to refresh: the bundle and everything cached under it (the Overview's data among it), and its tables' rows,
  // which Data reads and which are kept by collection, not under the app. Spinner until they land.
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    const tables = (bundle?.collections ?? []).map((c) => qc.invalidateQueries({ queryKey: qk.collectionRows(c.id) }));
    void Promise.all([qc.invalidateQueries({ queryKey: qk.app(slug) }), ...tables]).finally(() => setRefreshing(false));
  }, [qc, slug, bundle]);
  const app = bundle?.app;
  // An Overview tile in the hand (SortableBento): the page holds still under it.
  const [dragging, setDragging] = useState(false);
  useDockTarget(app?.id);
  // From the app's own colour fields, so a palette change (applied to the cached bundle at once) recolours the page
  // before the server's resolved tokens come back.
  const theme = useMemo(() => (app ? activeTheme(app) : null), [app]);
  const canEdit = state === "ready";
  const settings = view === "structure";
  const fixed = isLayoutFixed(bundle?.app.config);
  // The apps a template's page swipes between, in the shelf's order (Home's posters): its dots and its swipe. Only
  // the apps whose page has the band (a fixed template's), as the board's pages are its templates': an older custom
  // app's page has the native bar and no way on.
  const { data: list } = useApps({ enabled: fixed });
  const order = useMemo(() => pageOrder(list?.apps.filter((a) => isLayoutFixed(a.config))), [list]);
  const paging = fixed && !settings && swipes(order, slug);
  const barHeight = useTemplateBarHeight(paging);
  // The Overview opens on the card it was left on, or the one Home's sheet was showing (scroll-anchor.ts).
  const {
    registry: tiles,
    frame,
    content,
    scroll,
    onLayout: onScrollLayout,
    onContentSizeChange,
    onScrollBeginDrag,
    onScrollEnd: saveAnchor,
    toCard,
    showFoot,
    toEnd,
    showBelow,
    // To-do's page always opens at its top (`poc.html` td-open); Expenses' on the card it was left on.
  } = useScrollAnchor(slug, view === "overview" && !hasLists(bundle?.app.config), fixed ? barHeight : 0);
  const treeScroll = useMemo(() => ({ toCard, showFoot, toEnd, showBelow }), [toCard, showFoot, toEnd, showBelow]);
  // The page opens on the pay month it's in, whatever month was picked when it was last open.
  const opened = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!bundle || opened.current === slug) return;
    opened.current = slug;
    resetPeriods(slug, bundle.components);
  }, [bundle, slug]);
  const onPageTouch = useCallback(() => hideTip(slug), [slug]);
  // A tip belongs to the page it was tapped on: leaving takes it away.
  useFocusEffect(useCallback(() => () => hideTip(slug), [slug]));
  const onScrollEnd = useCallback(() => {
    remeasureBinTargets();
    saveAnchor();
  }, [saveAnchor]);
  const barTitle = useCallback(() => (app ? <BarTitle app={app} /> : null), [app]);
  // A fixed template draws the prototype's chrome and its own Settings. An app with `data` draws its own Data.
  const ownData = view === "data" && hasTemplateData(app?.config);
  const topInset = fixed ? barHeight : 0;
  const scrollY = useSharedValue(0);
  const onPageScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      scrollY.set(e.nativeEvent.contentOffset.y);
    },
    [scrollY],
  );
  const [connecting, setConnecting] = useState(false);
  // Settings is the hub: Data's "+" and pencil open it, and a save begun there comes back to that table. Leaving the page
  // ends that errand.
  const enterHub = useSettingsHub((s) => s.enter);
  const toSettings = useCallback(
    (from: string) => {
      enterHub(slug, from);
      onView("structure");
    },
    [enterHub, slug, onView],
  );
  const toData = useCallback((to: string) => router.setParams({ view: "data", table: to, add: undefined }), [router]);
  const onGear = useCallback(() => {
    leaveHub();
    onView(settings ? "overview" : "structure");
  }, [settings, onView]);
  useEffect(() => leaveHub, []);
  // The app's own look (To-do's orange header and cards), by the template it was made from. While the page is in front,
  // the paper behind the dock is the app's own, whatever Home last showed.
  const look = lookOf(app?.templateSlug);
  const ink = useInk();
  const looks = useHomeLooks();
  useFocusEffect(
    useCallback(() => {
      looks.set(onlyLook(look));
    }, [looks, look]),
  );
  // Once the page is all the way in, Home has no share of the screen, so the dock's ground is this page's white. A Home
  // under it may still report a transition it isn't in (a sign-in by link leaves two Homes in the stack, and the one
  // under says it's shown as the page comes in): while the page stands, that is put back at once. Its own going (a back
  // swipe included) starts a transition, and from then Home's own progress has the say.
  const homeShown = useHomeShown(0);
  const standing = useSharedValue(false);
  const navigation = useNavigation();
  useEffect(() => {
    const started = navigation.addListener("transitionStart" as never, () => standing.set(false));
    const ended = navigation.addListener("transitionEnd" as never, (e: { data?: { closing?: boolean } }) => {
      if (e.data?.closing) return;
      standing.set(true);
      homeShown.set(0);
    });
    const left = navigation.addListener("blur", () => standing.set(false));
    // Going back goes where the page was opened from. Opened from Home, leaving it lands on this app's poster (board
    // round 50: a page reached by a swipe goes back onto its own app), the Shelf gliding to it as it does for a capture
    // (`landOn`). Opened from Notifications, its back button or the back swipe goes back to Notifications, on the tab and
    // at the place it was left (the founder, 30 Nov), and Home is left as it was; the Apps tab, or a capture bringing
    // Home forward, still goes Home.
    const gone = navigation.addListener("beforeRemove", (e: { data?: { action?: { type?: string } } }) => {
      if (openedFrom !== "notifications") return void useHomeStore.getState().landOn(slug);
      if (isBack(e.data?.action?.type)) router.navigate(LINKS.notifications);
    });
    return () => {
      started();
      ended();
      left();
      gone();
    };
  }, [navigation, standing, homeShown, slug, openedFrom, router]);
  useAnimatedReaction(
    () => standing.get() && homeShown.get() > 0,
    (stray) => {
      if (stray) homeShown.set(0);
    },
  );
  // The page's top holds something only now and then (a notice, the loading placeholder, a failure): without any of it
  // the cards start right under the bar.
  const hasTop = state === "readOnly" || isPending || (!!error && !bundle);
  const pageHead = bundle ? (
    fixed ? (
      <TemplatePageHead view={view} onView={onView} />
    ) : (
      <Segmented options={SWITCH} value={view as "overview" | "data"} onChange={onView} testID="app-view-switch" />
    )
  ) : null;
  // Back goes Home (board round 50: "keeping the back button to go home immediately too").
  const onBack = useCallback(() => (router.canGoBack() ? router.back() : router.navigate("/apps" as Href)), [router]);
  const toPage = useCallback((to: string, dir: PageDir | null) => onPage?.(to, dir), [onPage]);
  const onSwipe = useCallback(
    (dir: PageDir) => {
      const to = swipeTarget(order, slug, dir);
      if (to) toPage(to.slug, dir);
    },
    [order, slug, toPage],
  );
  const onDot = useCallback(
    (to: string) => {
      const from = order.findIndex((a) => a.slug === slug);
      const at = order.findIndex((a) => a.slug === to);
      toPage(to, at > from ? "next" : "prev");
    },
    [order, slug, toPage],
  );
  const barRight = useCallback(
    () => <SettingsButton on={settings} onPress={() => onView(settings ? "overview" : "structure")} />,
    [settings, onView],
  );

  const screen = fixed ? (
    <Stack.Screen options={{ title: app?.name ?? "", headerShown: false }} />
  ) : (
    <Stack.Screen
      options={{
        // A page reached by a dot or a swipe takes over this screen: the band's page hid the native bar.
        headerShown: true,
        // The bar as the mock draws it: "‹ Apps" (headerBackTitle), the app's name centred, the Settings button. `title`
        // names the screen for the back menu.
        title: app?.name ?? "",
        headerTitle: barTitle,
        headerTitleAlign: "center",
        headerLargeTitleEnabled: false,
        headerShadowVisible: true,
        // A white bar with its hairline over the white page, as the mock draws it, at the top edge and scrolled: not
        // the clear bar over the navigator's grey ground, nor the system's grey material.
        headerBlurEffect: "none",
        headerStyle: { backgroundColor: COLORS.bg },
        headerLargeStyle: { backgroundColor: COLORS.bg },
        headerBackTitle: "Apps",
        headerRight: app ? barRight : undefined,
      }}
    />
  );

  const top: ReactElement = (
    <View style={styles.top}>
      <ReadOnlyNotice />
      {isPending ? <Loading /> : null}
      {/* A failed background refetch keeps the page it already has; only a page with nothing to show says so. */}
      {error && !bundle ? (
        error instanceof ApiFailure && error.status === 404 ? (
          <Banner
            tone="warn"
            testID="app-missing"
            title="This app is not here"
            message="It may have been deleted. Your other apps are on Home."
            action={{ label: "Back to Home", onPress: () => router.navigate("/apps" as Href) }}
          />
        ) : (
          <Banner
            tone="bad"
            title="This app did not load"
            message="Check your connection, then try again."
            action={{ label: "Try Again", onPress: () => void refetch() }}
          />
        )
      ) : null}
    </View>
  );

  return (
    <AppThemeProvider theme={theme}>
      <LookProvider look={look}>
        {/* The Overview tiles' menus float over the page, clear of the tab bar. */}
        <PortalScope bottomInset={tabBarInset}>
          {screen}
          <TipHost slug={slug} />
          <PageSwipe
            slug={slug}
            canNext={!!swipeTarget(order, slug, "next")}
            canPrev={!!swipeTarget(order, slug, "prev")}
            enabled={paging && !dragging}
            onSwipe={onSwipe}
          >
            <View ref={frame} collapsable={false} style={styles.frame} onTouchStart={onPageTouch}>
              {bundle && ownData ? (
                <TemplateData
                  bundle={bundle}
                  table={table}
                  add={add}
                  onAdded={onAdded ?? noop}
                  head={
                    <View style={fixed ? styles.dataHead : null}>
                      {hasTop ? top : null}
                      {pageHead}
                    </View>
                  }
                  topInset={topInset}
                  scrollY={scrollY}
                  canEdit={canEdit}
                  refreshing={refreshing}
                  onRefresh={onRefresh}
                  onSettings={toSettings}
                />
              ) : (
                /* Keyboard-aware: Data's entry forms scroll the focused field clear of the keyboard. */
                <KeyboardAwareScrollView
                  ref={scroll as never}
                  testID="app-scroll"
                  bottomOffset={SPACE.lg}
                  keyboardShouldPersistTaps="handled"
                  // A form's multiline field has no return key to close the keyboard: dragging the page does.
                  keyboardDismissMode="interactive"
                  contentInsetAdjustmentBehavior={fixed ? "never" : "automatic"}
                  contentContainerStyle={{ paddingTop: topInset, paddingBottom: tabBarInset }}
                  scrollIndicatorInsets={{ top: topInset, bottom: tabBarInset }}
                  onScroll={fixed ? onPageScroll : undefined}
                  scrollEventThrottle={fixed ? 16 : undefined}
                  scrollEnabled={!dragging}
                  onLayout={onScrollLayout}
                  onContentSizeChange={onContentSizeChange}
                  onScrollBeginDrag={onScrollBeginDrag}
                  // The header moved: a filed capture's flight aims at where it rests now; and the page keeps its place.
                  onScrollEndDrag={onScrollEnd}
                  onMomentumScrollEnd={onScrollEnd}
                  refreshControl={
                    bundle ? (
                      <RefreshControl
                        refreshing={refreshing}
                        onRefresh={onRefresh}
                        progressViewOffset={topInset}
                        // Under the band the page is white now (round 53), so the spinner is the page's ink.
                        tintColor={ink.ink3}
                      />
                    ) : undefined
                  }
                >
                  <View ref={content} collapsable={false} style={[styles.content, fixed ? styles.contentFixed : null]}>
                    {hasTop ? top : null}
                    {fixed || !settings ? pageHead : null}
                    {bundle ? (
                      <TileRegistryContext.Provider value={view === "overview" ? tiles : null}>
                        <WhitePageContext.Provider value={fixed}>
                          <TreeScrollContext.Provider value={treeScroll}>
                            <ViewBody
                              view={view}
                              bundle={bundle}
                              f={f}
                              onFilters={onFilters}
                              table={table}
                              canEdit={canEdit}
                              onDragging={setDragging}
                              onClaude={() => setConnecting(true)}
                              onData={toData}
                            />
                          </TreeScrollContext.Provider>
                        </WhitePageContext.Provider>
                      </TileRegistryContext.Provider>
                    ) : null}
                  </View>
                </KeyboardAwareScrollView>
              )}
              {fixed && app ? (
                <TemplateBar
                  slug={app.slug}
                  name={app.name}
                  settings={settings}
                  scrollY={scrollY}
                  pages={order}
                  onBack={onBack}
                  onSettings={onGear}
                  onPage={onDot}
                  openedFrom={openedFrom}
                />
              ) : null}
            </View>
          </PageSwipe>
          {connecting && app ? (
            <ConnectSheet
              name={app.name}
              changes={hasLists(app.config) ? "your to-dos" : undefined}
              canEdit={canEdit}
              onClose={() => setConnecting(false)}
            />
          ) : null}
          <FlowToast />
        </PortalScope>
      </LookProvider>
    </AppThemeProvider>
  );
}

const styles = StyleSheet.create({
  top: { gap: SPACE.lg },
  frame: { flex: 1 },
  // The cards start 12 pt under the bar, 16 pt in from the sides; the scroll view pads the end by the dock's inset.
  content: { paddingHorizontal: SPACE.md, paddingTop: SPACE.sm + SPACE.xs, gap: SPACE.md },
  // Under the band, the switch 16 down (`.abody`: 16 16 0).
  contentFixed: { paddingTop: SPACE.md },
  dataHead: { paddingTop: SPACE.md, gap: SPACE.md },
  loading: { gap: SPACE.lg },
});
