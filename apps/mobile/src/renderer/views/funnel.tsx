// funnel (web FunnelComponent.tsx): the stages of a select in choice order, each a Skia band as wide as its value and
// narrowing into the next, in one data colour fading stage by stage (white on a colour card). The bands take the left
// half and a label column the right (name, value, share of the first stage), so long names fit on a phone. The bands
// open out from the centre once, 900 ms ease-out, unless motion is reduced. VoiceOver reads a summary of every stage.
import { useEffect, useState } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { useDerivedValue, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import { Canvas, Group, Path, Skia } from "@shopify/react-native-skia";

import { shortNumber, shortValue } from "@storelah/shared/format";
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";
import { FUNNEL_STAGE_HEIGHT as STAGE_HEIGHT, funnelConversion } from "@storelah/shared/render/funnel";
import { seriesColors } from "@storelah/shared/theme/chart";

import { EASE_GROW, GROW_MS } from "@/ui/motion";
import { Text } from "@/ui/Text";
import { FONTS, SPACE, TYPE } from "@/ui/tokens";

import { CardTitle } from "../CardParts";
import { funnelBands, funnelSummary, type Fmt, type FunnelBand } from "../charts/model";
import { ChartEmpty } from "../charts/parts";
import { ColorCard, fillOf, GlassWell } from "../ColorCard";
import { defineView, type ViewProps } from "./view";

/** The gap between two bands. */
const GAP = 3;

function FunnelView({ data: stages, ctx }: ViewProps<ConfigOf<"funnel">, ComponentDataByType["funnel"]>) {
  const { config } = ctx;
  const fill = fillOf(config, ctx.colors);
  const onColor = !!fill;
  const field = config.aggregate === "sum" ? ctx.field(config.field) : undefined;
  const fmt: Fmt = (n) => (field ? shortValue(n, field) : shortNumber(n));
  const bands = funnelBands(stages, seriesColors(ctx.colors)[0], onColor);
  const max = Math.max(0, ...bands.map((b) => b.amount));
  return (
    <ColorCard fill={fill} testID={`card-${ctx.componentId}`}>
      <CardTitle title={ctx.title} hint={funnelConversion(stages)} />
      {max === 0 ? (
        <ChartEmpty>Nothing in any stage yet.</ChartEmpty>
      ) : (
        <GlassWell on={onColor}>
          <View
            style={styles.row}
            accessible
            accessibilityRole="image"
            accessibilityLabel={funnelSummary(stages, fmt)}
            testID="funnel-body"
          >
            <Bands bands={bands} />
            <View style={styles.labels}>
              {bands.map((b, i) => (
                <View key={`${b.label}-${i}`} style={styles.label} testID={`stage-${i}`}>
                  <Text variant="caption" tone="ink2" numberOfLines={1}>
                    {b.label}
                  </Text>
                  <Text numberOfLines={1}>
                    <Text tabular style={styles.figure}>
                      {fmt(b.amount).short}
                    </Text>
                    {i > 0 ? (
                      <Text variant="caption" tone="ink3" tabular>
                        {`  ${b.share}`}
                      </Text>
                    ) : null}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        </GlassWell>
      )}
    </ColorCard>
  );
}

/** The bands as trapezoids, one per stage row, centred in their column. */
function Bands({ bands }: { bands: FunnelBand[] }) {
  const [width, setWidth] = useState(0);
  const reduced = useReducedMotion();
  const open = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    open.set(reduced ? 1 : withTiming(1, { duration: GROW_MS, easing: EASE_GROW }));
  }, [reduced, open]);
  const transform = useDerivedValue(() => [{ scaleX: open.get() }]);
  const height = bands.length * STAGE_HEIGHT;
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const mid = width / 2;
  const paths = bands.map((b, i) => {
    const top = i * STAGE_HEIGHT + GAP / 2;
    const bottom = (i + 1) * STAGE_HEIGHT - GAP / 2;
    // PathBuilder, not SkPath's own moveTo/lineTo (deprecated in Skia 2.6, a warning on every draw).
    return Skia.PathBuilder.Make()
      .moveTo(mid - (b.top * width) / 2, top)
      .lineTo(mid + (b.top * width) / 2, top)
      .lineTo(mid + (b.bottom * width) / 2, bottom)
      .lineTo(mid - (b.bottom * width) / 2, bottom)
      .close()
      .build();
  });
  return (
    <View style={[styles.bands, { height }]} onLayout={onLayout}>
      {width > 0 ? (
        <Canvas style={StyleSheet.absoluteFill}>
          <Group transform={transform} origin={{ x: mid, y: 0 }}>
            {paths.map((p, i) => (
              <Path key={i} path={p} color={bands[i].color} />
            ))}
          </Group>
        </Canvas>
      ) : null}
    </View>
  );
}

export const funnelView = defineView("funnel", {
  skeleton: () => ({ lines: 4 }),
  Render: FunnelView,
});

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: SPACE.md - 4, paddingVertical: SPACE.xs },
  bands: { width: "54%" },
  labels: { flex: 1, minWidth: 0 },
  label: { height: STAGE_HEIGHT, justifyContent: "center" },
  figure: { fontFamily: FONTS.medium, fontSize: TYPE.md, lineHeight: 18 },
});
