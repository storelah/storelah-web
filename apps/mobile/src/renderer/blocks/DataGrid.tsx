// A table of entries as a data grid (the Data page): full-bleed, no card. A grey header row of column names, each
// after its type hint (renderer/grid.ts typeHint), then 44 pt rows parted by hairlines between rows and columns. The
// ID gutter ("#127", small grey mono) and the identifying column are pinned on the left; the other columns scroll
// sideways under them, the next one cut off at the screen's edge, and the pinned column casts a soft shadow on its
// right edge. Numbers sit right in tabular figures, a boolean is a checkbox. Rows come newest
// insert first. A row is one button (both halves): `onRowPress` opens it. Every column, its width and each cell's words
// come from the fields as data (grid.ts), so any table draws through it.
import { memo, useMemo } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";

import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { SPACE, useInk, WIDGET } from "@/ui/tokens";

import {
  byIdDesc,
  cellText,
  columnWidth,
  estimateWidth,
  GRID,
  identifyingField,
  isNumeric,
  typeHint,
  type GridField,
} from "../grid";

export type GridRow = { id: string; seq: number; data: Record<string, unknown> };
/** A row on its way in (a capture still being saved): a spinner in the ID gutter and its words in the pinned column. */
export type GridPending = { key: string; text: string };

const G = WIDGET.grid;

export type DataGridProps<R extends GridRow> = {
  fields: readonly GridField[];
  rows: readonly R[];
  pending?: readonly GridPending[];
  loading?: boolean;
  /** Shown in place of rows when there are none. */
  emptyText?: string;
  onRowPress?: (row: R) => void;
  testID?: string;
};

export function DataGrid<R extends GridRow>({
  fields,
  rows,
  pending = [],
  loading = false,
  emptyText = "No entries yet.",
  onRowPress,
  testID = "data-grid",
}: DataGridProps<R>) {
  const ink = useInk();
  const sorted = useMemo(() => byIdDesc(rows), [rows]);
  const pinned = useMemo(() => identifyingField(fields), [fields]);
  const rest = useMemo(() => fields.filter((f) => f !== pinned), [fields, pinned]);
  const widths = useMemo(
    () =>
      rest.map((f) =>
        columnWidth(
          f,
          sorted.map((r) => r.data[f.key]),
          estimateWidth,
        ),
      ),
    [rest, sorted],
  );
  const line = { borderColor: ink.line };

  const head = (f: GridField | null, width: number, key: string) => (
    <View key={key} style={[styles.cell, styles.head, line, { width, backgroundColor: ink.surface }]}>
      {f ? <Hint field={f} /> : null}
      <Text tone="ink3" style={G.headText} numberOfLines={1}>
        {f ? f.label : "#"}
      </Text>
    </View>
  );

  return (
    <View testID={testID} accessibilityRole="list">
      <View style={styles.grid}>
        {/* The pinned columns: the ID gutter and the identifying field. */}
        <View style={[styles.pinned, { boxShadow: G.pinShadow, backgroundColor: ink.bg }]} testID={`${testID}-pinned`}>
          <View style={styles.row}>
            {head(null, GRID.id, "id")}
            {pinned ? head(pinned, GRID.pinned, pinned.key) : null}
          </View>
          {pending.map((p) => (
            <View
              key={p.key}
              style={styles.row}
              accessible
              accessibilityLabel={p.text}
              accessibilityState={{ busy: true }}
            >
              <View style={[styles.cell, styles.body, line, { width: GRID.id }]}>
                <ActivityIndicator size="small" color={ink.ink3} />
              </View>
              <View style={[styles.cell, styles.body, line, { width: GRID.pinned }]}>
                <Text tone="ink3" style={G.cellText} numberOfLines={1}>
                  {p.text}
                </Text>
              </View>
            </View>
          ))}
          {sorted.map((r) => (
            <RowHalf
              key={r.id}
              row={r}
              onPress={onRowPress}
              label={rowWords(r, fields)}
              testID={`${testID}-row-${r.seq}`}
            >
              <View style={[styles.cell, styles.body, line, { width: GRID.id }]}>
                <Text tone="ink3" style={G.idText} numberOfLines={1}>{`#${r.seq}`}</Text>
              </View>
              {pinned ? <Cell field={pinned} value={r.data[pinned.key]} width={GRID.pinned} /> : null}
            </RowHalf>
          ))}
        </View>
        {/* The rest, scrolling sideways under the pinned columns' edge. */}
        <ScrollView
          horizontal
          bounces={false}
          showsHorizontalScrollIndicator={false}
          style={styles.scroller}
          testID={`${testID}-scroll`}
        >
          <View>
            <View style={styles.row}>{rest.map((f, i) => head(f, widths[i], f.key))}</View>
            {pending.map((p) => (
              <View key={p.key} style={styles.row}>
                {rest.map((f, i) => (
                  <View key={f.key} style={[styles.cell, styles.body, line, { width: widths[i] }]} />
                ))}
              </View>
            ))}
            {sorted.map((r) => (
              <RowHalf key={r.id} row={r} onPress={onRowPress} hidden>
                {rest.map((f, i) => (
                  <Cell key={f.key} field={f} value={r.data[f.key]} width={widths[i]} />
                ))}
              </RowHalf>
            ))}
          </View>
        </ScrollView>
      </View>
      {loading ? (
        <View style={styles.loading} testID={`${testID}-loading`}>
          {[90, 76, 62].map((w) => (
            <Skeleton key={w} width={`${w}%`} height={12} />
          ))}
        </View>
      ) : sorted.length === 0 && pending.length === 0 ? (
        <Text tone="ink3" style={styles.empty} testID={`${testID}-empty`}>
          {emptyText}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * One half of a row (pinned or scrolling): a button that opens the row. The pinned half carries the row's spoken words;
 * the scrolling half is the same target for a finger, hidden from VoiceOver so the row is read once.
 */
function RowHalf<R extends GridRow>({
  row,
  onPress,
  hidden = false,
  label,
  testID,
  children,
}: {
  row: R;
  onPress?: (row: R) => void;
  hidden?: boolean;
  /** The whole row's words (the pinned half reads them for both). */
  label?: string;
  testID?: string;
  children: React.ReactNode;
}) {
  if (!onPress) {
    return hidden ? (
      <View style={styles.row} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {children}
      </View>
    ) : (
      <View style={styles.row} accessible accessibilityLabel={label}>
        {children}
      </View>
    );
  }
  const button = (
    <PressableScale
      onPress={() => onPress(row)}
      feedback="opacity"
      haptic="selection"
      accessibilityRole="button"
      accessibilityLabel={label ?? `Entry ${row.seq}`}
      accessibilityHint="Opens this entry"
      style={styles.row}
      testID={testID}
    >
      {children}
    </PressableScale>
  );
  if (!hidden) return button;
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {button}
    </View>
  );
}

/** "Entry 127, What: Dinner, Amount: 86.00, …": a row as VoiceOver reads it, every column by name. */
export function rowWords(row: GridRow, fields: readonly GridField[]): string {
  const value = (f: GridField) =>
    f.type === "boolean" ? (row.data[f.key] === true ? "Yes" : "No") : cellText(row.data[f.key], f) || "empty";
  return [`Entry ${row.seq}`, ...fields.map((f) => `${f.label}: ${value(f)}`)].join(", ");
}

/** A column name's type hint: a short text ("T", "RM", "#") or a small glyph, grey. */
function Hint({ field }: { field: GridField }) {
  const hint = typeHint(field);
  return (
    <View style={styles.hint} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {"text" in hint ? (
        <Text tone="ink3" style={styles.hintText} numberOfLines={1}>
          {hint.text}
        </Text>
      ) : (
        <Icon name={hint.icon === "pin" ? "mapPin" : hint.icon} size={G.hintIcon} tone="ink3" strokeWidth={1.6} />
      )}
    </View>
  );
}

const Cell = memo(function Cell({ field, value, width }: { field: GridField; value: unknown; width: number }) {
  const ink = useInk();
  const line = { borderColor: ink.line };
  if (field.type === "boolean") {
    const on = value === true;
    return (
      <View
        style={[styles.cell, styles.body, line, { width }]}
        accessible
        accessibilityLabel={`${field.label}: ${on ? "Yes" : "No"}`}
      >
        <View
          style={[
            styles.box,
            on ? { backgroundColor: ink.ink, borderColor: ink.ink } : { borderColor: ink.lineStrong },
          ]}
          testID={on ? "grid-check-on" : "grid-check-off"}
        >
          {on ? <Icon name="check" size={12} tone="onStrong" strokeWidth={2.4} /> : null}
        </View>
      </View>
    );
  }
  const numeric = isNumeric(field);
  return (
    <View style={[styles.cell, styles.body, line, { width }, numeric && styles.end]}>
      <Text tabular={numeric} style={G.cellText} numberOfLines={1}>
        {cellText(value, field)}
      </Text>
    </View>
  );
});

const styles = StyleSheet.create({
  grid: { flexDirection: "row" },
  pinned: { zIndex: 1 },
  scroller: { flex: 1 },
  row: { flexDirection: "row" },
  // Every cell carries its own right and bottom hairline: lines between columns and between rows.
  cell: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: GRID.pad / 2,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  head: { height: G.head },
  body: { height: G.row },
  end: { justifyContent: "flex-end" },
  hint: { minWidth: 12, alignItems: "center" },
  hintText: { fontSize: 10, lineHeight: 12, fontFamily: G.headText.fontFamily },
  box: {
    width: G.checkbox,
    height: G.checkbox,
    borderRadius: 5,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  loading: { gap: SPACE.sm, padding: SPACE.md },
  empty: { textAlign: "center", paddingVertical: SPACE.xl },
});
