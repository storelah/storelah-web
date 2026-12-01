// A segmented control, every switch in the app (Notifications' "Today | Coming up", an app page's "Overview | Data", a
// calendar's "Heatmap | Activity"): a grey well with the chosen segment raised. One look for the chosen segment in all
// of them (board v103, round 79, SWITCH_ON): in light it lifts on one soft shadow with no ring; in dark it keeps a 1 pt
// ring on the raised grey. On an app's coloured header (`onPaper`, `poc.html` `.app-hero .seg2`), a white veil over the
// colour with white words, the chosen one white with dark words and no edge. `compact` is a calendar's switch
// (`poc.html` v88 `.cv-seg`): 32 high, 2 in, its words 600 14/18, the other's 500 in ink2. `page` is an app page's
// switch on its white page (board v93 `.apage .seg2.pg-seg`, with `large`): both words in ink.
import { StyleSheet, View } from "react-native";

import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, ON_PAPER, SWITCH_ON, TEXT, THEME, useInk, useSchemed, WIDGET } from "@/ui/tokens";

export type SegmentedOption<T extends string> = { value: T; label: string };

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  large = false,
  compact = false,
  onPaper = false,
  page = false,
  track,
  testID,
}: {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  large?: boolean;
  compact?: boolean;
  onPaper?: boolean;
  /** An app page's switch on its white page: both words in ink. */
  page?: boolean;
  /**
   * On the header: its palette's track, so the white words read 4.5:1 on it (ON_PAPER.track when not given). Off it, a
   * well other than the grey (a calendar's switch on a card's grey).
   */
  track?: string;
  testID?: string;
}) {
  const ink = useInk();
  const lift = useSchemed(SWITCH_ON);
  // The chosen segment: the ground's white (the raised grey in dark), on a soft shadow in light or a 1 pt ring in dark.
  const chosen = {
    backgroundColor: lift.fill ?? ink.bg,
    boxShadow: lift.shadow,
    borderWidth: lift.ring ? 1 : 0,
    borderColor: lift.ring,
  };
  return (
    <View
      style={[
        styles.well,
        large ? styles.wellLarge : null,
        compact ? styles.wellCompact : null,
        { backgroundColor: onPaper ? (track ?? ON_PAPER.track) : (track ?? ink.surface) },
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
              compact ? styles.segmentCompact : null,
              on ? (onPaper ? styles.onPaper : chosen) : null,
            ]}
            testID={`segment-${option}`}
          >
            <Text
              tone={on || page ? "ink" : "ink2"}
              style={[
                large
                  ? on
                    ? styles.largeOn
                    : styles.large
                  : compact
                    ? on
                      ? styles.compactOn
                      : styles.compact
                    : TEXT.label,
                onPaper ? { color: on ? ON_HEADER.ink : COLORS.paperInk } : null,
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

/**
 * The chosen segment on an app's coloured header: the light page's white with its ink in both schemes, as the header's
 * palette is the same in both.
 */
const ON_HEADER = { fill: THEME.light.ink.bg, ink: THEME.light.ink.ink };

const styles = StyleSheet.create({
  well: {
    flexDirection: "row",
    height: WIDGET.segmented.height,
    padding: WIDGET.segmented.pad,
    borderRadius: WIDGET.segmented.radius,
    borderCurve: "continuous",
  },
  segment: { flex: 1, alignItems: "center", justifyContent: "center", borderRadius: WIDGET.segmented.innerRadius },
  onPaper: { backgroundColor: ON_HEADER.fill },
  // A template's page (`poc.html` `.seg2`).
  wellLarge: { height: 40, padding: 3, borderRadius: 12 },
  large: { fontFamily: FONTS.medium, fontSize: 16, lineHeight: 22 },
  // A calendar's switch (`.cv-seg`): 32 high, 2 in, round 12, its segments round 9.
  wellCompact: { height: 32, padding: 2, borderRadius: 12 },
  segmentCompact: { borderRadius: 9 },
  compact: { fontFamily: FONTS.medium, fontSize: 14, lineHeight: 18 },
  compactOn: { fontFamily: FONTS.semibold, fontSize: 14, lineHeight: 18 },
  largeOn: { fontFamily: FONTS.semibold, fontSize: 16, lineHeight: 22 },
});
