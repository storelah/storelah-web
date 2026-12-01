// burndown (web BurndownComponent.tsx): a budget being used up. Above the plot, what is left (red once over) with what
// is spent and a verdict chip; below, the running total day by day (solid, up to today, a faint fill under it) beside
// an even-pace line (dashed unless config.paceStyle is "solid") from the first day to the budget. Pace, series and verdict come from
// @storelah/shared/render/burndown; hold to scrub a day's spend against the even pace. On Home's glance, the shared
// card (GlanceCard: StatCard): the verdict as the badge in the title's corner (no budget amount there), what is left
// with " left" after it, one line ("RM 53 spent of RM 3K") and the compact GlancePlot under it.
import { StyleSheet, View } from "react-native";
import { DashPathEffect } from "@shopify/react-native-skia";
import { Area, Line } from "victory-native";

import { compactValue, shortNumber, shortValue } from "@storelah/shared/format";
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";
import { burndownHint, burndownSeries, burndownVerdict, paceDash } from "@storelah/shared/render/burndown";
import { REFERENCE_LINE, seriesColors } from "@storelah/shared/theme/chart";

import { Chip } from "@/ui/Chip";
import { Text } from "@/ui/Text";
import { GLANCE_TEXT, SPACE, WIDGET, useTheme } from "@/ui/tokens";

import { CardTitle, figureStyles } from "../CardParts";
import { CartesianPlot } from "../charts/CartesianPlot";
import { GlancePlot } from "../charts/GlancePlot";
import { useChartInk } from "../charts/ink";
import { axisLabels, burndownSummary, type Fmt, type PlotRow } from "../charts/model";
import { ColorCard, fillOf, GlassWell, ON_COLOR_STATUS } from "../ColorCard";
import { useGlance } from "../glance";
import { StatusBadge } from "../blocks/StatusBadge";
import { GlanceCard } from "../widgets/GlanceCard";
import { defineView, type ViewProps } from "./view";

/** The day of the month of a YYYY-MM-DD day, as a glance's axis writes it ("16"). */
const dayOfMonth = (day: string | undefined) => (day ? String(Number(day.slice(8, 10))) : "");

function BurndownView({
  data: { range, days },
  ctx,
}: ViewProps<ConfigOf<"burndown">, ComponentDataByType["burndown"]>) {
  const { config } = ctx;
  const glance = useGlance();
  const fill = fillOf(config, ctx.colors);
  const onColor = !!fill;
  const ink = useChartInk(onColor);
  const page = useTheme();
  const field = ctx.field(config.field);
  const round = (v: number) => Math.round(v * 100) / 100;
  const fmt: Fmt = (v) => (field ? shortValue(round(v), field) : shortNumber(round(v)));
  const { pace, spent, dates, actual, ideal } = burndownSeries(config.budget, range, ctx.today, days);
  const { full, short } = axisLabels(dates);
  // The line turns warn or bad once the pace or the total runs past the budget: on the page, the scheme's own.
  const status = onColor ? ON_COLOR_STATUS : { warn: page.ink.warn, bad: page.ink.bad };
  const lineColor = pace.tone === "ok" ? seriesColors(ctx.colors, onColor)[0] : status[pace.tone];
  const verdict = burndownVerdict(pace, config.budget, (v) => fmt(v).short);
  const rows: PlotRow[] = dates.map((_, i) => ({ i, s0: actual[i], s1: ideal[i] }));
  const top = Math.max(config.budget, ...actual.map((v) => v ?? 0));
  const readouts = full.map((day, i) =>
    actual[i] == null
      ? `${day} · even pace ${fmt(ideal[i]).full}`
      : `${day} · ${fmt(actual[i]).full} spent · even pace ${fmt(ideal[i]).full}`,
  );
  const left = fmt(Math.abs(pace.left));
  // The even pace is a target, not data: dashed unless the app asks for a solid line.
  const dash = paceDash(config.paceStyle);
  if (glance) {
    return (
      <GlanceCard
        fill={fill}
        testID={`card-${ctx.componentId}`}
        title={ctx.title}
        status={
          // "Not started" (nothing elapsed yet) judges nothing: grey, not the ok green.
          <StatusBadge label={verdict} tone={pace.tone === "ok" && pace.elapsed === 0 ? "neutral" : pace.tone} />
        }
        value={left.short}
        valueFull={left.full}
        unit={pace.left < 0 ? " over" : " left"}
        valueTone={pace.tone === "bad" ? "bad" : "ink"}
      >
        <View
          style={styles.glanceLine}
          accessible
          accessibilityLabel={burndownSummary(pace, config.budget, spent, verdict, fmt)}
          testID="burndown-body"
        >
          {/* One line in whole amounts ("RM 53 spent of RM 3K"): the figure above carries the detail. */}
          <Text tone="ink3" style={GLANCE_TEXT.line} numberOfLines={1} testID="burndown-line">
            {`${compactValue(spent, field)} spent of ${compactValue(config.budget, field)}`}
          </Text>
        </View>
        <GlancePlot
          actual={actual}
          paceEnd={config.budget}
          paceDash={dash}
          top={top}
          color={lineColor}
          reference={onColor ? ink.reference : undefined}
          labels={{
            first: short[0] ?? "",
            today: dayOfMonth(dates[actual.filter((v) => v != null).length - 1]),
            last: dayOfMonth(dates.at(-1)),
          }}
        />
      </GlanceCard>
    );
  }
  return (
    <ColorCard fill={fill} testID={`card-${ctx.componentId}`}>
      <CardTitle title={ctx.title} hint={burndownHint(fmt(config.budget).short, ctx.title)} />
      <View
        style={styles.head}
        accessible
        accessibilityLabel={burndownSummary(pace, config.budget, spent, verdict, fmt)}
        testID="burndown-body"
      >
        <View style={styles.grow}>
          <Text tabular tone={pace.tone === "bad" ? "bad" : "ink"} style={figureStyles.big} testID="burndown-left">
            {left.short}
          </Text>
          <Text variant="caption" tone="ink3">
            {`${pace.left < 0 ? "over budget" : "left"} · ${fmt(spent).short} spent`}
          </Text>
        </View>
        <Chip tone={pace.tone}>{verdict}</Chip>
      </View>
      <GlassWell on={onColor}>
        <CartesianPlot
          rows={rows}
          yKeys={["s0", "s1"]}
          short={short}
          readouts={readouts}
          ink={ink}
          axisLabel={(n) => shortNumber(n).short}
          yDomain={[0, top]}
          dots={[{ key: "s0", color: lineColor }]}
        >
          {({ points, baseline, animate }) => (
            <>
              <Area
                points={points.s0}
                y0={baseline}
                color={lineColor}
                opacity={onColor ? 0.12 : 0.08}
                animate={animate}
              />
              {/* A target, not data: a light neutral, thin and dashed, under the running total. */}
              <Line points={points.s1} color={ink.reference} strokeWidth={REFERENCE_LINE.width}>
                {dash ? <DashPathEffect intervals={dash} /> : null}
              </Line>
              <Line points={points.s0} color={lineColor} strokeWidth={2.5} strokeCap="round" animate={animate} />
            </>
          )}
        </CartesianPlot>
      </GlassWell>
    </ColorCard>
  );
}

export const burndownView = defineView("burndown", {
  skeleton: () => ({ lines: 4 }),
  Render: BurndownView,
});

const styles = StyleSheet.create({
  head: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: SPACE.sm,
  },
  grow: { gap: SPACE.xs },
  // On a glance the line sits straight under the figure, as before the shared card: not the card's body gap below it.
  glanceLine: { marginTop: -WIDGET.card.bodyGap },
});
