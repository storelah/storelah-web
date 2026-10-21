// summary_card (web SummaryCard.tsx): the headline figure under its title and, with `compare: "previous"`, a chip with
// the change against the period before. The period shows as a small hint only when the title does not already name it
// ("Total spent" says "This month"; "Spent this month" says nothing more). Hint, comparison wording and the chip come
// from @storelah/shared/render/summary. On Home's glance it is the shared card (GlanceCard: StatCard) with the trend
// in its corner (TrendIndicator: an arrow and "12%", coloured by what it means, so with `goodDirection: "down"`
// spending up is red; none without a previous figure to compare with) and the figure: no chip, no "vs last month"
// line, no period hint.
import { StyleSheet, View } from "react-native";

import { shortNumber, shortValue } from "@storelah/shared/format";
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";
import { compareChip, SUMMARY_PREVIOUS, summaryPeriodHint } from "@storelah/shared/render/summary";

import { Chip } from "@/ui/Chip";
import { Text } from "@/ui/Text";
import { GLANCE, SPACE } from "@/ui/tokens";

import { figureStyles, Short } from "../CardParts";
import { ColorCard, fillOf } from "../ColorCard";
import { TrendIndicator, trendSpoken } from "../blocks/TrendIndicator";
import { useGlance } from "../glance";
import { GlanceCard } from "../widgets/GlanceCard";
import { defineView, type ViewProps } from "./view";

function SummaryCardView({
  data: { value, previous },
  ctx,
}: ViewProps<ConfigOf<"summary_card">, ComponentDataByType["summary_card"]>) {
  const { config } = ctx;
  const glance = useGlance();
  const field = ctx.field(config.field);
  // Shortened from 1,000 up so a long figure fits the tile, as on the web.
  const short = (n: number) => (config.aggregate === "count" || !field ? shortNumber(n) : shortValue(n, field));
  const shown = short(value);
  const compare = config.compare === "previous" && previous != null && config.period !== "all";
  const delta = compare ? compareChip(value, previous, config.goodDirection) : null;
  const before = compare ? short(previous) : null;
  const hint = summaryPeriodHint(ctx.title, config.period);
  if (glance) {
    return (
      <GlanceCard
        fill={fillOf(config, ctx.colors)}
        testID={`card-${ctx.componentId}`}
        title={ctx.title}
        status={
          compare && before ? (
            <TrendIndicator
              current={value}
              previous={previous}
              goodDirection={config.goodDirection}
              label={(t) => `${trendSpoken(t)} on ${SUMMARY_PREVIOUS[config.period]} (${before.full})`}
            />
          ) : null
        }
        value={shown.short}
        valueFull={shown.full}
      />
    );
  }
  return (
    <ColorCard fill={fillOf(config, ctx.colors)} testID={`card-${ctx.componentId}`}>
      <Text variant="eyebrow" numberOfLines={2}>
        {ctx.title}
      </Text>
      <View style={styles.bottom}>
        <Short {...shown} style={figureStyles.big} numberOfLines={1} adjustsFontSizeToFit testID="summary-value" />
        {delta && before ? (
          <View style={styles.compare}>
            <Chip tone={delta.tone} testID="summary-delta">
              {delta.text}
            </Chip>
            <Text
              variant="caption"
              tone="ink3"
              accessibilityLabel={`vs ${SUMMARY_PREVIOUS[config.period]} (${before.full})`}
            >
              {`vs ${SUMMARY_PREVIOUS[config.period]} (${before.short})`}
            </Text>
          </View>
        ) : null}
        {hint ? (
          <Text variant="caption" tone="ink3" testID="summary-period">
            {hint}
          </Text>
        ) : null}
      </View>
    </ColorCard>
  );
}

export const summaryCardView = defineView("summary_card", {
  skeleton: () => ({ lines: 1 }),
  Render: SummaryCardView,
});

const styles = StyleSheet.create({
  bottom: { marginTop: "auto", paddingTop: SPACE.xs, gap: SPACE.xs },
  compare: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: GLANCE.chipGap,
    rowGap: SPACE.xs,
  },
});
