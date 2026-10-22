// goal (web GoalComponent.tsx): the figure so far against a target (or a limit), as a track, a ring or a half-dial,
// with what is left of a limit (or how far over) and a verdict chip; "N to go" is not shown, "2 of 4" already says it.
// The corner names the period only when the title does not, and the inner label shows only when the title does not
// already say it. With a pace, a tick marks where an even pace would have it by today and the
// verdict compares against it. Verdict, pace and meter tone come from @storelah/shared/render/goal. On Home's glance
// it is the shared card (GlanceCard: StatCard) with the verdict as the badge in the title's corner, with no period
// there, and not a chip.
import { StyleSheet, View } from "react-native";

import { shortNumber, shortValue } from "@storelah/shared/format";
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";
import { GOAL_METER, GOAL_PERIOD, goalPace, goalStatus } from "@storelah/shared/render/goal";
import { labelBesides, periodHint } from "@storelah/shared/render/titles";

import { Chip } from "@/ui/Chip";
import { Text } from "@/ui/Text";
import { FONTS, GLANCE, SPACE, TYPE, WIDGET } from "@/ui/tokens";

import { CardTitle, figureStyles } from "../CardParts";
import { ColorCard, fillOf } from "../ColorCard";
import { useGlance } from "../glance";
import { StatusBadge } from "../blocks/StatusBadge";
import { GlanceCard } from "../widgets/GlanceCard";
import { Gauge, Ring, Track } from "../Meters";
import { defineView, type ViewProps } from "./view";

function GoalView({ data: { value, pace }, ctx }: ViewProps<ConfigOf<"goal">, ComponentDataByType["goal"]>) {
  const { config } = ctx;
  const glance = useGlance();
  const field = config.aggregate !== "count" ? ctx.field(config.field) : undefined;
  const style = config.style ?? "bar";
  const direction = config.direction ?? "up";
  const shownPace = goalPace(config, pace);
  const status = goalStatus(value, config.target, direction, shownPace);
  const amount = (n: number) => (config.aggregate === "count" || !field ? shortNumber(n) : shortValue(n, field)).short;
  const pct = `${Math.round(status.ratio * 100)}%`;
  const meter = GOAL_METER[status.tone];
  // A limit says what is left (or how far over); a target needs nothing more than "2 of 4" and the verdict.
  const rest =
    direction === "down"
      ? status.remaining >= 0
        ? `${amount(status.remaining)} left`
        : `${amount(-status.remaining)} over`
      : null;
  const shownLabel = labelBesides(config.label, ctx.title);
  // On a glance the verdict is in the title's corner instead.
  const chip = status.verdict && !glance ? <Chip tone={status.tone}>{status.verdict}</Chip> : null;
  const label = shownLabel ? (
    <Text variant="eyebrow" numberOfLines={1}>
      {shownLabel}
    </Text>
  ) : null;
  const marker = shownPace ?? undefined;
  // One sentence for VoiceOver: the meters themselves are hidden from it.
  const spoken = [
    `${amount(value)} ${direction === "down" ? "of" : "out of"} ${amount(config.target)}`,
    pct,
    rest,
    status.verdict,
    shownPace != null ? `expected by today ${Math.round(shownPace * 100)}%` : null,
  ]
    .filter(Boolean)
    .join(", ");

  let body;
  if (style === "ring") {
    body = (
      <View style={styles.ringRow}>
        <View>
          <Ring ratio={status.ratio} tone={meter} marker={marker} size={72} />
          <View style={styles.center} pointerEvents="none">
            <Text variant="label" tabular>
              {pct}
            </Text>
          </View>
        </View>
        <View style={styles.grow}>
          {label}
          <Figure value={amount(value)} of={`of ${amount(config.target)}`} size="mid" glance={glance} />
          {rest ? (
            <Text variant="caption" tone="ink3" numberOfLines={1}>
              {rest}
            </Text>
          ) : null}
          {chip}
        </View>
      </View>
    );
  } else if (style === "gauge") {
    body = (
      <View style={styles.gauge}>
        <View>
          <Gauge ratio={status.ratio} tone={meter} marker={marker} width={200} />
          <View style={[styles.center, styles.gaugePct]} pointerEvents="none">
            <Text tabular style={styles.gaugeText}>
              {pct}
            </Text>
          </View>
        </View>
        <View style={styles.gaugeBelow}>
          {label}
          <Figure value={amount(value)} of={`of ${amount(config.target)}`} size="plain" glance={glance} centered />
          <View style={styles.wrap}>
            {chip}
            {rest ? (
              <Text variant="caption" tone="ink3">
                {rest}
              </Text>
            ) : null}
          </View>
        </View>
      </View>
    );
  } else {
    body = (
      <View style={[styles.bar, glance && styles.glanceBar]}>
        <View style={[styles.barHead, glance && styles.glanceHead]}>
          <View style={styles.grow}>
            {label}
            <Figure
              value={amount(value)}
              of={`${direction === "down" ? "of" : "/"} ${amount(config.target)}`}
              size="big"
              glance={glance}
            />
          </View>
          {chip ? <View style={glance ? undefined : styles.chip}>{chip}</View> : null}
        </View>
        <Track ratio={status.ratio} tone={meter} marker={marker} />
        <Text variant="caption" tone="ink3">
          {`${pct}${rest ? ` · ${rest}` : ""}${shownPace != null ? ` · expected by today ${Math.round(shownPace * 100)}%` : ""}`}
        </Text>
      </View>
    );
  }

  const meters = (
    <View
      style={glance ? styles.glanceBottom : styles.bottom}
      accessible
      accessibilityLabel={spoken}
      testID="goal-body"
    >
      {body}
    </View>
  );
  if (glance) {
    return (
      <GlanceCard
        fill={fillOf(config, ctx.colors)}
        testID={`card-${ctx.componentId}`}
        title={ctx.title}
        status={status.verdict ? <StatusBadge label={status.verdict} tone={status.tone} /> : null}
      >
        {meters}
      </GlanceCard>
    );
  }
  return (
    <ColorCard fill={fillOf(config, ctx.colors)} testID={`card-${ctx.componentId}`}>
      <CardTitle title={ctx.title} hint={periodHint(ctx.title, config.period, GOAL_PERIOD)} />
      {meters}
    </ColorCard>
  );
}

/**
 * The figure so far and its target ("RM 4.9K" and "/ RM 12K") as two pieces of one wrapping row, never one clipped
 * line: on a half-width tile or at a large text size the target moves under the figure, and the figure shrinks to its
 * width rather than lose its end ("RM 4.9…" read as RM 4.90). On a glance the figure wraps instead of shrinking: Home's
 * sheet fades its cards in and iOS would fit the text to the width it has mid-fade (as summary_card does).
 * `size`: the bar's headline figure, the ring's smaller one, or the gauge's plain line.
 */
function Figure({
  value,
  of,
  size,
  glance,
  centered,
}: {
  value: string;
  of: string;
  size: keyof typeof FIGURE;
  glance: boolean;
  centered?: boolean;
}) {
  return (
    <View style={[styles.figure, centered && styles.figureCentered]} testID="goal-figure">
      <Text
        tabular={size !== "plain"}
        style={[FIGURE[size], styles.figurePart]}
        numberOfLines={glance ? undefined : 1}
        adjustsFontSizeToFit={!glance}
        testID="goal-value"
      >
        {value}
      </Text>
      <Text tone="ink3" style={[styles.of, styles.figurePart]} testID="goal-target">
        {of}
      </Text>
    </View>
  );
}

export const goalView = defineView("goal", {
  skeleton: () => ({ lines: 2 }),
  Render: GoalView,
});

const styles = StyleSheet.create({
  bottom: { marginTop: "auto" },
  grow: { flex: 1, minWidth: 0, gap: SPACE.xs },
  of: { fontSize: TYPE.md },
  figure: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: SPACE.xs },
  figureCentered: { justifyContent: "center" },
  figurePart: { flexShrink: 1 },
  center: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  ringRow: { flexDirection: "row", alignItems: "center", gap: SPACE.md },
  gauge: { alignItems: "center" },
  gaugePct: { justifyContent: "flex-start", paddingTop: 68 },
  gaugeText: { fontFamily: FONTS.regular, fontSize: 28, lineHeight: 34 },
  gaugeBelow: { marginTop: -SPACE.lg, alignItems: "center", gap: SPACE.sm },
  wrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: SPACE.sm },
  bar: { gap: SPACE.md - 4 },
  barHead: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: SPACE.md - 4 },
  chip: { paddingBottom: 6 },
  // On a glance the card sets its own spacing (renderer/glance.ts): the figure a little under the title, its chip
  // level with its top as the budget card's is, and the track a glance gap below.
  glanceBottom: { marginTop: SPACE.xs - WIDGET.card.bodyGap },
  glanceBar: { gap: GLANCE.gap },
  glanceHead: { alignItems: "flex-start" },
});

const FIGURE = { big: figureStyles.big, mid: figureStyles.mid, plain: styles.of };
