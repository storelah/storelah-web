// calendar (web CalendarComponent.tsx): the server's month (`today`), Monday first, in one of two styles:
//  - agenda (default): each day lists its newest entries (the server sends two) and how many more there are;
//  - heatmap: each day is shaded by its value (entries, or the day's total of a numeric field), with a legend.
// The grid, the month's name and the steps come from @storelah/shared/render/calendar, which shade a day gets from
// shared heatLevel, so the month reads as on the web. Tapping a day (VoiceOver: activating it) spells it out under
// the grid, in place of the web's hover title.
import { memo, useCallback, useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { formatValue, shortNumber, shortValue } from "@storelah/shared/format";
import type { CalendarDay, ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";
import { CALENDAR_WEEKDAYS, calendarMonth, calendarThresholds } from "@storelah/shared/render/calendar";
import { heatLevel } from "@storelah/shared/render/heat-scale";

import { haptic } from "@/ui/haptics";
import { Text } from "@/ui/Text";
import { FONTS, RADII, SPACE, TYPE, textOn, useAppTheme, useInk, type HeatShade } from "@/ui/tokens";

import { cardFillOn, wellOn } from "../card-ink";
import { CardTitle } from "../CardParts";
import { ColorCard, fillOf } from "../ColorCard";
import { HeatLegend, useHeatShade } from "../Heat";
import { defineView, type Field, type ViewProps } from "./view";

/** A day's amount (its sum or count). */
const amountOf = ({ value }: CalendarDay) => value;
const round = (v: number) => Math.round(v * 100) / 100;
const entries = (n: number) => `${n} ${n === 1 ? "entry" : "entries"}`;

/** What a day says (its VoiceOver label, and the line under the grid once tapped), web's `title` for the same day. */
export function calendarDayLabel(
  date: string,
  entry: CalendarDay | undefined,
  opts: { heat: boolean; sum: boolean; heatField?: Field; titleField?: Field },
): string {
  if (!entry) return `${date}: nothing`;
  if (opts.heat) {
    const value = opts.sum && opts.heatField ? shortValue(round(amountOf(entry)), opts.heatField).full : null;
    return `${date}: ${value ?? entries(entry.count)}`;
  }
  const titles = entry.titles.map((t) => formatValue(t, opts.titleField) || "entry");
  const more = entry.count - entry.titles.length;
  return `${date}: ${entries(entry.count)}${titles.length ? `, ${titles.join(", ")}` : ""}${more > 0 ? `, and ${more} more` : ""}`;
}

function CalendarView({ data: days, ctx }: ViewProps<ConfigOf<"calendar">, ComponentDataByType["calendar"]>) {
  const { config, today } = ctx;
  const fill = fillOf(config, ctx.colors);
  const heat = config.style === "heatmap";
  const sum = config.heat?.aggregate === "sum";
  const titleField = ctx.field(config.titleField);
  const heatField = ctx.field(config.heat?.field);
  const shadeOf = useHeatShade(fill);
  const [selected, setSelected] = useState<string | null>(null);

  const { cells, keyOf, month } = useMemo(() => calendarMonth(today), [today]);
  const byDay = useMemo(() => new Map(days.map((d) => [d.day, d])), [days]);
  const steps = useMemo(
    () => calendarThresholds(config.heat?.thresholds, Math.max(0, ...days.map(amountOf)), !sum),
    [config.heat?.thresholds, days, sum],
  );
  // Rows of seven, the last one padded, so every column keeps its width.
  const rows = useMemo(() => {
    const padded = [...cells, ...Array<null>((7 - (cells.length % 7)) % 7).fill(null)];
    return Array.from({ length: padded.length / 7 }, (_, r) => padded.slice(r * 7, r * 7 + 7));
  }, [cells]);

  const labelOf = useCallback(
    (key: string, day: number) =>
      calendarDayLabel(`${day} ${month}`, byDay.get(key), { heat, sum, heatField, titleField }),
    [byDay, heat, heatField, month, sum, titleField],
  );
  const onSelect = useCallback((key: string) => {
    haptic.selection();
    setSelected((s) => (s === key ? null : key));
  }, []);
  const selectedDay = selected ? Number(selected.slice(8)) : null;

  const fmtShort = (v: number) =>
    sum && heatField ? shortValue(round(v), heatField).short : shortNumber(round(v)).short;

  return (
    <ColorCard fill={fill} testID={`card-${ctx.componentId}`}>
      <CardTitle title={ctx.title} hint={month} />
      <View style={heat ? styles.gridHeat : styles.grid} testID="calendar-grid">
        <View style={styles.row}>
          {CALENDAR_WEEKDAYS.map((d, i) => (
            <Text key={i} variant="caption" tone="ink3" style={styles.weekday} importantForAccessibility="no">
              {d}
            </Text>
          ))}
        </View>
        {rows.map((row, r) => (
          <View key={r} style={heat ? styles.rowHeat : styles.row}>
            {row.map((day, i) => {
              if (day === null) return <View key={`e${r}-${i}`} style={styles.blank} />;
              const key = keyOf(day);
              const entry = byDay.get(key);
              const level = heat && entry ? heatLevel(amountOf(entry), steps) : 0;
              return (
                <DayCell
                  key={key}
                  dayKey={key}
                  day={day}
                  label={labelOf(key, day)}
                  isToday={key === today}
                  selected={key === selected}
                  heat={heat}
                  shade={shadeOf(level, steps.length)}
                  entry={entry}
                  titleField={titleField}
                  onSelect={onSelect}
                />
              );
            })}
          </View>
        ))}
      </View>
      {selected && selectedDay ? (
        <Text variant="caption" tone="ink2" testID="calendar-readout" accessibilityLiveRegion="polite">
          {labelOf(selected, selectedDay)}
        </Text>
      ) : null}
      {heat ? (
        <View style={styles.legend}>
          <HeatLegend steps={steps} fmt={fmtShort} fill={fill} whole={!sum} />
        </View>
      ) : null}
    </ColorCard>
  );
}

const DayCell = memo(function DayCell({
  dayKey,
  day,
  label,
  isToday,
  selected,
  heat,
  shade,
  entry,
  titleField,
  onSelect,
}: {
  dayKey: string;
  day: number;
  label: string;
  isToday: boolean;
  selected: boolean;
  heat: boolean;
  shade: HeatShade | null;
  entry: CalendarDay | undefined;
  titleField?: Field;
  onSelect: (key: string) => void;
}) {
  const ink = useInk();
  const theme = useAppTheme();
  const bg = heat ? (shade?.bg ?? wellOn(ink)) : entry ? wellOn(ink) : cardFillOn(ink);
  const more = entry ? entry.count - entry.titles.length : 0;
  return (
    <Pressable
      onPress={() => onSelect(dayKey)}
      accessibilityRole="button"
      accessibilityLabel={isToday ? `Today, ${label}` : label}
      accessibilityState={{ selected }}
      testID={`calendar-day-${dayKey}`}
      style={({ pressed }) => [
        heat ? styles.heatCell : styles.cell,
        { backgroundColor: bg, borderColor: selected ? ink.ink : "transparent" },
        pressed && styles.pressed,
      ]}
    >
      {isToday ? (
        // On the darker shades a filled data-colour circle would vanish, so today is drawn inverted there.
        <View
          testID="calendar-today"
          style={[styles.today, { backgroundColor: shade?.strong ? cardFillOn(ink) : theme.data }]}
        >
          <Text tabular style={[styles.todayText, { color: shade?.strong ? theme.data : theme.dataInk }]}>
            {String(day)}
          </Text>
        </View>
      ) : (
        <Text tabular style={[styles.dayText, { color: shade?.ink ?? textOn(ink.ink3, ink) }]}>
          {String(day)}
        </Text>
      )}
      {!heat && entry
        ? entry.titles.map((t, n) => (
            <View key={n} style={[styles.chip, { backgroundColor: theme.data }]}>
              <Text numberOfLines={1} style={[styles.chipText, { color: theme.dataInk }]}>
                {formatValue(t, titleField) || "entry"}
              </Text>
            </View>
          ))
        : null}
      {!heat && more > 0 ? (
        <Text tabular style={[styles.chipText, { color: textOn(ink.ink3, ink) }]}>
          {`+${more}`}
        </Text>
      ) : null}
    </Pressable>
  );
});

export const calendarView = defineView("calendar", {
  skeleton: () => ({ lines: 4 }),
  Render: CalendarView,
});

const styles = StyleSheet.create({
  grid: { gap: SPACE.xs },
  gridHeat: { gap: 6 },
  row: { flexDirection: "row", gap: SPACE.xs },
  rowHeat: { flexDirection: "row", gap: 6 },
  weekday: { flex: 1, textAlign: "center", paddingVertical: SPACE.xs, fontSize: TYPE.sm },
  blank: { flex: 1 },
  cell: {
    flex: 1,
    minWidth: 0,
    minHeight: 56,
    padding: 3,
    gap: 2,
    borderWidth: 1.5,
    borderRadius: RADII.sm,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  heatCell: {
    flex: 1,
    minWidth: 0,
    minHeight: 36,
    aspectRatio: 1,
    padding: 2,
    borderWidth: 1.5,
    borderRadius: RADII.sm,
    borderCurve: "continuous",
    alignItems: "flex-start",
  },
  pressed: { opacity: 0.7 },
  dayText: { fontSize: TYPE.xs, paddingHorizontal: 3, paddingVertical: 2 },
  today: { width: 22, height: 22, borderRadius: RADII.pill, alignItems: "center", justifyContent: "center" },
  todayText: { fontSize: TYPE.xs, fontFamily: FONTS.semibold },
  chip: { borderRadius: 6, borderCurve: "continuous", paddingHorizontal: 3 },
  // HIG's 11 pt floor (typography.md): the smallest type the grid carries.
  chipText: { fontSize: TYPE.xs, lineHeight: 14 },
  legend: { alignItems: "flex-end", paddingTop: SPACE.sm },
});
