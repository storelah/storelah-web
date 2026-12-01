// A row of choices that picks what a card draws (which lift a line follows): pills that scroll sideways rather than
// wrap, the chosen one filled in the app's accent, the rest outlined on the page. One tap picks; picking the chosen
// one does nothing.
import { StyleSheet } from "react-native";
import { ScrollView } from "react-native-gesture-handler";

import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { RADII, strongFill, TEXT, useAppTheme, useInk, useTheme, WIDGET } from "@/ui/tokens";

export type ChoiceChip = { value: string; label: string };

export function ChoiceChips({
  options,
  value,
  onChange,
  accessibilityLabel,
  testID,
}: {
  options: readonly ChoiceChip[];
  value: string;
  onChange: (value: string) => void;
  accessibilityLabel: string;
  testID?: string;
}) {
  const theme = useAppTheme();
  const ink = useInk();
  const t = useTheme();
  const page = t.ink;
  // The chosen pill in the palette's accent; in dark, the ink where the default near-black accent would vanish.
  const chosen = t.dark ? strongFill(theme, page) : { bg: theme.accent, ink: theme.accentInk };
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.scroll}
      contentContainerStyle={styles.row}
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      testID={testID ?? "choice-chips"}
    >
      {options.map(({ value: option, label }) => {
        const on = option === value;
        return (
          <PressableScale
            key={option}
            onPress={() => {
              if (!on) onChange(option);
            }}
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected: on }}
            haptic={on ? undefined : "selection"}
            testID={`choice-${option}`}
            style={[styles.chip, { backgroundColor: on ? chosen.bg : page.bg, borderColor: on ? chosen.bg : ink.line }]}
          >
            <Text style={[TEXT.label, { color: on ? chosen.ink : ink.ink2 }]} numberOfLines={1}>
              {label}
            </Text>
          </PressableScale>
        );
      })}
    </ScrollView>
  );
}

const C = WIDGET.chips;
const styles = StyleSheet.create({
  scroll: { flexGrow: 0, marginBottom: C.below },
  row: { gap: C.gap },
  chip: {
    height: C.height,
    paddingHorizontal: C.padX,
    justifyContent: "center",
    borderRadius: RADII.pill,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
  },
});
