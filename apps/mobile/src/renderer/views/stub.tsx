// The card a type draws until its full native view lands (T30b, T31, T32, T33, T34): the component's title on its
// card look, the kind of component, and the headline of its data where there is one, so the overview is already a
// true picture of the app. Every view file binds it with its own type, keeping the map exhaustive and typed.
import { StyleSheet, View } from "react-native";

import { KIND, type ComponentType } from "@storelah/shared/registry/components";

import { Text } from "@/ui/Text";
import { SPACE } from "@/ui/tokens";

import { ColorCard, fillOf } from "../ColorCard";
import type { RenderCtx } from "./view";

export function StubCard({
  type,
  ctx,
  glance,
}: {
  type: ComponentType;
  ctx: RenderCtx<unknown>;
  glance?: string | null;
}) {
  return (
    <ColorCard fill={fillOf(ctx.config, ctx.colors)} testID={`card-${ctx.componentId}`}>
      <Text variant="label" tone="ink2">
        {ctx.title}
      </Text>
      {glance ? (
        <Text variant="title" tabular numberOfLines={2}>
          {glance}
        </Text>
      ) : null}
      <View style={styles.kind}>
        <Text variant="caption" tone="ink3">
          {KIND[type]}
        </Text>
      </View>
    </ColorCard>
  );
}

const styles = StyleSheet.create({
  kind: { marginTop: "auto", paddingTop: SPACE.xs },
});
