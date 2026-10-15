// The category chips over the gallery (web src/components/templates/CategoryChips.tsx): "All", "Starters", each
// category that has templates, then "Yours" when the reader has any. One row that scrolls sideways, bleeding to the
// screen edges. A tap selects in place (a selection haptic, as a picker).
import { ScrollView, StyleSheet } from "react-native";

import type { GalleryChip } from "@storelah/shared/templates/gallery";

import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, RADII, SPACE, useAppTheme } from "@/ui/tokens";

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
            style={[styles.chip, on ? { backgroundColor: theme.accent } : styles.off]}
          >
            <Text
              variant="label"
              system
              numberOfLines={1}
              style={on ? { color: theme.accentInk } : undefined}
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
  off: { backgroundColor: COLORS.surface },
});
