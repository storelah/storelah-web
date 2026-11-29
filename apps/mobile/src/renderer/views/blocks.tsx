// blocks (docs/architecture/template-foundation.md section 2): a card drawn from a tree of catalogue blocks, by
// ../tree. A tree holding a block this build doesn't know, with no `fallback` and not `optional`, draws the card's
// `summary` instead, the figure and caption every build that knows `blocks` can show, with "Update Storelah for the
// full card" under it.
import { StyleSheet, View } from "react-native";

import { bindSummary } from "@storelah/shared/blocks/bind";
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";

import { useAppCurrency } from "@/lib/api/queries/currency";
import { Text } from "@/ui/Text";
import { SPACE } from "@/ui/tokens";

import { figureStyles } from "../CardParts";
import { ColorCard } from "../ColorCard";
import { TREE_BLOCKS } from "../tree";
import { drawable } from "../tree/bind";
import { TreeCard } from "../tree/TreeCard";
import { defineView, type ViewProps } from "./view";

export const UPDATE_FOR_CARD = "Update Storelah for the full card";

function BlocksView({ data, ctx }: ViewProps<ConfigOf<"blocks">, ComponentDataByType["blocks"]>) {
  if (data && drawable(ctx.config.tree, TREE_BLOCKS)) return <TreeCard data={data} ctx={ctx} blocks={TREE_BLOCKS} />;
  return <SummaryCard data={data} ctx={ctx} />;
}

function SummaryCard({ data, ctx }: ViewProps<ConfigOf<"blocks">, ComponentDataByType["blocks"]>) {
  const currency = useAppCurrency(ctx.slug);
  const { figure, caption, over } = bindSummary(ctx.config.summary, { now: data?.now, read: data?.reads, currency });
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
