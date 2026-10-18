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
import { identityHref } from "@/features/structure/IdentityEditor";
import { useFloatingTabBarInset } from "@/features/shell/FloatingTabBar";
import { ReadOnlyNotice } from "@/features/shell/ReadOnlyNotice";
import { ApiFailure } from "@/lib/api/client";
import { useAppBundle } from "@/lib/api/queries/apps";
import { qk } from "@/lib/api/queries/keys";
import { useSession } from "@/lib/auth/session";
import { remeasureBinTargets } from "@/store/bin-targets";
import { useDockTarget } from "@/store/dock-target";
import { Banner } from "@/ui/Banner";
import { PortalScope } from "@/ui/Portal";
import { Skeleton } from "@/ui/Skeleton";
import { AppThemeProvider, RADII, SPACE } from "@/ui/tokens";

import { AppHeader, PaletteButton } from "./AppHeader";
import { ViewBody } from "./ViewBody";
import { ViewSwitcher } from "./ViewSwitcher";

function Loading() {
  return (
    <View testID="app-loading" style={styles.loading}>
      <Skeleton width={52} height={52} radius={RADII.md} />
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
}: {
  slug: string;
  view: AppViewName;
  onView: (view: AppViewName) => void;
  /** The Overview's page filters from the route (`?f=`). */
  f?: readonly string[];
  /** Replaces the route's page filters (the filter chips). */
  onFilters?: (f: string[]) => void;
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

  const screen = (
    <Stack.Screen
      options={{
        title: app?.name ?? "",
        headerLargeTitleEnabled: true,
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
            message="It may have been deleted. Your other apps are on the Apps tab."
            action={{ label: "Back to Apps", onPress: () => router.navigate("/apps" as Href) }}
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
        <>
          <AppHeader
            app={app}
            paletteOpen={paletteOpen && canEdit}
            onEditIdentity={canEdit ? () => router.push(identityHref(app.slug)) : undefined}
          />
          <ViewSwitcher value={view} onChange={onView} />
        </>
      ) : null}
    </View>
  );

  return (
    <AppThemeProvider theme={theme}>
      {/* The Overview tiles' menus float over the page, clear of the tab bar. */}
      <PortalScope bottomInset={tabBarInset}>
        {screen}
        {bundle && view === "recordings" ? (
          <LogsFeed app={bundle.app.id} bottomInset={tabBarInset} header={top} onScrollEnd={remeasureBinTargets} />
        ) : (
          // Keyboard-aware: My data's entry forms scroll the focused field clear of the keyboard.
          <KeyboardAwareScrollView
            testID="app-scroll"
            bottomOffset={SPACE.lg}
            keyboardShouldPersistTaps="handled"
            // A form's multiline field has no return key to close the keyboard: dragging the page does.
            keyboardDismissMode="interactive"
            contentInsetAdjustmentBehavior="automatic"
            contentContainerStyle={[styles.content, { paddingBottom: tabBarInset }]}
            scrollIndicatorInsets={{ bottom: tabBarInset }}
            scrollEnabled={!dragging}
            // The header's icon moved: a filed capture's flight aims at where it rests now.
            onScrollEndDrag={remeasureBinTargets}
            onMomentumScrollEnd={remeasureBinTargets}
            refreshControl={bundle ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined}
          >
            {top}
            {bundle && view !== "recordings" ? (
              <ViewBody
                view={view}
                bundle={bundle}
                f={f}
                onFilters={onFilters}
                canEdit={canEdit}
                onDragging={setDragging}
              />
            ) : null}
          </KeyboardAwareScrollView>
        )}
      </PortalScope>
    </AppThemeProvider>
  );
}

const styles = StyleSheet.create({
  top: { gap: SPACE.lg, paddingBottom: SPACE.sm },
  content: { padding: SPACE.md, gap: SPACE.md },
  loading: { gap: SPACE.lg },
});
