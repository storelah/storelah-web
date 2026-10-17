import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppsGrid } from "@/features/apps/AppsGrid";
import { EditModeTrash, TRASH_BAR_HEIGHT } from "@/features/apps/EditModeTrash";
import { useEditMode } from "@/features/apps/useEditMode";
import { Starters } from "@/features/apps/Starters";
import { useFloatingTabBarInset } from "@/features/shell/FloatingTabBar";
import { ReadOnlyNotice } from "@/features/shell/ReadOnlyNotice";
import { useApps, useRefreshApps } from "@/lib/api/queries/apps";
import { useSession } from "@/lib/auth/session";
import { remeasureBinTargets } from "@/store/bin-targets";
import { Banner } from "@/ui/Banner";
import { PortalScope } from "@/ui/Portal";
import { Skeleton } from "@/ui/Skeleton";
import { RADII, SPACE } from "@/ui/tokens";

function Loading() {
  return (
    <View testID="apps-loading" style={styles.loading}>
      {[0, 1].map((r) => (
        <View key={r} style={styles.loadingRow}>
          <Skeleton height={140} radius={RADII.md} style={styles.loadingCard} />
          <Skeleton height={140} radius={RADII.md} style={styles.loadingCard} />
        </View>
      ))}
    </View>
  );
}

const NO_APPS: never[] = [];

export default function AppsScreen() {
  const tabBarInset = useFloatingTabBarInset();
  const { bottom } = useSafeAreaInsets();
  const { state: session } = useSession();
  const { data, isPending, isError, refetch } = useApps();
  const { refreshing, refresh } = useRefreshApps();
  const apps = data?.apps ?? NO_APPS;
  const edit = useEditMode(apps);
  const { editing, dragging, overTrash, confirm, failed, menu } = edit.state;
  const { closeMenu, done } = edit.actions;
  // While the grid is in edit mode the trash bar sits where the tab bar was: the last row scrolls clear of it.
  const inset = editing ? TRASH_BAR_HEIGHT + bottom + SPACE.md : tabBarInset;
  return (
    // No wrapper view (PortalScope adds none): the ScrollView stays the screen's first view, so the large title
    // collapses with it. The scope's layer holds a held card's menu, over the grid and clear of the trash bar.
    <PortalScope bottomInset={inset}>
      <ScrollView
        testID="apps-scroll"
        contentInsetAdjustmentBehavior="automatic"
        // In edit mode the content fills the screen, so a tap on empty space below the grid ends it too.
        contentContainerStyle={[styles.content, editing && styles.fill, { paddingBottom: inset }]}
        scrollIndicatorInsets={{ bottom: inset }}
        // A card in the hand moves; the grid under it stays put.
        scrollEnabled={!dragging}
        // The menu floats over the screen, not with the grid: scrolling closes it.
        onScrollBeginDrag={menu ? closeMenu : undefined}
        // The cards moved: a filed capture's flight aims at where they rest now.
        onScrollEndDrag={remeasureBinTargets}
        onMomentumScrollEnd={remeasureBinTargets}
        // Pull to refresh brings in what changed on the web. Not in edit mode: a pull there would fight a held card.
        refreshControl={
          editing || dragging ? undefined : (
            <RefreshControl testID="apps-refresh" refreshing={refreshing} onRefresh={refresh} />
          )
        }
      >
        {/* A tap beside the cards (between them, or below them) ends edit mode, as on the web. VoiceOver has Done. */}
        {editing ? (
          <Pressable
            accessible={false}
            importantForAccessibility="no"
            onPress={done}
            testID="apps-edit-backdrop"
            style={StyleSheet.absoluteFill}
          />
        ) : null}
        <ReadOnlyNotice />
        {isPending ? <Loading /> : null}
        {isError ? (
          <Banner
            tone="bad"
            title="Your apps did not load"
            message="Check your connection, then try again."
            action={{ label: "Try Again", onPress: () => void refetch() }}
          />
        ) : null}
        {failed ? (
          <Banner
            tone="bad"
            testID="apps-delete-error"
            title="The app was not deleted"
            message={failed}
            onDismiss={edit.actions.dismissError}
          />
        ) : null}
        {data && apps.length > 0 ? (
          // Only a writable session rearranges and deletes apps; a read-only one just opens them.
          <AppsGrid apps={apps} edit={session === "ready" ? edit : undefined} />
        ) : null}
        {data && apps.length === 0 ? <Starters /> : null}
      </ScrollView>
      {editing && !confirm ? (
        <EditModeTrash dragging={dragging !== null} overTrash={overTrash} onDone={done} trash={edit.trash} />
      ) : null}
    </PortalScope>
  );
}

const styles = StyleSheet.create({
  content: { padding: SPACE.md, gap: SPACE.lg },
  fill: { flexGrow: 1 },
  loading: { gap: SPACE.lg },
  loadingRow: { flexDirection: "row", gap: SPACE.md },
  loadingCard: { flex: 1, width: undefined },
});
