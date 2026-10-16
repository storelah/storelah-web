// summary_card (web SummaryCard.tsx): the headline figure over its period and, with `compare: "previous"`, a chip with
// the change against the period before. Period wording and the chip come from @storelah/shared/render/summary.
import { StyleSheet, View } from "react-native";

import { shortNumber, shortValue } from "@storelah/shared/format";
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";
import { compareChip, SUMMARY_PERIOD, SUMMARY_PREVIOUS } from "@storelah/shared/render/summary";

import { Chip } from "@/ui/Chip";
import { Text } from "@/ui/Text";
import { FONTS, SPACE } from "@/ui/tokens";

import { figureStyles, Short } from "../CardParts";
import { ColorCard, fillOf } from "../ColorCard";
import { defineView, type ViewProps } from "./view";

function SummaryCardView({
  data: { value, previous },
  ctx,
}: ViewProps<ConfigOf<"summary_card">, ComponentDataByType["summary_card"]>) {
  const { config } = ctx;
  const field = ctx.field(config.field);
  // Shortened from 1,000 up so a long figure fits the tile, as on the web.
  const short = (n: number) => (config.aggregate === "count" || !field ? shortNumber(n) : shortValue(n, field));
  const shown = short(value);
  const sub = `${config.aggregate} · ${SUMMARY_PERIOD[config.period]}`;
  const compare = config.compare === "previous" && previous != null && config.period !== "all";
  const delta = compare ? compareChip(value, previous, config.goodDirection) : null;
  const before = compare ? short(previous) : null;
  return (
    <ColorCard fill={fillOf(config, ctx.colors)} testID={`card-${ctx.componentId}`}>
      <Text variant="caption" tone="ink3" style={styles.eyebrow} numberOfLines={2}>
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
        <Text variant="caption" tone="ink3">
          {sub}
        </Text>
      </View>
    </ColorCard>
  );
}

export const summaryCardView = defineView("summary_card", {
  skeleton: () => ({ lines: 1 }),
  Render: SummaryCardView,
});

const styles = StyleSheet.create({
  eyebrow: { fontFamily: FONTS.medium },
  bottom: { marginTop: "auto", paddingTop: SPACE.xs, gap: SPACE.xs },
  compare: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 6, rowGap: SPACE.xs },
});
