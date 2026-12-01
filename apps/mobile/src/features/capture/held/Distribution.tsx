// How likely the decision model thought each place was (web Distribution.tsx): one bar split into a segment per app or
// table, largest first, all grey except the chosen one in green, with a legend naming each and its share. Small or
// surplus options merge into "other" (shared distributionSegments). With `onPick` each named legend entry is a radio
// that chooses it (the held voice settle, T46). Hidden when there is nothing to compare. Each segment's width eases
// to its new share when the model answers again; under Reduce Motion it jumps.
import { StyleSheet, View } from "react-native";
import Animated, { LinearTransition, useReducedMotion } from "react-native-reanimated";

import { distributionSegments, NONE_LABEL, OTHER_LABEL } from "@storelah/shared/capture/distribution";

import { EASE_IN_OUT } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { FONTS, RADII, SPACE, useInk } from "@/ui/tokens";

const BAR_HEIGHT = 10;
const RESHARE_MS = 300;

export function Distribution({
  title,
  probabilities,
  chosen,
  onPick,
  disabled,
  testID = "distribution",
}: {
  title: string;
  probabilities?: Record<string, number>;
  /** The chosen option's label; null reads as "none of these". */
  chosen: string | null;
  onPick?: (label: string) => void;
  disabled?: boolean;
  testID?: string;
}) {
  const reduced = useReducedMotion();
  // The ground's own status green and strong hairline: the page's in either scheme, the band's on an entry's detail.
  const ink = useInk();
  const picked = { backgroundColor: ink.ok };
  const rest = { backgroundColor: ink.lineStrong };
  const segments = distributionSegments(probabilities, chosen, !!onPick);
  if (!segments) return null;
  const layout = reduced ? undefined : LinearTransition.duration(RESHARE_MS).easing(EASE_IN_OUT);
  const summary = segments.map((x) => `${x.label} ${x.percent}%`).join(", ");
  return (
    <View style={styles.wrap} testID={testID}>
      <Text variant="caption" tone="ink3">
        {title}
      </Text>
      <View style={styles.bar} accessible accessibilityRole="image" accessibilityLabel={summary}>
        {segments.map((x) => (
          <Animated.View
            key={x.label}
            layout={layout}
            testID={`${testID}-segment-${x.label}`}
            style={[styles.segment, { flexGrow: x.share }, x.picked ? picked : rest]}
          />
        ))}
      </View>
      <View
        style={styles.legend}
        accessibilityRole={onPick ? "radiogroup" : undefined}
        accessibilityLabel={onPick ? title : undefined}
      >
        {segments.map((x) => {
          const muted = x.label === NONE_LABEL || x.label === OTHER_LABEL;
          const body = (
            <>
              <View style={[styles.dot, x.picked ? picked : rest]} />
              <Text
                variant="caption"
                tone={x.picked ? "ink" : "ink2"}
                numberOfLines={1}
                style={[styles.name, x.picked && styles.strong, muted && styles.italic]}
              >
                {x.label}
              </Text>
              <Text variant="caption" tone={x.picked ? "ink" : "ink3"} tabular style={x.picked && styles.strong}>
                {x.percent}%
              </Text>
            </>
          );
          return x.pickable && onPick ? (
            <PressableScale
              key={x.label}
              onPress={() => onPick(x.label)}
              disabled={disabled}
              haptic="selection"
              accessibilityRole="radio"
              accessibilityLabel={`${x.label}, ${x.percent}%`}
              accessibilityState={{ checked: x.picked, disabled: !!disabled }}
              testID={`${testID}-pick-${x.label}`}
              style={styles.item}
            >
              {body}
            </PressableScale>
          ) : (
            <View key={x.label} style={styles.item}>
              {body}
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: SPACE.sm },
  bar: { flexDirection: "row", height: BAR_HEIGHT, gap: 2, borderRadius: RADII.pill, overflow: "hidden" },
  segment: { flexBasis: 0, minWidth: 4, height: "100%" },
  legend: { flexDirection: "row", flexWrap: "wrap", columnGap: SPACE.md, rowGap: SPACE.xs },
  item: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 28, maxWidth: "100%" },
  dot: { width: 8, height: 8, borderRadius: 4 },
  name: { maxWidth: 160, flexShrink: 1 },
  strong: { fontFamily: FONTS.medium },
  italic: { fontStyle: "italic" },
});
