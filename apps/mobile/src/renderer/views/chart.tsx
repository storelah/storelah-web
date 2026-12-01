// chart (web ChartComponent.tsx): an aggregate per bucket as bars, a line or a pie, on victory-native / Skia. With
// `series` (bar or line) the buckets split into up to six series: stacked or side-by-side bars, or one line each, named
// by a legend. Colours come from seriesColors (white on a colour card, drawn on its glass well); hold to scrub a
// bucket's exact figures. VoiceOver reads a text summary in place of the canvas (charts/model.ts).
import { Fragment, useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { useFont } from "@shopify/react-native-skia";
import { Area, Bar, BarGroup, Line, Pie, PolarChart, StackedBar } from "victory-native";

import type { FieldLike } from "@storelah/shared/domain/dto";

import { shortNumber, shortValue } from "@storelah/shared/format";
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";
import { donutCenter, fitFontSize, scaledMeasure } from "@storelah/shared/render/donut";
import { seriesColors } from "@storelah/shared/theme/chart";

import { Text } from "@/ui/Text";
import { SPACE, cardLook, useTheme } from "@/ui/tokens";

import { CardTitle } from "../CardParts";
import { CartesianPlot } from "../charts/CartesianPlot";
import { chartModel, chartSummary, pieSlices, readouts, type ChartModel, type Fmt } from "../charts/model";
import { useChartInk } from "../charts/ink";
import { BarTracks, barWidthOf, ChartEmpty, Legend } from "../charts/parts";
import { ColorCard, fillOf, GlassWell } from "../ColorCard";
import { defineView, type ViewProps } from "./view";

function ChartView({ data, ctx }: ViewProps<ConfigOf<"chart">, ComponentDataByType["chart"]>) {
  const { config } = ctx;
  const fill = fillOf(config, ctx.colors);
  const onColor = !!fill;
  const colors = seriesColors(ctx.colors, onColor);
  const field = config.y.aggregate !== "count" ? ctx.field(config.y.field) : undefined;
  const fmt: Fmt = (n) => (field ? shortValue(n, field) : shortNumber(n));
  const model = useMemo(() => chartModel(config, data, colors), [config, data, colors]);
  // A pie's gaps are the card's own fill: the colour, or the plain card's in the app's scheme.
  const plain = cardLook(useTheme().ink).fill;
  return (
    <ColorCard fill={fill} testID={`card-${ctx.componentId}`}>
      {/* The title says what is plotted and the legend names the series: no "sum of amount by date (week)" hint. */}
      <CardTitle title={ctx.title} />
      {model.empty ? (
        <ChartEmpty>No data yet.</ChartEmpty>
      ) : (
        <GlassWell on={onColor}>
          <ChartPlot model={model} colors={colors} fmt={fmt} onColor={onColor} gap={fill ?? plain} field={field} />
        </GlassWell>
      )}
    </ColorCard>
  );
}

/**
 * The plot of a non-empty chart model without its card: bars or a line on victory-native, or a pie ring with its
 * legend, read to VoiceOver as its text summary. A chart card draws it under its title; a designed view's chart block
 * (custom.tsx) draws it inside its own card. `gap`: the colour between pie slices (the card's fill). `field`: the
 * plotted number or currency field (none for a count), for the pie's compact centre total.
 */
export function ChartPlot({
  model,
  colors,
  fmt,
  onColor,
  gap,
  field,
}: {
  model: ChartModel;
  colors: string[];
  fmt: Fmt;
  onColor: boolean;
  gap: string;
  field?: Pick<FieldLike, "type" | "options">;
}) {
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={chartSummary(model, fmt)}
      testID="chart-body"
      style={styles.body}
    >
      {model.kind === "pie" ? (
        <PieBody model={model} colors={colors} gap={gap} field={field} />
      ) : (
        <CartesianBody model={model} fmt={fmt} onColor={onColor} />
      )}
    </View>
  );
}

function CartesianBody({ model, fmt, onColor }: { model: ChartModel; fmt: Fmt; onColor: boolean }) {
  const ink = useChartInk(onColor);
  const keys = model.series.map((s) => s.key);
  const lines = model.kind === "line";
  return (
    <>
      <CartesianPlot
        key={keys.join()}
        rows={model.rows}
        yKeys={keys}
        short={model.short}
        readouts={readouts(model, fmt)}
        ink={ink}
        axisLabel={(n) => shortNumber(n).short}
        bars={!lines}
        dots={lines ? model.series.map((s) => ({ key: s.key, color: s.color })) : []}
      >
        {({ points, chartBounds, baseline, animate }) => {
          const first = points[model.series[0].key];
          if (lines) {
            return model.series.map((s) => (
              <Fragment key={s.key}>
                {model.layout === "single" ? (
                  <Area
                    points={points[s.key]}
                    y0={baseline}
                    curveType="natural"
                    color={s.color}
                    opacity={onColor ? 0.12 : 0.08}
                    animate={animate}
                  />
                ) : null}
                <Line
                  points={points[s.key]}
                  curveType="natural"
                  color={s.color}
                  strokeWidth={2.5}
                  strokeCap="round"
                  animate={animate}
                />
              </Fragment>
            ));
          }
          if (model.layout === "grouped") {
            const width = barWidthOf(first, chartBounds, model.series.length);
            return (
              <>
                <BarTracks points={first} chartBounds={chartBounds} width={width} color={ink.track} />
                <BarGroup chartBounds={chartBounds} barWidth={width / model.series.length} roundedCorners={corners(4)}>
                  {model.series.map((s) => (
                    <BarGroup.Bar key={s.key} points={points[s.key]} color={s.color} animate={animate} />
                  ))}
                </BarGroup>
              </>
            );
          }
          const width = barWidthOf(first, chartBounds);
          return (
            <>
              <BarTracks points={first} chartBounds={chartBounds} width={width} color={ink.track} />
              {model.layout === "stacked" ? (
                <StackedBar
                  points={model.series.map((s) => points[s.key])}
                  chartBounds={chartBounds}
                  barWidth={width}
                  colors={model.series.map((s) => s.color)}
                  barOptions={({ isTop }) => (isTop ? { roundedCorners: corners(width / 2) } : {})}
                />
              ) : (
                <Bar
                  points={first}
                  chartBounds={chartBounds}
                  barWidth={width}
                  color={model.series[0].color}
                  roundedCorners={corners(width / 2)}
                  animate={animate}
                />
              )}
            </>
          );
        }}
      </CartesianPlot>
      {model.series.length > 1 ? (
        <Legend items={model.series.map((s) => ({ label: s.label, color: s.color }))} />
      ) : null}
    </>
  );
}

/** Rounded top corners, at most the web's 8 px and never more than half the bar. */
const corners = (max: number) => {
  const r = Math.max(0, Math.min(8, max));
  return { topLeft: r, topRight: r };
};

const PIE_SIZE = 180;
/** The hole's share of the ring (Pie.Chart's innerRadius). */
const PIE_HOLE = 0.62;
/** The centre figure's face (the title variant's), measured at REF_SIZE: widths scale with the size. */
const SEMIBOLD = require("../../../assets/fonts/Geist-SemiBold.ttf");
const REF_SIZE = 24;

/**
 * A ring of slices with gaps between them, the total in the middle, and a legend with each slice's share. The total is
 * compact ("RM 809", "RM 1.2K"; donutCenterValue) at the largest size that fits the hole; the legend and VoiceOver
 * keep the exact figures.
 */
function PieBody({
  model,
  colors,
  gap,
  field,
}: {
  model: ChartModel;
  colors: string[];
  gap: string;
  field?: Pick<FieldLike, "type" | "options">;
}) {
  const slices = pieSlices(model, colors).filter((s) => s.amount > 0);
  // Only a sum or a count has a total (donutCenter): an average or a minimum per slice leaves the hole empty.
  const total = donutCenter(
    model.aggregate,
    slices.map((s) => s.amount),
    field,
  );
  const font = useFont(SEMIBOLD, REF_SIZE);
  // Until the face loads, a generous estimate (0.62 em a character) so the first frame never overflows.
  const width = total == null ? 0 : font ? font.measureText(total).width : total.length * REF_SIZE * 0.62;
  const size = fitFontSize(scaledMeasure(width, REF_SIZE), PIE_SIZE * PIE_HOLE);
  return (
    <View style={styles.pie}>
      <View style={styles.ring}>
        <PolarChart data={slices} labelKey="label" valueKey="amount" colorKey="color">
          <Pie.Chart innerRadius={`${PIE_HOLE * 100}%`} startAngle={-90}>
            {() => (
              <>
                <Pie.Slice />
                <Pie.SliceAngularInset angularInset={{ angularStrokeWidth: 3, angularStrokeColor: gap }} />
              </>
            )}
          </Pie.Chart>
        </PolarChart>
        {total != null ? (
          <View style={styles.center} pointerEvents="none">
            {/* Sized to the hole (fitFontSize), so it never grows with Dynamic Type; the legend keeps the scalable
                figures. Bold Text leaves it as it is: Geist has no weight above SemiBold. */}
            <Text
              variant="title"
              tabular
              numberOfLines={1}
              allowFontScaling={false}
              style={{ fontSize: size, lineHeight: Math.round(size * 1.2) }}
              testID="pie-total"
            >
              {total}
            </Text>
            <Text variant="caption" tone="ink3" allowFontScaling={false} testID="pie-total-label">
              total
            </Text>
          </View>
        ) : null}
      </View>
      <Legend items={slices.map((s) => ({ label: s.label, color: s.color, note: `${s.share}%` }))} />
    </View>
  );
}

export const chartView = defineView("chart", {
  skeleton: () => ({ lines: 4 }),
  Render: ChartView,
});

const styles = StyleSheet.create({
  body: { gap: SPACE.sm + 4 },
  pie: { alignItems: "center", gap: SPACE.md - 4 },
  ring: { width: PIE_SIZE, height: PIE_SIZE },
  center: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
  },
});
