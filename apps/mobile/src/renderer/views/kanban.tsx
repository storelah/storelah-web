// kanban (web KanbanComponent.tsx): a read-only status board, one column per choice of the group field in choice order
// (empty ones too), each with its count, an optional total (sumField) and its first cards. The columns run sideways
// past the card's edges and snap one column per swipe, each landing flush with the card's padding (web: CSS
// scroll-snap). Dates and the board's total come from @storelah/shared/render/kanban.
import { memo, useMemo, useState } from "react";
import { ScrollView, StyleSheet, View, type LayoutChangeEvent } from "react-native";

import { formatValue, shortNumber, shortValue } from "@storelah/shared/format";
import type { ComponentDataByType, RowGroup } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";
import { kanbanDate, kanbanTotal } from "@storelah/shared/render/kanban";

import { Text } from "@/ui/Text";
import { FONTS, ON_COLOR_RAISED, RADII, SPACE, TYPE, useInk } from "@/ui/tokens";

import { cardFillOn, wellOn } from "../card-ink";
import { CardTitle, Short } from "../CardParts";
import { ColorCard, fillOf } from "../ColorCard";
import { defineView, type Field, type ViewProps } from "./view";

/** Space between columns. */
export const KANBAN_GAP = 12;
/** Column width bounds (web w-[78%] max-w-72; sm:w-64 from a tablet). */
const COLUMN_MAX = 288;
const COLUMN_WIDE = 256;
const WIDE_FROM = 600;

/** A column's width on a board `width` wide: most of a phone, so the next column peeks in; a fixed width when wide. */
export function kanbanColumnWidth(width: number): number {
  if (width <= 0) return COLUMN_WIDE;
  return width >= WIDE_FROM ? COLUMN_WIDE : Math.min(COLUMN_MAX, Math.round(width * 0.78));
}

/** A group's value (null: no value), and the key its sum is stored under. */
const groupValue = ({ value }: RowGroup) => value;
const groupKey = (g: RowGroup) => groupValue(g) ?? "(none)";

type Fields = { title?: Field; subtitle?: Field; amount?: Field; date?: Field; sum?: Field };

function KanbanView({ data: { groups, sums }, ctx }: ViewProps<ConfigOf<"kanban">, ComponentDataByType["kanban"]>) {
  const { config } = ctx;
  const fill = fillOf(config, ctx.colors);
  const [width, setWidth] = useState(0);
  const total = kanbanTotal(groups);
  const { field } = ctx;
  const { titleField, subtitleField, amountField, dateField, sumField } = config;
  const fields = useMemo<Fields>(
    () => ({
      title: field(titleField),
      subtitle: field(subtitleField),
      amount: field(amountField),
      date: field(dateField),
      sum: field(sumField),
    }),
    [field, titleField, subtitleField, amountField, dateField, sumField],
  );
  const column = kanbanColumnWidth(width);

  return (
    <ColorCard fill={fill} testID={`card-${ctx.componentId}`}>
      <CardTitle title={ctx.title} hint={`${total} ${total === 1 ? "entry" : "entries"}`} />
      {groups.length === 0 ? (
        <Text variant="label" tone="ink3" style={styles.empty}>
          Nothing here yet.
        </Text>
      ) : (
        <View
          style={styles.bleed}
          testID="kanban-board"
          onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
        >
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            snapToInterval={column + KANBAN_GAP}
            snapToAlignment="start"
            decelerationRate="fast"
            disableIntervalMomentum
            contentContainerStyle={styles.track}
            testID="kanban-scroll"
          >
            {groups.map((g) => (
              <Column
                key={groupKey(g)}
                group={g}
                sum={sums && fields.sum ? (sums[groupKey(g)] ?? 0) : null}
                fields={fields}
                width={column}
                onColor={fill != null}
              />
            ))}
          </ScrollView>
        </View>
      )}
    </ColorCard>
  );
}

const Column = memo(function Column({
  group: g,
  sum,
  fields,
  width,
  onColor,
}: {
  group: RowGroup;
  sum: number | null;
  fields: Fields;
  width: number;
  onColor: boolean;
}) {
  // Read inside the card, so a colour card's re-declared tokens apply (the board itself is drawn outside them).
  const ink = useInk();
  // A card in a column: the card's own fill on the grey column (on the dark page the raised grey on a step lighter,
  // so the column still shows inside the card), a stronger translucent white on a colour card's tinted column.
  const raised = onColor ? ON_COLOR_RAISED : cardFillOn(ink);
  const well = wellOn(ink);
  const more = g.count - g.rows.length;
  const sumText = sum != null ? shortValue(sum, fields.sum) : null;
  return (
    <View
      style={[styles.column, { width, backgroundColor: well }]}
      accessibilityRole="list"
      accessibilityLabel={`${g.label}, ${g.count} ${g.count === 1 ? "entry" : "entries"}${sumText ? `, ${sumText.full}` : ""}`}
      testID={`kanban-column-${groupValue(g) ?? "none"}`}
    >
      <View style={styles.head}>
        <Text style={styles.label} numberOfLines={1} accessibilityRole="header">
          {g.label}
        </Text>
        <View style={[styles.count, { backgroundColor: raised }]}>
          <Text variant="caption" tone="ink2" tabular style={styles.small}>
            {String(g.count)}
          </Text>
        </View>
        {sumText ? <Short {...sumText} variant="caption" tone="ink3" style={[styles.small, styles.sum]} /> : null}
      </View>
      <View style={styles.cards}>
        {g.rows.map((r) => (
          <KanbanCard key={r.id} id={r.id} data={r.data} fields={fields} raised={raised} />
        ))}
      </View>
      {g.rows.length === 0 ? (
        <View style={[styles.none, { borderColor: ink.line }]}>
          <Text variant="caption" tone="ink3" style={styles.small}>
            Nothing here
          </Text>
        </View>
      ) : null}
      {more > 0 ? (
        <Text variant="caption" tone="ink3" style={[styles.small, styles.more]}>
          {`+${shortNumber(more).short} more`}
        </Text>
      ) : null}
    </View>
  );
});

function KanbanCard({
  id,
  data,
  fields,
  raised,
}: {
  id: string;
  data: Record<string, unknown>;
  fields: Fields;
  raised: string;
}) {
  const title = formatValue(data[fields.title?.key ?? ""], fields.title) || "Untitled";
  const sub = fields.subtitle ? formatValue(data[fields.subtitle.key], fields.subtitle) : "";
  const amount = fields.amount ? data[fields.amount.key] : undefined;
  const amountText = amount != null && amount !== "" ? shortValue(amount, fields.amount) : null;
  const date = fields.date ? kanbanDate(data[fields.date.key], fields.date) : "";
  const meta = [sub, date].filter(Boolean).join(" · ");
  return (
    <View
      style={[styles.card, { backgroundColor: raised }]}
      testID={`kanban-card-${id}`}
      accessible
      accessibilityLabel={[title, meta, amountText?.full].filter(Boolean).join(", ")}
    >
      <Text variant="label" numberOfLines={2} style={styles.title}>
        {title}
      </Text>
      {meta || amountText ? (
        <View style={styles.meta}>
          <Text variant="caption" tone="ink3" numberOfLines={1} style={[styles.small, styles.grow]}>
            {meta}
          </Text>
          {amountText ? (
            <Short {...amountText} variant="caption" tone="ink2" style={[styles.small, styles.amount]} />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export const kanbanView = defineView("kanban", {
  skeleton: () => ({ lines: 5, wide: true }),
  Render: KanbanView,
});

const styles = StyleSheet.create({
  empty: { textAlign: "center", paddingVertical: SPACE.lg },
  // The board runs to the card's edges; its padding keeps the first and last columns in line with the title.
  bleed: { marginHorizontal: -SPACE.md },
  track: { paddingHorizontal: SPACE.md, gap: KANBAN_GAP, alignItems: "flex-start", paddingBottom: SPACE.xs },
  column: { padding: SPACE.sm, borderRadius: RADII.md, borderCurve: "continuous" },
  head: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    paddingHorizontal: 6,
    paddingTop: 4,
    paddingBottom: SPACE.sm,
  },
  label: { flexShrink: 1, fontFamily: FONTS.medium, fontSize: TYPE.md },
  count: { paddingHorizontal: SPACE.sm, paddingVertical: 2, borderRadius: RADII.pill },
  sum: { marginLeft: "auto", flexShrink: 0 },
  small: { fontSize: TYPE.sm },
  cards: { gap: 6 },
  card: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: RADII.sm,
    borderCurve: "continuous",
    gap: SPACE.xs,
  },
  title: { fontFamily: FONTS.regular },
  meta: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  grow: { flex: 1, minWidth: 0 },
  amount: { flexShrink: 0, fontFamily: FONTS.medium },
  none: {
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: RADII.sm,
    paddingHorizontal: 12,
    paddingVertical: SPACE.md,
    alignItems: "center",
  },
  more: { paddingHorizontal: 6, paddingTop: SPACE.sm },
});
