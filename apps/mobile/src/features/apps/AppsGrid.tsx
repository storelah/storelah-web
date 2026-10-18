// The apps, two windows across (web AppsGrid.tsx). A handful of apps fits a ScrollView, so the grid is plain rows
// rather than a virtualised list. With `edit` (a writable session) every card can be held into edit mode
// (EditModeCard); without it the cards only open their apps. Each card is where an entry filed into its app flies to
// after a capture (BinTarget).
import { StyleSheet, View } from "react-native";

import { BinTarget } from "@/features/capture/BinTarget";
import { SPACE } from "@/ui/tokens";

import { AppCard, type AppWithCollections } from "./AppCard";
import { EditModeCard } from "./EditModeCard";
import type { EditMode } from "./useEditMode";

const PER_ROW = 2;

export function AppsGrid({ apps, edit }: { apps: AppWithCollections[]; edit?: EditMode }) {
  const rows: AppWithCollections[][] = [];
  for (let i = 0; i < apps.length; i += PER_ROW) rows.push(apps.slice(i, i + PER_ROW));
  const state = edit?.state;
  // The row holding the dragged card draws over the rows after it.
  const raised = state?.dragging ?? null;
  return (
    // Box-none: a tap between the cards reaches the screen behind the grid (in edit mode, that ends it).
    <View pointerEvents="box-none" style={styles.grid}>
      {rows.map((row, r) => (
        <View
          key={row[0].id}
          pointerEvents="box-none"
          style={[styles.row, row.some((a) => a.slug === raised) && styles.raised]}
        >
          {row.map((app, c) => (
            <BinTarget
              key={app.id}
              slug={app.slug}
              // The dragged card draws over its neighbour in the row, too.
              style={[styles.cell, state?.dragging === app.slug && styles.raised]}
            >
              {edit && state ? (
                <EditModeCard
                  app={app}
                  index={r * PER_ROW + c}
                  editing={state.editing}
                  dragged={state.dragging === app.slug}
                  overTrash={state.dragging === app.slug && state.overTrash}
                  waiting={state.confirm === app.slug}
                  menuOpen={state.menu === app.slug}
                  actions={edit.actions}
                  trash={edit.trash}
                />
              ) : (
                <AppCard app={app} />
              )}
            </BinTarget>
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
  raised: { zIndex: 10 },
  cell: { flex: 1 },
  spacer: { flex: 1 },
});
