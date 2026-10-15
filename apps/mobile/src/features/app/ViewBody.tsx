// The bundle-only views of the app page, drawn from GET /api/apps/:slug alone: the overview's cards by title, each
// table with its entry count (My data), and each table's columns (Settings). The overview renderer (T30a), the data
// tables (T33) and the structure editor (T35) replace these in place; Recordings has its own feed (Recordings.tsx).
import { StyleSheet, View } from "react-native";

import type { AppViewName } from "@storelah/shared/app/views";

import type { AppBundle } from "@/lib/api/queries/apps";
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

function Overview({ bundle }: { bundle: AppBundle }) {
  const cards = bundle.components.filter((c) => c.valid !== false);
  if (cards.length === 0) return <Empty>Nothing to show in this view.</Empty>;
  return (
    <View style={styles.list}>
      {cards.map((c) => (
        <Card key={c.id} testID={`app-card-${c.id}`}>
          <Text variant="heading">{c.title}</Text>
        </Card>
      ))}
    </View>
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

export function ViewBody({ view, bundle }: { view: Exclude<AppViewName, "recordings">; bundle: AppBundle }) {
  switch (view) {
    case "overview":
      return <Overview bundle={bundle} />;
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
