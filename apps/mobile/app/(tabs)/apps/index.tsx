import { ScrollView, StyleSheet, View } from "react-native";

import { AppsGrid } from "@/features/apps/AppsGrid";
import { Starters } from "@/features/apps/Starters";
import { useFloatingTabBarInset } from "@/features/shell/FloatingTabBar";
import { ReadOnlyNotice } from "@/features/shell/ReadOnlyNotice";
import { useApps } from "@/lib/api/queries/apps";
import { Banner } from "@/ui/Banner";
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

export default function AppsScreen() {
  const tabBarInset = useFloatingTabBarInset();
  const { data, isPending, isError, refetch } = useApps();
  const apps = data?.apps ?? [];
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={[styles.content, { paddingBottom: tabBarInset }]}
      scrollIndicatorInsets={{ bottom: tabBarInset }}
    >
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
      {data && apps.length > 0 ? <AppsGrid apps={apps} /> : null}
      {data && apps.length === 0 ? <Starters /> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: SPACE.md, gap: SPACE.lg },
  loading: { gap: SPACE.lg },
  loadingRow: { flexDirection: "row", gap: SPACE.md },
  loadingCard: { flex: 1, width: undefined },
});
