// The views of the app page under its header: the Overview (the renderer, over the batch data query, then "Add
// Component" for a writable session), My data (every table's entries, with add, delete and undo: DataTables) and each
// table's columns (Settings, drawn from the bundle alone until the structure editor, T35, replaces it in place);
// Recordings has its own feed.
import { StyleSheet, View } from "react-native";

import type { AppViewName } from "@storelah/shared/app/views";

import { AddComponentButton } from "@/features/design/DesignViewBox";
import type { AppBundle } from "@/lib/api/queries/apps";
import { Renderer } from "@/renderer/Renderer";

import { DataTables } from "./DataTables";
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
  canEdit = false,
}: {
  view: Exclude<AppViewName, "recordings">;
  bundle: AppBundle;
  /** The page filters from the route (`?f=`), for the Overview. */
  f?: readonly string[];
  /** Replaces the route's page filters (the filter chips). */
  onFilters?: (f: string[]) => void;
  /** A writable session: the Overview ends with "Add Component" (the design sheet). */
  canEdit?: boolean;
}) {
  switch (view) {
    case "overview":
      return (
        <>
          <Renderer bundle={bundle} f={f} onFilters={onFilters} />
          {canEdit ? <AddComponentButton slug={bundle.app.slug} /> : null}
        </>
      );
    case "data":
      return <DataTables bundle={bundle} />;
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
