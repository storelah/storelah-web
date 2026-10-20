// A table of entries (web TableComponent.tsx), shared by the table view and "My data": a card with the title, the
// "Add Entry" toggle that opens the collection's form in place, a grid of the columns that scrolls sideways on its own,
// "Saving…" rows for captures still on their way in, and the count with "Load More" under it. With `selection`,
// tapping rows selects them and a Delete button appears; Undo for a delete is a banner that stays until dismissed
// (04-DESIGN-SYSTEM.md: no timed UI carrying actions). The data and the delete live with the caller.
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import Animated from "react-native-reanimated";

import type { PendingEntry } from "@storelah/shared/domain/dto";
import { formatValue } from "@storelah/shared/format";
import { NOTIFICATION_STATUS } from "@storelah/shared/logs/notification";
import type { FormConfig } from "@storelah/shared/registry/components";

import type { TableRow } from "@/lib/api/queries/rows";
import { optionsOf } from "@/lib/validate";
import { LocationLink } from "@/renderer/LocationLink";
import { useFreshRow } from "@/store/fresh";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { Icon } from "@/ui/Icon";
import { FADE_IN, FADE_OUT } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { QuietToast } from "@/ui/Toast";
import { COLORS, RADII, SPACE } from "@/ui/tokens";

import { FreshRemoveButton, useRemoveFresh } from "./FreshRemove";
import { EntryForm } from "./views/form";
import type { Collection, Field } from "./views/view";

const ID_W = 64;
const COL_W = 168;
const SOURCE_W = 92;
/** A new row's × (FreshRemoveButton). */
const REMOVE_SIZE = 28;

// Hoisted once (04-DESIGN-SYSTEM.md): Hermes without full Intl falls back to plain digits.
const COUNT = (() => {
  try {
    return new Intl.NumberFormat("en-MY");
  } catch {
    return null;
  }
})();
const fmtCount = (n: number) => COUNT?.format(n) ?? String(n);

/** A cell's text: the shared formatter, with the field's options never null. */
export function cellText(value: unknown, field: Field): string {
  return formatValue(value, { type: field.type, options: optionsOf(field) });
}

/** The count line under a table: what is selected, how many of the total are shown, or the total. */
export function countLine(shown: number, total: number, selected: number): string {
  if (selected > 0) return `${selected} selected`;
  if (shown < total) return `Showing ${fmtCount(shown)} of ${fmtCount(total)} entries`;
  return `${fmtCount(total)} ${total === 1 ? "entry" : "entries"}`;
}

/** Where a row sits in the grid (pt from its top), so its × can be drawn over the grid's visible right edge. */
type RowSpot = { y: number; height: number };

const GridRow = memo(function GridRow({
  row,
  fields,
  selected,
  onToggle,
  leaving,
  onFresh,
}: {
  row: TableRow;
  fields: readonly Field[];
  selected: boolean;
  onToggle?: (id: string) => void;
  /** Removed with its ×: it fades out as it goes. */
  leaving: boolean;
  /** Reports where the row is while it offers its × (store/fresh.ts), and null once it no longer does. */
  onFresh: (id: string, spot: RowSpot | null) => void;
}) {
  const fresh = useFreshRow(row.id);
  const spot = useRef<RowSpot | null>(null);
  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const { y, height } = e.nativeEvent.layout;
      spot.current = { y, height };
      if (fresh) onFresh(row.id, spot.current);
    },
    [fresh, onFresh, row.id],
  );
  useEffect(() => {
    if (!fresh) return;
    if (spot.current) onFresh(row.id, spot.current);
    return () => onFresh(row.id, null);
  }, [fresh, onFresh, row.id]);
  const cells = (
    <>
      <View style={[styles.cell, styles.id]}>
        {selected ? (
          <View style={[styles.tick, { backgroundColor: COLORS.bad }]}>
            <Icon name="check" size={12} tone="onStrong" />
          </View>
        ) : (
          <Text variant="mono" tone="ink3" style={styles.small}>
            {`#${row.seq}`}
          </Text>
        )}
      </View>
      {fields.map((f) => (
        <View key={f.key} style={[styles.cell, styles.col]}>
          {f.type === "location" ? (
            // A place opens in Google Maps; the rest of the row still selects it.
            <LocationLink value={row.data[f.key]} textStyle={styles.cellText} testID={`row-${row.id}-${f.key}-map`} />
          ) : (
            <Text variant="body" style={styles.cellText}>
              {cellText(row.data[f.key], f)}
            </Text>
          )}
        </View>
      ))}
      <View style={[styles.cell, styles.source]}>
        <Text variant="caption" tone="ink3">
          {row.source}
        </Text>
      </View>
    </>
  );
  const exiting = leaving ? FADE_OUT : undefined;
  if (!onToggle)
    return (
      <Animated.View exiting={exiting} onLayout={onLayout} style={styles.row}>
        {cells}
      </Animated.View>
    );
  const label = [
    `Entry ${row.seq}`,
    ...fields.map((f) => `${f.label}: ${cellText(row.data[f.key], f) || "empty"}`),
  ].join(", ");
  return (
    <Animated.View exiting={exiting} onLayout={onLayout}>
      <PressableScale
        onPress={() => onToggle(row.id)}
        feedback="opacity"
        haptic="selection"
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={selected ? "Deselects this entry" : "Selects this entry"}
        accessibilityState={{ selected }}
        testID={`row-${row.id}`}
        style={[styles.row, selected ? styles.selected : null]}
      >
        {cells}
      </PressableScale>
    </Animated.View>
  );
});

/** A capture still on its way into this table, worded as its Notifications row ("Saving…"), with what was said. */
function PendingRow({ entry }: { entry: PendingEntry }) {
  const text = `${NOTIFICATION_STATUS.working}${entry.transcript ? ` “${entry.transcript}”` : ""}`;
  return (
    <View
      style={styles.row}
      accessible
      accessibilityLabel={text}
      accessibilityState={{ busy: true }}
      testID={`pending-${entry.captureId}`}
    >
      <View style={[styles.cell, styles.id]}>
        <ActivityIndicator size="small" color={COLORS.ink3} />
      </View>
      <View style={[styles.cell, styles.pending]}>
        <Text tone="ink3" numberOfLines={3}>
          {text}
        </Text>
      </View>
    </View>
  );
}

export type TableSelection = {
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
  onClear: () => void;
  onDelete: () => void;
};

export type TableUndo = { message: string; onUndo: () => void; onDismiss: () => void };

export function DataTable({
  title,
  col,
  fields,
  rows,
  pending = [],
  total,
  loading = false,
  addForm,
  today,
  selection,
  undo,
  error,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  testID,
}: {
  title: string;
  col: Collection;
  /** The columns, in order. */
  fields: readonly Field[];
  rows: readonly TableRow[];
  pending?: readonly PendingEntry[];
  /** Every entry the table holds (the shown rows may be fewer: "Load More"). */
  total: number;
  /** The first page is on its way. */
  loading?: boolean;
  addForm?: { title: string; config: FormConfig };
  today: string;
  selection?: TableSelection;
  undo?: TableUndo | null;
  error?: string | null;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  testID?: string;
}) {
  const [adding, setAdding] = useState(false);
  const closeForm = useCallback(() => setAdding(false), []);
  const selected = selection?.selected.size ?? 0;
  const width = ID_W + fields.length * COL_W + SOURCE_W;
  // New rows a capture just saved: each offers an × on the grid's right edge, wherever it has scrolled to.
  const fresh = useRemoveFresh(col.id);
  const [spots, setSpots] = useState<Readonly<Record<string, RowSpot>>>({});
  const onFresh = useCallback((id: string, spot: RowSpot | null) => {
    setSpots((s) => {
      if (spot) return s[id]?.y === spot.y && s[id]?.height === spot.height ? s : { ...s, [id]: spot };
      if (!(id in s)) return s;
      const next = { ...s };
      delete next[id];
      return next;
    });
  }, []);

  return (
    <Card testID={testID} style={styles.card}>
      <View style={styles.header}>
        <Text variant="heading" style={styles.grow} numberOfLines={2}>
          {title}
        </Text>
        {selection && selected > 0 ? (
          <>
            <Button label="Cancel" variant="ghost" onPress={selection.onClear} testID={`${testID}-deselect`} />
            <Button
              label={`Delete ${selected}`}
              variant="destructive"
              haptic="medium"
              onPress={selection.onDelete}
              accessibilityLabel={`Delete ${selected} ${selected === 1 ? "entry" : "entries"}`}
              testID={`${testID}-delete`}
            />
          </>
        ) : addForm ? (
          <Button
            label={adding ? "Cancel" : "Add Entry"}
            variant={adding ? "ghost" : "primary"}
            onPress={() => setAdding((a) => !a)}
            accessibilityHint={adding ? "Closes the form" : "Opens a form for a new entry"}
            testID={`${testID}-add`}
          />
        ) : null}
      </View>

      {undo ? (
        <Banner
          tone="info"
          title={undo.message}
          action={{ label: "Undo", onPress: undo.onUndo }}
          onDismiss={undo.onDismiss}
          testID={`${testID}-undo`}
        />
      ) : null}

      {adding && addForm ? (
        <Animated.View entering={FADE_IN} exiting={FADE_OUT} style={styles.form}>
          <EntryForm config={addForm.config} col={col} today={today} onSaved={closeForm} testID={`${testID}-form`} />
        </Animated.View>
      ) : null}

      <View style={styles.frame}>
        <ScrollView horizontal showsHorizontalScrollIndicator={rows.length > 0} bounces={false}>
          <View style={{ width }}>
            <View style={[styles.row, styles.head]} accessibilityRole="header">
              <View style={[styles.cell, styles.id]}>
                <Text variant="caption" tone="ink3">
                  ID
                </Text>
              </View>
              {fields.map((f) => (
                <View key={f.key} style={[styles.cell, styles.col]}>
                  <Text variant="caption" tone="ink3" numberOfLines={2}>
                    {f.label}
                  </Text>
                </View>
              ))}
              <View style={[styles.cell, styles.source]}>
                <Text variant="caption" tone="ink3">
                  Source
                </Text>
              </View>
            </View>
            {pending.map((p) => (
              <PendingRow key={`pending-${p.captureId}`} entry={p} />
            ))}
            {rows.map((r) => (
              <GridRow
                key={r.id}
                row={r}
                fields={fields}
                selected={selection?.selected.has(r.id) ?? false}
                onToggle={selection?.onToggle}
                leaving={fresh.gone.has(r.id)}
                onFresh={onFresh}
              />
            ))}
          </View>
        </ScrollView>
        {Object.entries(spots).map(([id, spot]) => (
          <FreshRemoveButton
            key={id}
            onPress={() => fresh.remove(id)}
            style={[styles.remove, { top: spot.y + (spot.height - REMOVE_SIZE) / 2 }]}
            testID={`row-remove-${id}`}
          />
        ))}
        {loading ? (
          <View style={styles.loading} testID={`${testID}-loading`}>
            {[90, 76, 62].map((w) => (
              <Skeleton key={w} width={`${w}%`} height={12} />
            ))}
          </View>
        ) : rows.length === 0 && pending.length === 0 ? (
          <Text tone="ink3" style={styles.empty} testID={`${testID}-empty`}>
            No entries yet.
          </Text>
        ) : null}
      </View>

      <View style={styles.footer}>
        <Text variant="caption" tone="ink3" tabular style={styles.grow} testID={`${testID}-count`}>
          {loading ? " " : countLine(rows.length, Math.max(total, rows.length), selected)}
        </Text>
        {hasMore && onLoadMore ? (
          <Button
            label="Load More"
            variant="secondary"
            onPress={onLoadMore}
            loading={loadingMore}
            testID={`${testID}-more`}
          />
        ) : null}
      </View>
      {error ? (
        <Text variant="caption" tone="bad" accessibilityRole="alert" testID={`${testID}-error`}>
          {error}
        </Text>
      ) : null}
      {fresh.toast ? <QuietToast message={fresh.toast} testID={`${testID}-toast`} /> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: SPACE.md },
  header: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  grow: { flex: 1 },
  form: { paddingBottom: SPACE.sm },
  frame: {
    overflow: "hidden",
    borderRadius: RADII.md,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.line,
  },
  head: { backgroundColor: COLORS.surface, borderTopWidth: 0 },
  row: {
    flexDirection: "row",
    minHeight: 44,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.line,
  },
  cell: { paddingHorizontal: SPACE.sm + 4, paddingVertical: SPACE.sm + 2, justifyContent: "center" },
  id: { width: ID_W },
  col: { width: COL_W },
  source: { width: SOURCE_W },
  pending: { flex: 1 },
  selected: { backgroundColor: COLORS.surface },
  small: { fontSize: 12 },
  cellText: { fontSize: 14, lineHeight: 20 },
  remove: {
    position: "absolute",
    right: SPACE.xs,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bg,
  },
  tick: { width: 18, height: 18, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  loading: { gap: SPACE.sm, padding: SPACE.md },
  empty: { textAlign: "center", paddingVertical: SPACE.xl },
  footer: { flexDirection: "row", alignItems: "center", gap: SPACE.md, minHeight: 44 },
});
