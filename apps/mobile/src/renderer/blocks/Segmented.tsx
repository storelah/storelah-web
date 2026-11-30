// A segmented control (Today / Upcoming / Done; Notifications' "Today | Coming up"): a grey well with the chosen
// segment raised in white. On an app's coloured header (`onPaper`, `poc.html` `.app-hero .seg2`), a white veil over the
// colour with white words, the chosen one white with dark words and no edge. `compact` is a calendar's switch
// (`poc.html` v88 `.cv-seg`): 32 high, 2 in, the chosen one white with a 1 pt ring, its words 600 14/18, the other's
// 500 in ink2. `page` is an app page's switch on its white page (board v93 `.apage .seg2.pg-seg`, with `large`): both
// words in ink, the chosen one white with a soft drop instead of a ring.
import { StyleSheet, View } from "react-native";

import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, ON_PAPER, PAGE_SWITCH_DROP, TEXT, useInk, WIDGET } from "@/ui/tokens";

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
  /** An app page's switch on its white page: ink words, the chosen one lifted by a soft drop. */
  page?: boolean;
  /**
   * On the header: its palette's track, so the white words read 4.5:1 on it (ON_PAPER.track when not given). Off it, a
   * well other than the grey (a calendar's switch on a card's grey).
   */
  track?: string;
  testID?: string;
}) {
  const ink = useInk();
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
              on
                ? onPaper
                  ? styles.onPaper
                  : page
                    ? [styles.onPage, { backgroundColor: ink.bg }]
                    : [styles.on, large ? styles.onLarge : null, { backgroundColor: ink.bg, borderColor: ink.line }]
                : null,
              on && compact ? styles.onCompact : null,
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
  // `.apage .seg2.pg-seg [aria-selected="true"]`: no ring, a soft drop.
  onPage: { boxShadow: PAGE_SWITCH_DROP },
  // A template's page (`poc.html` `.seg2`).
  wellLarge: { height: 40, padding: 3, borderRadius: 12 },
  large: { fontFamily: FONTS.medium, fontSize: 16, lineHeight: 22 },
  // A calendar's switch (`.cv-seg`): 32 high, 2 in, round 12, its segments round 9; the chosen one's ring 1 pt.
  wellCompact: { height: 32, padding: 2, borderRadius: 12 },
  segmentCompact: { borderRadius: 9 },
  onCompact: { borderWidth: 1 },
  compact: { fontFamily: FONTS.medium, fontSize: 14, lineHeight: 18 },
  compactOn: { fontFamily: FONTS.semibold, fontSize: 14, lineHeight: 18 },
  largeOn: { fontFamily: FONTS.semibold, fontSize: 16, lineHeight: 22 },
});
