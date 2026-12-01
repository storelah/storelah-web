// The category chips over the gallery (web src/components/templates/CategoryChips.tsx): "All", then "Yours" when
// the reader has templates of their own. One row that scrolls sideways, bleeding to the
// screen edges. A tap selects in place (a selection haptic, as a picker).
import { ScrollView, StyleSheet } from "react-native";

import type { GalleryChip } from "@storelah/shared/templates/gallery";

import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { RADII, SPACE, strongFill, useAppTheme, useTheme } from "@/ui/tokens";

export function CategoryChips({
  items,
  active,
  onSelect,
}: {
  items: GalleryChip[];
  active: string;
  onSelect: (value: string) => void;
}) {
  const theme = useAppTheme();
  const t = useTheme();
  // The chosen chip in the palette's accent; in dark, the ink where the default near-black accent would vanish.
  const chosen = t.dark ? strongFill(theme, t.ink) : { bg: theme.accent, ink: theme.accentInk };
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="tablist"
      accessibilityLabel="Categories"
      style={styles.bleed}
      contentContainerStyle={styles.row}
      testID="template-chips"
    >
      {items.map(({ value, label }) => {
        const on = value === active;
        return (
          <PressableScale
            key={value}
            onPress={() => {
              if (!on) onSelect(value);
            }}
            haptic={on ? undefined : "selection"}
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected: on }}
            testID={`chip-${value}`}
            style={[styles.chip, { backgroundColor: on ? chosen.bg : t.ink.surface }]}
          >
            <Text
              variant="label"
              system
              numberOfLines={1}
              style={on ? { color: chosen.ink } : undefined}
              tone={on ? undefined : "ink2"}
            >
              {label}
            </Text>
          </PressableScale>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  bleed: { marginHorizontal: -SPACE.md, flexGrow: 0 },
  row: { paddingHorizontal: SPACE.md, gap: SPACE.sm },
  chip: {
    height: 36,
    paddingHorizontal: SPACE.md,
    borderRadius: RADII.pill,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
});
