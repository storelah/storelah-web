// `ring`: what was spent on in a pay month: a ring with "Spent on" in its centre and the categories beside it (`poc.html`
// spentBreakdown). Each category keeps its own shade whichever month is on show, by its value (board v127 CAT_SHADE,
// round 97: Food the lightest, each next a step deeper; ui/tokens.ts CATEGORY_SHADES). A slice says its category and
// figure on tap. Revision 10 (board rounds 76 and 77, spendCard): its own card, Spending breakdown, under the card's
// title with no rule; the categories in Salary breakdown's category rows (14/20 in the secondary ink, 28 pt, an 8 pt
// swatch). Round 95 (spentEmpty, the founder: "this view should stay regardless of no data or not"): with nothing spent
// the same ring and key, the ring one grey circle (`--fc`, CHART_EMPTY) read as `empty`, every category of the field at
// RM 0 with a grey swatch and its figure in the quiet ink.
import { useRef } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, G } from "react-native-svg";

import { formatValue, resolve } from "@storelah/shared/blocks/bind";
import { NONE_BUCKET } from "@storelah/shared/records/shape";

import { Text } from "@/ui/Text";
import { CHART_EMPTY, FONTS, useCategoryShades, useSchemed, useTheme } from "@/ui/tokens";

import { useBound, useTree, type BlockProps } from "./bind";
import { CategoryRow } from "./breakdown";
import { categoryChoices, shadeFor, type Choice } from "./shades";
import { useTip } from "./Tip";

const SIZE = 124;
const RADIUS = 47;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

type Point = { label: string; value: number };

/**
 * Each slice's length and where it starts, largest first, with a small gap between two or more. Spending with no
 * category is Other, with the Other category if there is one.
 */
export function slices(points: readonly Point[]): { label: string; amount: number; dash: number; at: number }[] {
  const merged = new Map<string, number>();
  for (const { label, value } of points) {
    const name = label === NONE_BUCKET ? "Other" : label;
    merged.set(name, (merged.get(name) ?? 0) + value);
  }
  const shown = [...merged]
    .map(([label, amount]) => ({ label, amount }))
    .filter((p) => p.amount > 0)
    .sort((a, b) => b.amount - a.amount);
  const total = shown.reduce((sum, p) => sum + p.amount, 0);
  const gap = shown.length > 1 ? 2 : 0;
  let at = 0;
  return shown.map((p) => {
    const length = (p.amount / total) * CIRCUMFERENCE;
    const slice = { ...p, dash: Math.max(length - gap, 1), at };
    at += length;
    return slice;
  });
}

/** Nothing spent: one grey circle, "Spent on" in it, and every category at nothing with a grey swatch (`spentEmpty`). */
function EmptyRing({
  id,
  label,
  center,
  choices,
  figure,
}: {
  id: string;
  label?: string;
  center: string;
  choices: Choice[];
  figure: string;
}) {
  const t = useTheme();
  const grey = useSchemed(CHART_EMPTY);
  return (
    <View style={styles.row} testID={`${id}-empty`}>
      <View style={styles.ring} accessible accessibilityRole="image" accessibilityLabel={label}>
        <Svg width={SIZE} height={SIZE} viewBox="0 0 120 120">
          <Circle cx={60} cy={60} r={RADIUS} fill="none" stroke={grey} strokeWidth={18} testID={`${id}-empty-ring`} />
        </Svg>
        <View pointerEvents="none" style={styles.centre}>
          <Text style={[styles.centreWords, { color: t.secondaryText }]}>{center}</Text>
        </View>
      </View>
      <View style={styles.key}>
        {choices.map(({ label: name }) => (
          <CategoryRow key={name} swatch={grey} label={name} figure={figure} quiet />
        ))}
      </View>
    </View>
  );
}

export function RingBlock({ node }: BlockProps) {
  const scope = useBound(node);
  const shades = useCategoryShades();
  const t = useTheme();
  const { col, config } = useTree();
  const showTip = useTip();
  const box = useRef<View>(null);
  const series = String(node.series);
  const points = resolve(series, scope);
  const parts = slices(Array.isArray(points) ? (points as Point[]) : []);
  const choices = categoryChoices(col, config, series);
  if (parts.length === 0)
    return (
      <EmptyRing
        id={node.id}
        label={typeof node.empty === "string" ? node.empty : undefined}
        center={String(node.center ?? "")}
        choices={choices}
        figure={formatValue(0, "rmShort", scope.currency)}
      />
    );
  const words = parts.map((p) => `${p.label} ${formatValue(p.amount, "rmShort", scope.currency)}`).join(", ");
  return (
    <View style={styles.row} testID={node.id}>
      <View
        ref={box}
        collapsable={false}
        style={styles.ring}
        accessibilityRole="image"
        accessibilityLabel={`Spent on ${words}`}
      >
        <Svg width={SIZE} height={SIZE} viewBox="0 0 120 120">
          <G rotation={-90} originX={60} originY={60}>
            {parts.map((p) => (
              <Circle
                key={p.label}
                cx={60}
                cy={60}
                r={RADIUS}
                fill="none"
                stroke={shadeFor(p.label, choices, shades, t.ink.ink3)}
                strokeWidth={18}
                strokeDasharray={`${p.dash} ${CIRCUMFERENCE}`}
                strokeDashoffset={-p.at}
                onPress={() => showTip(`${p.label}\n${formatValue(p.amount, "rmShort", scope.currency)}`, box.current)}
              />
            ))}
          </G>
        </Svg>
        <View pointerEvents="none" style={styles.centre}>
          <Text style={[styles.centreWords, { color: t.secondaryText }]}>{String(node.center ?? "")}</Text>
        </View>
      </View>
      <View style={styles.key}>
        {parts.map(({ label, amount }) => (
          <CategoryRow
            key={label}
            swatch={shadeFor(label, choices, shades, t.ink.ink3)}
            label={label}
            figure={formatValue(amount, "rmShort", scope.currency)}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // `#display [data-card="5"] .spent`: 124 then the list, 16 apart, 12 under the title.
  row: { flexDirection: "row", alignItems: "center", gap: 16, marginTop: 12 },
  ring: { width: SIZE, height: SIZE },
  centre: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  centreWords: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 18 },
  key: { flex: 1, minWidth: 0 },
});
