// The views of the app page under its header: the Overview (the renderer, over the batch data query), each table
// with its entry count (My data) and each table's columns (Settings), the last two drawn from the bundle alone. The
// data tables (T33) and the structure editor (T35) replace those in place; Recordings has its own feed.
import { StyleSheet, View } from "react-native";

import type { AppViewName } from "@storelah/shared/app/views";

import type { AppBundle } from "@/lib/api/queries/apps";
import { Renderer } from "@/renderer/Renderer";
import { Card } from "@/ui/Card";
import { Text } from "@/ui/Text";
import { SPACE } from "@/ui/tokens";

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function Empty({ children }: { children: string }) {
  return (
    <Text tone="ink2" style={styles.empty}>
      {children}
    </Text>
  );
}

function MyData({ bundle }: { bundle: AppBundle }) {
  if (bundle.collections.length === 0) return <Empty>This app has no tables yet.</Empty>;
  return (
    <View style={styles.list}>
      {bundle.collections.map((c) => (
        <Card key={c.id} testID={`app-table-${c.key}`}>
          <Text variant="heading">{c.label}</Text>
          {c.description ? <Text tone="ink2">{c.description}</Text> : null}
          {c.recordCount != null ? (
            <Text variant="caption" tone="ink3" tabular>
              {count(c.recordCount, "entry", "entries")}
            </Text>
          ) : null}
        </Card>
      ))}
    </View>
  );
}

function Structure({ bundle }: { bundle: AppBundle }) {
  if (bundle.collections.length === 0) return <Empty>This app has no tables yet.</Empty>;
  return (
    <View style={styles.list}>
      {bundle.collections.map((c) => (
        <Card key={c.id} testID={`app-structure-${c.key}`}>
          <Text variant="heading">{c.label}</Text>
          <Text variant="caption" tone="ink3">
            {count(c.fields.length, "column", "columns")}
          </Text>
          {c.fields.map((f) => (
            <View key={f.id} style={styles.field}>
              <Text style={styles.grow}>{f.label}</Text>
              <Text variant="caption" tone="ink3">
                {f.required ? `${f.type} · required` : f.type}
              </Text>
            </View>
          ))}
        </Card>
      ))}
    </View>
  );
}

export function ViewBody({
  view,
  bundle,
  f,
  onFilters,
}: {
  view: Exclude<AppViewName, "recordings">;
  bundle: AppBundle;
  /** The page filters from the route (`?f=`), for the Overview. */
  f?: readonly string[];
  /** Replaces the route's page filters (the filter chips). */
  onFilters?: (f: string[]) => void;
}) {
  switch (view) {
    case "overview":
      return <Renderer bundle={bundle} f={f} onFilters={onFilters} />;
    case "data":
      return <MyData bundle={bundle} />;
    case "structure":
      return <Structure bundle={bundle} />;
  }
}

const styles = StyleSheet.create({
  list: { gap: SPACE.md },
  empty: { paddingVertical: SPACE.md },
  field: { flexDirection: "row", alignItems: "center", gap: SPACE.sm, minHeight: 28 },
  grow: { flex: 1 },
});
