// One app's page (web apps/[slug]/page.tsx + AppView.tsx): the bundle from GET /api/apps/:slug, the app's palette on
// its components (the canvas stays white), the bar ("‹ Apps", the name, the palette button whose menu switches views)
// and the view itself, its cards stacked under the bar. While the page is focused the capture dock files into this
// app. Recordings is a paged feed, so it owns the scroll and takes the page's top as its list header; the other views
// scroll in a plain ScrollView, padded clear of the floating dock.
import { Stack, useRouter, type Href } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState, type ReactElement } from "react";
import { RefreshControl, StyleSheet, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { APP_VIEWS, type AppViewName } from "@storelah/shared/app/views";
import { activeTheme } from "@storelah/shared/theme/palettes";

import { LogsFeed } from "@/features/logs/LogsFeed";
import { useFloatingTabBarInset } from "@/features/shell/FloatingTabBar";
import { ReadOnlyNotice } from "@/features/shell/ReadOnlyNotice";
import { ApiFailure } from "@/lib/api/client";
import { useAppBundle } from "@/lib/api/queries/apps";
import { qk } from "@/lib/api/queries/keys";
import { useSession } from "@/lib/auth/session";
import { TileRegistryContext } from "@/renderer/tile-registry";
import { remeasureBinTargets } from "@/store/bin-targets";
import { useDockTarget } from "@/store/dock-target";
import { Banner } from "@/ui/Banner";
import { PortalScope } from "@/ui/Portal";
import type { WindowRect } from "@/ui/Menu";
import { Skeleton } from "@/ui/Skeleton";
import { AppThemeProvider, COLORS, RADII, SPACE } from "@/ui/tokens";

import { AppHeader, AppMenu, BarTitle, MenuButton } from "./AppHeader";
import { useScrollAnchor } from "./scroll-anchor";
import { ViewBody } from "./ViewBody";

/**
 * `?view=` as one of the app page's views (Overview, My data, Recordings, Settings: the bar's menu switches them, and
 * a deep link opens on one); anything else (missing, unknown, repeated) is the overview, as on the web.
 */
export function parseView(raw: string | string[] | undefined): AppViewName {
  return APP_VIEWS.find((v) => v === raw) ?? "overview";
}

function Loading() {
  return (
    <View testID="app-loading" style={styles.loading}>
      <Skeleton height={44} radius={RADII.pill} />
      <Skeleton height={160} radius={RADII.lg} />
      <Skeleton height={160} radius={RADII.lg} />
    </View>
  );
}

export function AppPage({
  slug,
  view,
  onView,
  f,
  onFilters,
  table,
}: {
  slug: string;
  view: AppViewName;
  onView: (view: AppViewName) => void;
  /** The Overview's page filters from the route (`?f=`). */
  f?: readonly string[];
  /** Replaces the route's page filters (the filter chips). */
  onFilters?: (f: string[]) => void;
  /** The table My data opens on, from the route (`?table=`). */
  table?: string;
}) {
  const router = useRouter();
  const tabBarInset = useFloatingTabBarInset();
  const { state } = useSession();
  const { data: bundle, error, isPending, refetch } = useAppBundle(slug);
  const qc = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  // Pull to refresh: the bundle and everything cached under it (the Overview's data among it), spinner until both land.
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void qc.invalidateQueries({ queryKey: qk.app(slug) }).finally(() => setRefreshing(false));
  }, [qc, slug]);
  const app = bundle?.app;
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [about, setAbout] = useState(false);
  // Where the bar's palette button is while its menu is open (the menu opens beside it), else null.
  const [menuAt, setMenuAt] = useState<WindowRect | null>(null);
  // An Overview tile in the hand (SortableBento): the page holds still under it.
  const [dragging, setDragging] = useState(false);
  useDockTarget(app?.id);
  // From the app's own colour fields, so a palette change (applied to the cached bundle at once) recolours the page
  // before the server's resolved tokens come back.
  const theme = useMemo(() => (app ? activeTheme(app) : null), [app]);
  const canEdit = state === "ready";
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
  } = useScrollAnchor(slug, view === "overview");
  const onScrollEnd = useCallback(() => {
    remeasureBinTargets();
    saveAnchor();
  }, [saveAnchor]);
  const menuOpen = menuAt != null;
  const barTitle = useCallback(() => (app ? <BarTitle app={app} /> : null), [app]);
  const barRight = useCallback(() => <MenuButton open={menuOpen} onOpen={setMenuAt} />, [menuOpen]);

  const screen = (
    <Stack.Screen
      options={{
        // The bar as the mock draws it: "‹ Apps" (headerBackTitle), the app's name centred, the palette button. `title`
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

  // The page's top holds something only now and then (a notice, the loading placeholder, a failure, the description,
  // the colour settings): without any of it the cards start right under the bar.
  const hasTop =
    state === "readOnly" ||
    isPending ||
    (!!error && !bundle) ||
    (!!app && ((about && !!app.description.trim()) || (paletteOpen && canEdit)));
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
      {app ? <AppHeader app={app} about={about} paletteOpen={paletteOpen && canEdit} /> : null}
    </View>
  );

  return (
    <AppThemeProvider theme={theme}>
      {/* The Overview tiles' menus float over the page, clear of the tab bar. */}
      <PortalScope bottomInset={tabBarInset}>
        {screen}
        {app && menuAt ? (
          <AppMenu
            app={app}
            at={menuAt}
            view={view}
            onView={onView}
            onColour={canEdit ? () => setPaletteOpen((o) => !o) : undefined}
            onAbout={app.description.trim() ? () => setAbout((o) => !o) : undefined}
            onClose={() => setMenuAt(null)}
          />
        ) : null}
        {bundle && view === "recordings" ? (
          <LogsFeed
            app={bundle.app.id}
            bottomInset={tabBarInset}
            header={hasTop ? top : undefined}
            onScrollEnd={remeasureBinTargets}
          />
        ) : (
          <View ref={frame} collapsable={false} style={styles.frame}>
            {/* Keyboard-aware: My data's entry forms scroll the focused field clear of the keyboard. */}
            <KeyboardAwareScrollView
              ref={scroll as never}
              testID="app-scroll"
              bottomOffset={SPACE.lg}
              keyboardShouldPersistTaps="handled"
              // A form's multiline field has no return key to close the keyboard: dragging the page does.
              keyboardDismissMode="interactive"
              contentInsetAdjustmentBehavior="automatic"
              contentContainerStyle={{ paddingBottom: tabBarInset }}
              scrollIndicatorInsets={{ bottom: tabBarInset }}
              scrollEnabled={!dragging}
              onLayout={onScrollLayout}
              onContentSizeChange={onContentSizeChange}
              onScrollBeginDrag={onScrollBeginDrag}
              // The header moved: a filed capture's flight aims at where it rests now; and the page keeps its place.
              onScrollEndDrag={onScrollEnd}
              onMomentumScrollEnd={onScrollEnd}
              refreshControl={bundle ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined}
            >
              <View ref={content} collapsable={false} style={styles.content}>
                {hasTop ? top : null}
                {bundle && view !== "recordings" ? (
                  <TileRegistryContext.Provider value={view === "overview" ? tiles : null}>
                    <ViewBody
                      view={view}
                      bundle={bundle}
                      f={f}
                      onFilters={onFilters}
                      table={table}
                      canEdit={canEdit}
                      onDragging={setDragging}
                    />
                  </TileRegistryContext.Provider>
                ) : null}
              </View>
            </KeyboardAwareScrollView>
          </View>
        )}
      </PortalScope>
    </AppThemeProvider>
  );
}

const styles = StyleSheet.create({
  top: { gap: SPACE.lg },
  frame: { flex: 1 },
  // The cards start 12 pt under the bar, 16 pt in from the sides; the scroll view pads the end by the dock's inset.
  content: { paddingHorizontal: SPACE.md, paddingTop: SPACE.sm + SPACE.xs, gap: SPACE.md },
  loading: { gap: SPACE.lg },
});
