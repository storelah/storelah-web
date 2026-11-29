// A segmented control (Today / Upcoming / Done; Notifications' "Today | Coming up"): a grey well with the chosen segment raised in white. On an app's coloured
// header (`onPaper`, `poc.html` `.app-hero .seg2`), a white veil over the colour with white words, the chosen one white
// with dark words and no edge.
import { StyleSheet, View } from "react-native";

import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, ON_PAPER, TEXT, useInk, WIDGET } from "@/ui/tokens";

export type SegmentedOption<T extends string> = { value: T; label: string };

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  large = false,
  onPaper = false,
  track,
  testID,
}: {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  large?: boolean;
  onPaper?: boolean;
  /** On the header: its palette's track, so the white words read 4.5:1 on it (ON_PAPER.track when not given). */
  track?: string;
  testID?: string;
}) {
  const ink = useInk();
  return (
    <View
      style={[
        styles.well,
        large ? styles.wellLarge : null,
        { backgroundColor: onPaper ? (track ?? ON_PAPER.track) : ink.surface },
      ]}
      accessibilityRole="tablist"
      testID={testID ?? "segmented"}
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
            feedback="opacity"
            haptic={on ? undefined : "selection"}
            style={[
              styles.segment,
              on
                ? onPaper
                  ? styles.onPaper
                  : [styles.on, large ? styles.onLarge : null, { backgroundColor: ink.bg, borderColor: ink.line }]
                : null,
            ]}
            testID={`segment-${option}`}
          >
            <Text
              tone={on ? "ink" : "ink2"}
              style={[
                large ? (on ? styles.largeOn : styles.large) : TEXT.label,
                onPaper ? { color: on ? COLORS.ink : COLORS.paperInk } : null,
              ]}
              numberOfLines={1}
            >
              {label}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  well: {
    flexDirection: "row",
    height: WIDGET.segmented.height,
    padding: WIDGET.segmented.pad,
    borderRadius: WIDGET.segmented.radius,
    borderCurve: "continuous",
  },
  segment: { flex: 1, alignItems: "center", justifyContent: "center", borderRadius: WIDGET.segmented.innerRadius },
  on: { borderWidth: StyleSheet.hairlineWidth },
  // `.seg2 [aria-selected="true"]` (board v88, Notifications' switch): a 1 pt inset ring.
  onLarge: { borderWidth: 1 },
  onPaper: { backgroundColor: COLORS.bg },
  // A template's page (`poc.html` `.seg2`).
  wellLarge: { height: 40, padding: 3, borderRadius: 12 },
  large: { fontFamily: FONTS.medium, fontSize: 16, lineHeight: 22 },
  largeOn: { fontFamily: FONTS.semibold, fontSize: 16, lineHeight: 22 },
});
