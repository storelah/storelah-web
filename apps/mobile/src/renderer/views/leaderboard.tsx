// leaderboard (web LeaderboardComponent.tsx): the top groups by an aggregate, largest first, each with its rank, its
// value (money or a unit when the field has one) and a bar proportional to the leader. Period hint, labels and bar
// lengths come from @storelah/shared/render/leaderboard.
import { StyleSheet, View } from "react-native";

import { shortNumber, shortValue } from "@storelah/shared/format";
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";
import { LEADERBOARD_PERIOD, leaderLabel, leaderRatios } from "@storelah/shared/render/leaderboard";
import { periodHint } from "@storelah/shared/render/titles";

import { Text } from "@/ui/Text";
import { FONTS, RADII, SPACE, TYPE, useAppTheme, useInk } from "@/ui/tokens";

import { CardTitle, Short } from "../CardParts";
import { ColorCard, fillOf } from "../ColorCard";
import { Track } from "../Meters";
import { defineView, type ViewProps } from "./view";

function LeaderboardView({
  data: points,
  ctx,
}: ViewProps<ConfigOf<"leaderboard">, ComponentDataByType["leaderboard"]>) {
  const { config } = ctx;
  const theme = useAppTheme();
  const ink = useInk();
  const field = config.aggregate !== "count" ? ctx.field(config.field) : undefined;
  const shown = (n: number) => (config.aggregate === "count" || !field ? shortNumber(n) : shortValue(n, field));
  const ratios = leaderRatios(points);
  return (
    <ColorCard fill={fillOf(config, ctx.colors)} testID={`card-${ctx.componentId}`}>
      <CardTitle title={ctx.title} hint={periodHint(ctx.title, config.period ?? "all", LEADERBOARD_PERIOD)} />
      {points.length === 0 ? (
        <Text variant="label" tone="ink3" style={styles.empty}>
          No entries yet.
        </Text>
      ) : (
        <View style={styles.list} accessibilityRole="list">
          {points.map(({ label, value: n }, i) => {
            const value = shown(n);
            const first = i === 0;
            return (
              <View
                key={`${label}-${i}`}
                style={styles.row}
                accessible
                accessibilityLabel={`${i + 1}. ${leaderLabel(label)}, ${value.full}`}
                testID={`leader-${i}`}
              >
                <View style={[styles.rank, { backgroundColor: first ? theme.data : ink.surface }]}>
                  <Text tabular style={[styles.rankText, { color: first ? theme.dataInk : ink.ink2 }]}>
                    {String(i + 1)}
                  </Text>
                </View>
                <View style={styles.grow}>
                  <View style={styles.line}>
                    <Text variant="label" style={styles.label} numberOfLines={1}>
                      {leaderLabel(label)}
                    </Text>
                    <Short {...value} variant="label" />
                  </View>
                  <View style={styles.track}>
                    <Track ratio={ratios[i]} size="sm" notches={false} />
                  </View>
                </View>
              </View>
            );
          })}
        </View>
      )}
    </ColorCard>
  );
}

export const leaderboardView = defineView("leaderboard", {
  skeleton: () => ({ lines: 5 }),
  Render: LeaderboardView,
});

const styles = StyleSheet.create({
  empty: { textAlign: "center", paddingVertical: SPACE.lg },
  list: { gap: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: SPACE.md - 4 },
  rank: { width: 28, height: 28, borderRadius: RADII.pill, alignItems: "center", justifyContent: "center" },
  rankText: { fontFamily: FONTS.medium, fontSize: TYPE.sm, lineHeight: 16 },
  grow: { flex: 1, minWidth: 0, gap: 6 },
  line: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: SPACE.md - 4 },
  label: { flexShrink: 1, fontFamily: FONTS.regular },
  track: { marginHorizontal: -10 },
});
