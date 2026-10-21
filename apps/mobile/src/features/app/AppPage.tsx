// One app's page (web apps/[slug]/page.tsx + AppView.tsx): the bundle from GET /api/apps/:slug, the app's palette on
// its components (the canvas stays white), the header, the view switcher and the view itself. While the page is
// focused the capture dock files into this app. Recordings is a paged feed, so it owns the scroll and takes the header
// as its list header; the other views scroll in a plain ScrollView under the same header.
import { Stack, useRouter, type Href } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState, type ReactElement } from "react";
import { RefreshControl, StyleSheet, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import type { AppViewName } from "@storelah/shared/app/views";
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
import { Skeleton } from "@/ui/Skeleton";
import { AppThemeProvider, RADII, SPACE } from "@/ui/tokens";

import { AppHeader, BarTitle, PaletteButton, useBarTitle } from "./AppHeader";
import { useScrollAnchor } from "./scroll-anchor";
import { ViewBody } from "./ViewBody";
import { ViewSwitcher } from "./ViewSwitcher";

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
  // The name comes back in the bar once the title row has scrolled under it.
  const bar = useBarTitle();
  const { measure: measureTitle, shown: titleShown } = bar;
  const name = app?.name ?? "";
  const barTitle = useCallback(() => <BarTitle name={name} shown={titleShown} />, [name, titleShown]);
  const onScrollBegin = useCallback(() => {
    // Whatever moved above the title since (a notice, a banner) is caught before the page moves.
    measureTitle();
    onScrollBeginDrag();
  }, [measureTitle, onScrollBeginDrag]);
  const onScrollEnd = useCallback(() => {
    remeasureBinTargets();
    saveAnchor();
  }, [saveAnchor]);

  const screen = (
    <Stack.Screen
      options={{
        // The app's name is the page's own title row (AppHeader), next to its description toggle; the bar shows it
        // small only once that row has scrolled under it (BarTitle). `title` names the screen for the back menu.
        title: name,
        headerTitle: barTitle,
        headerLargeTitleEnabled: false,
        headerBackTitle: "Apps",
        headerRight:
          app && canEdit
            ? () => <PaletteButton open={paletteOpen} onPress={() => setPaletteOpen((o) => !o)} />
            : undefined,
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
      {app ? (
        <AppHeader app={app} paletteOpen={paletteOpen && canEdit} titleRef={bar.titleRef} onTitleLayout={measureTitle}>
          <ViewSwitcher value={view} onChange={onView} />
        </AppHeader>
      ) : null}
    </View>
  );

  return (
    <AppThemeProvider theme={theme}>
      {/* The Overview tiles' menus float over the page, clear of the tab bar. */}
      <PortalScope bottomInset={tabBarInset}>
        {screen}
        {bundle && view === "recordings" ? (
          <LogsFeed
            app={bundle.app.id}
            bottomInset={tabBarInset}
            header={top}
            onScroll={bar.onScrollJS}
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
              onScroll={bar.onScroll}
              onScrollBeginDrag={onScrollBegin}
              // The header moved: a filed capture's flight aims at where it rests now; and the page keeps its place.
              onScrollEndDrag={onScrollEnd}
              onMomentumScrollEnd={onScrollEnd}
              refreshControl={bundle ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined}
            >
              <View ref={content} collapsable={false} style={styles.content}>
                {top}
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
  top: { gap: SPACE.lg, paddingBottom: SPACE.sm },
  frame: { flex: 1 },
  // The scroll view pads the end by the tab bar's inset.
  content: { padding: SPACE.md, paddingBottom: 0, gap: SPACE.md },
  loading: { gap: SPACE.lg },
});
