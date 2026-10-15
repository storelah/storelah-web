// The apps, two windows across (web AppsGrid.tsx, read only; edit mode comes later). A handful of apps fits a
// ScrollView, so the grid is plain rows rather than a virtualised list.
import { StyleSheet, View } from "react-native";

import { SPACE } from "@/ui/tokens";

import { AppCard, type AppWithCollections } from "./AppCard";

const PER_ROW = 2;

export function AppsGrid({ apps }: { apps: AppWithCollections[] }) {
  const rows: AppWithCollections[][] = [];
  for (let i = 0; i < apps.length; i += PER_ROW) rows.push(apps.slice(i, i + PER_ROW));
  return (
    <View style={styles.grid}>
      {rows.map((row) => (
        <View key={row[0].id} style={styles.row}>
          {row.map((app) => (
            <AppCard key={app.id} app={app} />
          ))}
          {/* An odd last app keeps its column width instead of stretching across. */}
          {row.length < PER_ROW ? <View style={styles.spacer} /> : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { gap: SPACE.lg },
  row: { flexDirection: "row", gap: SPACE.md },
  spacer: { flex: 1 },
});
