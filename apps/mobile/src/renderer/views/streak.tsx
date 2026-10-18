// streak (web StreakComponent.tsx): the current run of days with an entry (or reaching the day's minimum), the best
// run, a chip that says whether today is in, and the last 14 days as dots with today ringed. Wording, the rule and the
// chip come from @storelah/shared/render/streak.
import { StyleSheet, View } from "react-native";

import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";
import { streakBest, streakChip, streakDayName, streakDays, streakRule } from "@storelah/shared/render/streak";

import { Chip } from "@/ui/Chip";
import { Icon } from "@/ui/Icon";
import { Text } from "@/ui/Text";
import { GLANCE, RADII, SPACE, TYPE, useAppTheme, useInk } from "@/ui/tokens";

import { CardTitle, figureStyles } from "../CardParts";
import { ColorCard, fillOf } from "../ColorCard";
import { useGlance } from "../glance";
import { defineView, type ViewProps } from "./view";

function StreakView({
  data: { streak, days, today },
  ctx,
}: ViewProps<ConfigOf<"streak">, ComponentDataByType["streak"]>) {
  const { config } = ctx;
  const theme = useAppTheme();
  const ink = useInk();
  const live = streak.current > 0;
  const chip = streakChip(streak, today);
  const rule = streakRule(config, ctx.field(config.field));
  const unit = `${streakDays(streak.current)}${config.label ? ` of ${config.label}` : ""}`;
  const met = days.filter((d) => d.met).length;
  const glance = useGlance();
  return (
    <ColorCard fill={fillOf(config, ctx.colors)} testID={`card-${ctx.componentId}`}>
      <CardTitle title={ctx.title} hint={rule ?? undefined} />
      <View style={[styles.row, glance && styles.glanceRow]}>
        <View style={styles.flame}>
          <View
            style={[
              StyleSheet.absoluteFill,
              styles.flameBg,
              { backgroundColor: live ? ink.warn : ink.surface2 },
              live && styles.tint,
            ]}
          />
          <Icon name="fire" size={26} strokeWidth={1.7} tone={live ? "warn" : "ink3"} />
        </View>
        <View style={styles.grow} accessible accessibilityLabel={`${streak.current} ${unit}. ${streakBest(streak)}`}>
          <Text numberOfLines={1}>
            <Text tabular style={figureStyles.big}>
              {String(streak.current)}
            </Text>
            <Text tone="ink2" style={styles.unit}>
              {` ${unit}`}
            </Text>
          </Text>
          <Text variant="caption" tone="ink3" numberOfLines={1}>
            {streakBest(streak)}
          </Text>
        </View>
        {chip ? <Chip tone={chip.tone}>{chip.text}</Chip> : null}
      </View>

      <View
        style={[styles.strip, glance && styles.glanceStrip]}
        accessible
        accessibilityLabel={`Last ${days.length} days: ${met} of ${days.length} counted`}
        testID="streak-strip"
      >
        <View style={styles.dots}>
          {days.map((d) => {
            const dot = <View style={[styles.dot, { backgroundColor: d.met ? theme.data : ink.surface2 }]} />;
            return (
              <View key={d.day} style={styles.cell}>
                {d.day === today ? (
                  <View testID="streak-today" style={[styles.ring, { borderColor: ink.ink3 }]}>
                    {dot}
                  </View>
                ) : (
                  dot
                )}
              </View>
            );
          })}
        </View>
        <View style={styles.ends}>
          <Text variant="caption" tone="ink3" style={styles.small}>
            {days[0] ? streakDayName(days[0].day) : ""}
          </Text>
          <Text variant="caption" tone="ink3" style={styles.small}>
            Today
          </Text>
        </View>
      </View>
    </ColorCard>
  );
}

export const streakView = defineView("streak", {
  skeleton: () => ({ lines: 2 }),
  Render: StreakView,
});

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: SPACE.md - 4 },
  flame: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  flameBg: { borderRadius: RADII.pill },
  tint: { opacity: 0.15 },
  grow: { flex: 1, minWidth: 0 },
  unit: { fontSize: TYPE.md },
  strip: { marginTop: "auto", paddingTop: SPACE.md, gap: SPACE.sm },
  // On a glance the card sets its own spacing (renderer/glance.ts): a little under the title, a gap before the days.
  glanceRow: { marginTop: SPACE.xs },
  glanceStrip: { marginTop: 0, paddingTop: GLANCE.gap, gap: SPACE.xs },
  dots: { flexDirection: "row", gap: 3 },
  cell: { flex: 1, alignItems: "center", justifyContent: "center" },
  // Capped both ways: with the width alone capped, the height still came from the uncapped width (an oval).
  dot: { width: "100%", maxWidth: 18, maxHeight: 18, aspectRatio: 1, borderRadius: RADII.pill },
  ring: {
    width: "100%",
    maxWidth: 22,
    maxHeight: 22,
    aspectRatio: 1,
    padding: 1.5,
    borderWidth: 1.5,
    borderRadius: RADII.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  ends: { flexDirection: "row", justifyContent: "space-between" },
  small: { fontSize: TYPE.xs },
});
