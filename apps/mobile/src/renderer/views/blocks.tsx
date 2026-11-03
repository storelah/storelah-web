// blocks (docs/architecture/template-foundation.md section 2): a card drawn from a tree of catalogue blocks. This build
// draws its `summary` only, the figure and caption every build that knows `blocks` can show, with "Update Storelah for
// the full card" under it. The tree's blocks are drawn by later builds.
import { StyleSheet, View } from "react-native";

import { bindSummary } from "@storelah/shared/blocks/bind";
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";

import { Text } from "@/ui/Text";
import { SPACE } from "@/ui/tokens";

import { figureStyles } from "../CardParts";
import { ColorCard } from "../ColorCard";
import { defineView, type ViewProps } from "./view";

export const UPDATE_FOR_CARD = "Update Storelah for the full card";

function BlocksView({ data, ctx }: ViewProps<ConfigOf<"blocks">, ComponentDataByType["blocks"]>) {
  const { figure, caption, over } = bindSummary(ctx.config.summary, { now: data?.now, read: data?.reads });
  return (
    <ColorCard testID={`card-${ctx.componentId}`}>
      <Text variant="eyebrow" numberOfLines={2}>
        {ctx.title}
      </Text>
      <View style={styles.bottom}>
        <Text
          style={figureStyles.big}
          tone={over ? "bad" : undefined}
          numberOfLines={1}
          adjustsFontSizeToFit
          testID="blocks-figure"
        >
          {figure}
        </Text>
        <Text variant="caption" tone="ink3" testID="blocks-caption">
          {caption}
        </Text>
        <Text variant="caption" tone="ink3">
          {UPDATE_FOR_CARD}
        </Text>
      </View>
    </ColorCard>
  );
}

export const blocksView = defineView("blocks", {
  skeleton: () => ({ lines: 2 }),
  Render: BlocksView,
});

const styles = StyleSheet.create({
  bottom: { marginTop: "auto", paddingTop: SPACE.xs, gap: SPACE.xs },
});
