// heatmap (web HeatmapComponent.tsx): when things happen, as shaded cells, in one of two layouts:
//  - year: the last 365 days ending the server's today, a column per week (Monday on top) like GitHub's
//    contributions, with month labels; on a phone it scrolls sideways and opens on today (the right end). A caption
//    gives the total and the active days.
//  - weekday_hour: a row per weekday, a column per hour; on a phone-width card the hours are binned in threes.
// The grids, labels and steps are @storelah/shared/render/heatmap's and heat-scale's (heatThresholds, heatLevel), so a
// cell gets the shade it gets on the web. Each grid is drawn once (hundreds of plain views, no per-cell handlers); one
// tap gesture on it finds the cell under the finger and spells it out below (the web's hover title), with a ring on
// the cell. VoiceOver reads the grid as one element with its summary.
import { memo, useCallback, useMemo, useRef, useState } from "react";
import { ScrollView, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";

import { addLocalDays, shortNumber } from "@storelah/shared/format";
import type { ComponentDataByType, DayBucket, WeekdayHourBucket } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";
import { heatLevel, heatThresholds } from "@storelah/shared/render/heat-scale";
import {
  HEATMAP_WEEKDAYS,
  heatDayName,
  heatmapFormat,
  hourGrid,
  hourLabel,
  spanLabel,
  yearGrid,
  type HeatFmt,
} from "@storelah/shared/render/heatmap";

import { haptic } from "@/ui/haptics";
import { Text } from "@/ui/Text";
import { SPACE, TYPE, useInk, type HeatShade } from "@/ui/tokens";

import { wellOn } from "../card-ink";
import { CardTitle } from "../CardParts";
import { ColorCard, fillOf } from "../ColorCard";
import { HeatLegend, useHeatShade } from "../Heat";
import { defineView, type ViewProps } from "./view";

type Config = ConfigOf<"heatmap">;
/** A day's amount (its sum or count). */
const amountOf = ({ value }: DayBucket) => value;

/** Space between cells. */
const GAP = 3;
/** The smallest year cell; the year grid scrolls when the card is narrower than its weeks at this size. */
const YEAR_CELL = 11;
/** How far a finger may travel and still pick a cell: past it the touch is a scroll of the year, not a tap. */
const TAP_SLOP = 10;
/** The weekday label column of the hour grid. */
const HOUR_LABELS = 32;
/** From this width the hour grid shows all 24 hours (web `@md`, 28rem); below it, three-hour bins. */
export const HOURLY_MIN = 448;

/** The cell under a point of a grid of `cols` x `rows` cells `pitch` apart (cell plus gap), or null off the grid. */
export function cellAt(x: number, y: number, pitch: number, cols: number, rows: number) {
  if (pitch <= 0 || x < 0 || y < 0) return null;
  const col = Math.floor(x / pitch);
  const row = Math.floor(y / pitch);
  return col < cols && row < rows ? { col, row } : null;
}

function HeatmapView({ data: { days, cells }, ctx }: ViewProps<Config, ComponentDataByType["heatmap"]>) {
  const { config } = ctx;
  const fill = fillOf(config, ctx.colors);
  const field = ctx.field(config.field);
  const fmt = useMemo(() => heatmapFormat(config, field), [config, field]);
  const hour = config.layout === "weekday_hour";
  const empty = hour ? cells.length === 0 : days.length === 0;
  return (
    <ColorCard fill={fill} testID={`card-${ctx.componentId}`}>
      <CardTitle title={ctx.title} hint={hour ? "By weekday and hour" : "Last 12 months"} />
      {empty ? (
        <Text variant="label" tone="ink3" style={styles.empty}>
          {hour ? "Nothing recorded yet." : "Nothing in the last year yet."}
        </Text>
      ) : hour ? (
        <HourHeat config={config} cells={cells} fmt={fmt} fill={fill} />
      ) : (
        <YearHeat config={config} today={ctx.today} days={days} fmt={fmt} fill={fill} />
      )}
    </ColorCard>
  );
}

// ---- year ------------------------------------------------------------------------------------------------------------

function YearHeat({
  config,
  today,
  days,
  fmt,
  fill,
}: {
  config: Config;
  today: string;
  days: DayBucket[];
  fmt: HeatFmt;
  fill?: string;
}) {
  const ink = useInk();
  const shadeOf = useHeatShade(fill);
  const scroller = useRef<ScrollView>(null);
  const [width, setWidth] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);

  const { first, start, weeks, months } = useMemo(() => yearGrid(today), [today]);
  const byDay = useMemo(() => new Map(days.map((d) => [d.day, d])), [days]);
  const shown = useMemo(() => days.filter((d) => d.day >= first && d.day <= today), [days, first, today]);
  const steps = useMemo(
    () => heatThresholds(config.thresholds, shown.map(amountOf), config.aggregate === "count"),
    [config.thresholds, config.aggregate, shown],
  );
  const total = shown.reduce((s, d) => s + amountOf(d), 0);
  // On a wide card the weeks grow to fill it; on a phone they keep YEAR_CELL and scroll.
  const cell = width ? Math.max(YEAR_CELL, Math.floor((width - (weeks - 1) * GAP) / weeks)) : YEAR_CELL;
  const pitch = cell + GAP;

  const labelOf = useCallback(
    (day: string) => `${heatDayName(day)}: ${byDay.has(day) ? fmt.full(amountOf(byDay.get(day)!)) : "nothing"}`,
    [byDay, fmt],
  );
  const pick = useCallback(
    (x: number, y: number) => {
      const at = cellAt(x, y, pitch, weeks, 7);
      if (!at) return;
      const day = addLocalDays(start, at.col * 7 + at.row);
      if (day < first || day > today) return;
      haptic.selection();
      setSelected((s) => (s === day ? null : day));
    },
    [first, pitch, start, today, weeks],
  );
  const tap = useMemo(
    () =>
      Gesture.Tap()
        .withTestId("heatmap-year-tap")
        .maxDistance(TAP_SLOP)
        .runOnJS(true)
        .onEnd((e, ok) => {
          if (ok) pick(e.x, e.y);
        }),
    [pick],
  );

  const caption = `${config.aggregate === "sum" ? fmt.short(total) : `${shortNumber(total).short} ${total === 1 ? "entry" : "entries"}`} on ${shown.length} active ${shown.length === 1 ? "day" : "days"}`;
  const busiest = shown.reduce<DayBucket | null>((b, d) => (!b || amountOf(d) > amountOf(b) ? d : b), null);
  const summary = `Last 12 months: ${caption}.${busiest ? ` Busiest ${labelOf(busiest.day)}.` : ""}`;
  const sel = selected ? Math.round((Date.parse(selected) - Date.parse(start)) / 86_400_000) : -1;

  return (
    <View style={styles.block}>
      <View style={styles.yearRow}>
        {/* Weekday labels stay put while the weeks scroll. Mon, Wed, Fri, as on GitHub. */}
        <View
          style={[styles.yearDays, { paddingTop: 16 + GAP, gap: GAP }]}
          importantForAccessibility="no-hide-descendants"
        >
          {HEATMAP_WEEKDAYS.map((d, i) => (
            <Text key={d} variant="caption" tone="ink3" style={[styles.axis, { height: cell, lineHeight: cell }]}>
              {i % 2 === 0 && i < 6 ? d : ""}
            </Text>
          ))}
        </View>
        <View style={styles.grow} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}>
          <ScrollView
            ref={scroller}
            horizontal
            showsHorizontalScrollIndicator={false}
            onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: false })}
            testID="heatmap-year-scroll"
          >
            <View>
              <View
                style={[styles.months, { width: weeks * pitch - GAP }]}
                importantForAccessibility="no-hide-descendants"
              >
                {months.map((m) => (
                  <Text
                    key={m.col}
                    variant="caption"
                    tone="ink3"
                    numberOfLines={1}
                    style={[styles.axis, styles.month, { left: m.col * pitch }]}
                  >
                    {m.label}
                  </Text>
                ))}
              </View>
              <GestureDetector gesture={tap}>
                <View
                  accessible
                  accessibilityLabel={summary}
                  testID="heatmap-year"
                  style={{ width: weeks * pitch - GAP, height: 7 * pitch - GAP }}
                >
                  <YearCells
                    start={start}
                    first={first}
                    today={today}
                    weeks={weeks}
                    cell={cell}
                    byDay={byDay}
                    steps={steps}
                    shadeOf={shadeOf}
                    empty={wellOn(ink)}
                    ring={ink.ink3}
                  />
                  {sel >= 0 ? (
                    <Ring left={Math.floor(sel / 7) * pitch} top={(sel % 7) * pitch} size={cell} color={ink.ink} />
                  ) : null}
                </View>
              </GestureDetector>
            </View>
          </ScrollView>
        </View>
      </View>
      {selected ? <Readout text={labelOf(selected)} /> : null}
      <View style={styles.footer}>
        <Text variant="caption" tone="ink3" style={styles.small}>
          {caption}
        </Text>
        <HeatLegend steps={steps} fmt={fmt.short} fill={fill} swatch={12} whole={config.aggregate === "count"} />
      </View>
    </View>
  );
}

/** The year's cells, a column per week. Drawn again only when the data or the size changes, never on a tap. */
const YearCells = memo(function YearCells({
  start,
  first,
  today,
  weeks,
  cell,
  byDay,
  steps,
  shadeOf,
  empty,
  ring,
}: {
  start: string;
  first: string;
  today: string;
  weeks: number;
  cell: number;
  byDay: Map<string, DayBucket>;
  steps: number[];
  shadeOf: (level: number, count: number) => HeatShade | null;
  empty: string;
  ring: string;
}) {
  const size = { width: cell, height: cell };
  return (
    <View style={[styles.columns, { gap: GAP }]}>
      {Array.from({ length: weeks }, (_, w) => (
        <View key={w} style={{ gap: GAP }}>
          {Array.from({ length: 7 }, (_, d) => {
            const day = addLocalDays(start, w * 7 + d);
            if (day < first || day > today) return <View key={day} style={size} />;
            const entry = byDay.get(day);
            const shade = shadeOf(entry ? heatLevel(amountOf(entry), steps) : 0, steps.length);
            return (
              <View
                key={day}
                testID={`heat-${day}`}
                style={[
                  styles.yearCell,
                  size,
                  { backgroundColor: shade?.bg ?? empty },
                  day === today ? { borderWidth: 1, borderColor: ring } : null,
                ]}
              />
            );
          })}
        </View>
      ))}
    </View>
  );
});

// ---- weekday x hour --------------------------------------------------------------------------------------------------

function HourHeat({
  config,
  cells,
  fmt,
  fill,
}: {
  config: Config;
  cells: WeekdayHourBucket[];
  fmt: HeatFmt;
  fill?: string;
}) {
  const [width, setWidth] = useState(0);
  // Both resolutions have their own scale, since a bin holds three hours' worth.
  const bin: 1 | 3 = width >= HOURLY_MIN ? 1 : 3;
  return (
    <View
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      style={styles.block}
      testID="heatmap-hours"
    >
      {width > 0 ? (
        <HourGrid key={bin} config={config} cells={cells} fmt={fmt} fill={fill} bin={bin} width={width} />
      ) : null}
    </View>
  );
}

function HourGrid({
  config,
  cells,
  fmt,
  fill,
  bin,
  width,
}: {
  config: Config;
  cells: WeekdayHourBucket[];
  fmt: HeatFmt;
  fill?: string;
  bin: 1 | 3;
  width: number;
}) {
  const ink = useInk();
  const shadeOf = useHeatShade(fill);
  const [selected, setSelected] = useState<{ d: number; i: number } | null>(null);
  const cols = 24 / bin;
  const gap = bin === 1 ? GAP : SPACE.xs;
  const cell = Math.max(4, (width - HOUR_LABELS - (cols - 1) * gap) / cols);
  const pitch = cell + gap;
  const grid = useMemo(() => hourGrid(cells, bin), [cells, bin]);
  const steps = useMemo(
    () =>
      heatThresholds(
        config.thresholds?.map((t) => t * bin),
        grid.flat(),
        config.aggregate === "count",
      ),
    [config.thresholds, config.aggregate, grid, bin],
  );

  const labelOf = (d: number, i: number) =>
    `${HEATMAP_WEEKDAYS[d]} ${spanLabel(i * bin, i * bin + bin)}: ${grid[d][i] ? fmt.full(grid[d][i]) : "nothing"}`;
  const pick = useCallback(
    (x: number, y: number) => {
      const at = cellAt(x, y, pitch, cols, 7);
      if (!at) return;
      haptic.selection();
      setSelected((s) => (s && s.d === at.row && s.i === at.col ? null : { d: at.row, i: at.col }));
    },
    [pitch, cols],
  );
  const tap = useMemo(
    () =>
      Gesture.Tap()
        .withTestId("heatmap-hours-tap")
        .maxDistance(TAP_SLOP)
        .runOnJS(true)
        .onEnd((e, ok) => {
          if (ok) pick(e.x, e.y);
        }),
    [pick],
  );

  let best = { d: 0, i: 0, v: 0 };
  for (let d = 0; d < 7; d++) for (let i = 0; i < cols; i++) if (grid[d][i] > best.v) best = { d, i, v: grid[d][i] };
  const summary = `By weekday and hour.${best.v ? ` Busiest ${labelOf(best.d, best.i)}.` : ""}`;

  return (
    <>
      <View style={[styles.hourHead, { marginLeft: HOUR_LABELS }]} importantForAccessibility="no-hide-descendants">
        {Array.from({ length: cols }, (_, i) =>
          bin === 3 || i % 3 === 0 ? (
            <Text
              key={i}
              variant="caption"
              tone="ink3"
              numberOfLines={1}
              style={[styles.axis, styles.month, { left: i * pitch }]}
            >
              {hourLabel(i * bin)}
            </Text>
          ) : null,
        )}
      </View>
      <View style={styles.hourBody}>
        <View style={{ width: HOUR_LABELS, gap }} importantForAccessibility="no-hide-descendants">
          {HEATMAP_WEEKDAYS.map((d) => (
            <Text key={d} variant="caption" tone="ink3" style={[styles.axis, { height: cell, lineHeight: cell }]}>
              {d}
            </Text>
          ))}
        </View>
        <GestureDetector gesture={tap}>
          <View accessible accessibilityLabel={summary} testID={`heatmap-hours-${bin}`} style={{ gap }}>
            <HourCells
              grid={grid}
              steps={steps}
              cell={cell}
              gap={gap}
              bin={bin}
              shadeOf={shadeOf}
              empty={wellOn(ink)}
            />
            {selected ? <Ring left={selected.i * pitch} top={selected.d * pitch} size={cell} color={ink.ink} /> : null}
          </View>
        </GestureDetector>
      </View>
      {selected ? <Readout text={labelOf(selected.d, selected.i)} /> : null}
      <View style={styles.legendEnd}>
        <HeatLegend steps={steps} fmt={fmt.short} fill={fill} swatch={12} whole={config.aggregate === "count"} />
      </View>
    </>
  );
}

const HourCells = memo(function HourCells({
  grid,
  steps,
  cell,
  gap,
  bin,
  shadeOf,
  empty,
}: {
  grid: number[][];
  steps: number[];
  cell: number;
  gap: number;
  bin: 1 | 3;
  shadeOf: (level: number, count: number) => HeatShade | null;
  empty: string;
}) {
  const size = { width: cell, height: cell, borderRadius: bin === 1 ? 3 : 6 };
  return grid.map((row, d) => (
    <View key={d} style={[styles.columns, { gap }]}>
      {row.map((v, i) => (
        <View
          key={i}
          testID={`heat-${d}-${i}`}
          style={[styles.hourCell, size, { backgroundColor: shadeOf(heatLevel(v, steps), steps.length)?.bg ?? empty }]}
        />
      ))}
    </View>
  ));
});

// ---- shared ----------------------------------------------------------------------------------------------------------

/** The ring on the tapped cell, drawn over the grid so the cells never redraw for it. */
function Ring({ left, top, size, color }: { left: number; top: number; size: number; color: string }) {
  return (
    <View
      pointerEvents="none"
      testID="heat-selected"
      style={[styles.ring, { left: left - 2, top: top - 2, width: size + 4, height: size + 4, borderColor: color }]}
    />
  );
}

function Readout({ text }: { text: string }) {
  return (
    <Text variant="caption" tone="ink2" testID="heat-readout" accessibilityLiveRegion="polite">
      {text}
    </Text>
  );
}

export const heatmapView = defineView("heatmap", {
  skeleton: () => ({ lines: 4 }),
  Render: HeatmapView,
});

const styles = StyleSheet.create({
  empty: { textAlign: "center", paddingVertical: SPACE.lg },
  block: { gap: SPACE.sm },
  grow: { flex: 1, minWidth: 0 },
  yearRow: { flexDirection: "row", gap: SPACE.sm },
  yearDays: { flexShrink: 0 },
  axis: { fontSize: TYPE.xs },
  months: { height: 16, marginBottom: GAP },
  month: { position: "absolute", top: 0, width: 40 },
  columns: { flexDirection: "row" },
  yearCell: { borderRadius: 3, borderCurve: "continuous" },
  hourHead: { height: 16, marginBottom: SPACE.xs },
  hourBody: { flexDirection: "row" },
  hourCell: { borderCurve: "continuous" },
  ring: { position: "absolute", borderWidth: 1.5, borderRadius: 5, borderCurve: "continuous" },
  footer: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "flex-end",
    justifyContent: "space-between",
    columnGap: SPACE.md,
    rowGap: SPACE.md - 4,
    paddingTop: SPACE.sm,
  },
  small: { fontSize: TYPE.sm },
  legendEnd: { alignItems: "flex-end", paddingTop: SPACE.sm },
});
