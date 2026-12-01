// `limitBar`: "Daily limit" and `RM 42 / RM 32.77` over a bar, with no card (`poc.html` limitBar). The app's chart colour
// within the limit (`.lbar i`: `--c-spent`, its scale's second step). Past it the whole bar is red, with a notch where the limit was. The limit is the Daily limit as it stood that
// morning, so today's matches what Daily spending says is left.
import { useRef } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { formatValue, resolve } from "@storelah/shared/blocks/bind";

import { Text } from "@/ui/Text";
import { FONTS, useLookInk, useThemedStyles, type ThemeLook } from "@/ui/tokens";

import { useBound, useStateValue, type BlockProps } from "./bind";
import type { Day } from "./days";
import { useCardText } from "./look";
import { useTip } from "./Tip";

/** The bar's fill and notch, in percent. */
export function limitFill(spent: number, limit: number): { over: boolean; fill: number; notch: number | null } {
  const over = spent > limit + 0.004;
  if (over) return { over, fill: 100, notch: (limit / spent) * 100 };
  return { over, fill: limit > 0 ? (spent / limit) * 100 : 0, notch: null };
}

export function LimitBarBlock({ node }: BlockProps) {
  const scope = useBound(node);
  const [pick] = useStateValue(node.pick as string);
  const showTip = useTip();
  const label = useRef<View>(null);
  const themed = useThemedStyles(makeThemed);
  const card = useCardText();
  const spentFill = useLookInk().scale[1];
  const days = (resolve(String(node.days), scope) as Day[] | undefined) ?? [];
  const day = days.find((d) => d.date === pick);
  if (!day || day.limit === null) return null;
  const { over, fill, notch } = limitFill(day.spent, day.limit);
  const spent = formatValue(day.spent, "rmShort", scope.currency);
  const limit = formatValue(day.limit, "rmShort", scope.currency);
  const tip = node.tip as string | undefined;
  return (
    <View style={styles.box} testID={node.id}>
      <View style={styles.top}>
        <Pressable ref={label} collapsable={false} onPress={() => tip && showTip(tip, label.current)}>
          <Text style={[styles.label, themed.label, tip ? card.dotted : null]}>{String(node.label ?? "")}</Text>
        </Pressable>
        <View style={styles.figures}>
          <Text style={[styles.spent, over ? themed.over : themed.spent]} tabular testID={`${node.id}-spent`}>
            {spent}
          </Text>
          <Text style={[styles.limit, themed.limit]} tabular>
            / {limit}
          </Text>
        </View>
      </View>
      <View
        style={[styles.track, themed.track]}
        accessible
        accessibilityRole="image"
        accessibilityLabel={`Spent ${spent} of a ${limit} daily limit`}
      >
        <View style={[styles.fill, { backgroundColor: over ? themed.over.color : spentFill, width: `${fill}%` }]} />
        {notch !== null ? (
          <View style={[styles.notch, themed.notch, { left: `${notch}%` }]} testID={`${node.id}-notch`} />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { marginTop: 12 },
  top: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  label: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20 },
  figures: { flexDirection: "row", alignItems: "baseline", gap: 4 },
  spent: { fontFamily: FONTS.medium, fontSize: 15, lineHeight: 20 },
  limit: { fontFamily: FONTS.regular, fontSize: 12, lineHeight: 16 },
  track: { marginTop: 8, height: 8, borderRadius: 4, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 4 },
  notch: { position: "absolute", top: 0, bottom: 0, width: 2, marginLeft: -1 },
});

// Colour only, one set per scheme (useThemedStyles): the label in ink-2, the figures, the track's hairline grey and the
// notch cut in the card's grey (`.cal-limit .lbar s`: `--surface`).
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    label: { color: t.ink.ink2 },
    spent: { color: t.ink.ink },
    over: { color: t.over },
    limit: { color: t.secondaryText },
    track: { backgroundColor: t.ink.line },
    notch: { backgroundColor: t.ink.surface },
  });
