// filter_chips (web FilterChips.tsx): "All", then one chip per choice of a select or boolean field, each with how many
// entries it matches. A tap rewrites this field's values in the route's `f` (every other filter kept) and the Overview
// refetches: every card on the same collection narrows, the chips themselves never fall back to a skeleton. The chips
// move at once (optimistic) and the route catches up. The row scrolls sideways instead of wrapping. What a tap selects
// and the `f` it leaves behind come from @storelah/shared/render/filter-chips, the same functions the web uses.
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { ScrollView } from "react-native-gesture-handler";

import { shortNumber } from "@storelah/shared/format";
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";
import { chipFilterParams, chipItems, chipOn, toggleChip } from "@storelah/shared/render/filter-chips";

import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { FONTS, RADII, SPACE, TYPE, controlInk, strongFill, textOn, useAppTheme, useInk } from "@/ui/tokens";

import { defineView, type ViewProps } from "./view";

function FilterChipsView({
  data: { choices, counts },
  ctx,
}: ViewProps<ConfigOf<"filter_chips">, ComponentDataByType["filter_chips"]>) {
  const { config, setFilters } = ctx;
  const theme = useAppTheme();
  const ink = useInk();
  // A chosen chip: the accent with its ink, or the ink where the accent would vanish (the default near-black on the
  // dark page).
  const checked = strongFill(theme, controlInk(ink));
  // The selection the route holds, parsed and validated as the server parses it (a stale value never shows as on).
  const active = ctx.filters.find((x) => x.field === config.field)?.values ?? [];
  const from = active.join("\n");
  // A tap's selection until the route says otherwise: dropped as soon as the route's selection changes.
  const [optimistic, setOptimistic] = useState<{ from: string; values: string[] } | null>(null);
  const shown = optimistic && optimistic.from === from ? optimistic.values : active;
  const items = chipItems(choices, counts);

  const onToggle = (value: string) => {
    if (!setFilters) return;
    const next = toggleChip(shown, value, choices.length);
    setOptimistic({ from, values: next });
    setFilters(chipFilterParams(ctx.f, ctx.col.key, config.field, next));
  };

  return (
    <View style={[styles.box, { backgroundColor: ink.surface }]} testID={`card-${ctx.componentId}`}>
      <Text variant="eyebrow" style={styles.eyebrow} numberOfLines={1}>
        {ctx.title}
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.scroll}
        contentContainerStyle={styles.row}
        accessibilityRole="toolbar"
        accessibilityLabel={ctx.title}
      >
        {items.map(({ value, label, n: count }) => {
          const on = chipOn(shown, value);
          const n = count != null ? shortNumber(count).short : null;
          return (
            <PressableScale
              key={value || "(all)"}
              onPress={() => onToggle(value)}
              accessibilityRole="button"
              accessibilityLabel={count != null ? `${label}, ${count} ${count === 1 ? "entry" : "entries"}` : label}
              accessibilityState={{ selected: on }}
              disabled={!setFilters}
              haptic="selection"
              testID={`chip-${config.field}-${value || "all"}`}
              style={[
                styles.chip,
                { backgroundColor: on ? checked.bg : ink.bg, borderColor: on ? checked.bg : ink.line },
              ]}
            >
              <Text style={[styles.label, { color: on ? checked.ink : ink.ink2 }]} numberOfLines={1}>
                {label}
              </Text>
              {n != null ? (
                <Text
                  tabular
                  style={[styles.count, { color: on ? checked.ink : textOn(ink.ink3, ink) }, on && styles.dim]}
                >
                  {n}
                </Text>
              ) : null}
            </PressableScale>
          );
        })}
      </ScrollView>
    </View>
  );
}

export const filterChipsView = defineView("filter_chips", {
  skeleton: () => ({ lines: 1 }),
  Render: FilterChipsView,
});

const styles = StyleSheet.create({
  box: {
    flexGrow: 1,
    minWidth: 0,
    paddingVertical: SPACE.md - 4,
    gap: SPACE.sm,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
  },
  eyebrow: { paddingHorizontal: SPACE.md },
  scroll: { flexGrow: 0 },
  row: { gap: 6, paddingHorizontal: SPACE.md },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 36,
    paddingHorizontal: 14,
    borderRadius: RADII.pill,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
  },
  label: { fontFamily: FONTS.medium, fontSize: TYPE.md, lineHeight: 18 },
  count: { fontFamily: FONTS.regular, fontSize: TYPE.sm, lineHeight: 16 },
  dim: { opacity: 0.7 },
});
