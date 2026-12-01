// Notifications' app filter (board v103 `.n-apps`, rounds 76 and 77): a quiet row under "Today | Coming up", "All" then
// each app that sends reminders (`timelineFilters`, from the apps the person has), wrapping. Each choice is a 44 pt
// target around a pill padded 6 by 14: the one picked in Medium ink on the soft grey, the rest plain grey words. It
// narrows the list's cards and Pick a day's dots, a view only (Timeline.tsx).
import { StyleSheet, View } from "react-native";

import type { TimelineFilter } from "@storelah/shared/notify/timeline";

import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { FONTS, useShelfInk } from "@/ui/tokens";

/** The row's measures (`.n-apps`): 2 above, -6 below, -2 at the left; 2 between targets; 44 pt targets, pills 6 by 14. */
export const APP_FILTER = { target: 44, pad: 2, pillY: 6, pillX: 14, size: 16, line: 22 };

export function AppFilter({
  options,
  value,
  onChange,
}: {
  options: readonly TimelineFilter[];
  value: string;
  onChange: (value: string) => void;
}) {
  const shelf = useShelfInk();
  return (
    <View style={styles.row} accessibilityLabel="Show reminders from" testID="notifications-apps">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <PressableScale
            key={o.value}
            onPress={() => onChange(o.value)}
            feedback="opacity"
            accessibilityRole="button"
            accessibilityLabel={o.label}
            accessibilityState={{ selected: on }}
            style={styles.target}
            testID={`notifications-app-${o.value}`}
          >
            <View style={[styles.pill, on ? { backgroundColor: shelf.surface } : null]}>
              <Text
                style={[styles.words, on ? [styles.on, { color: shelf.ink }] : { color: shelf.ink3 }]}
                numberOfLines={1}
              >
                {o.label}
              </Text>
            </View>
          </PressableScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: APP_FILTER.pad,
    marginTop: 2,
    marginBottom: -6,
    marginLeft: -2,
  },
  target: {
    minHeight: APP_FILTER.target,
    paddingHorizontal: APP_FILTER.pad,
    alignItems: "center",
    justifyContent: "center",
  },
  pill: {
    paddingVertical: APP_FILTER.pillY,
    paddingHorizontal: APP_FILTER.pillX,
    borderRadius: 999,
    borderCurve: "continuous",
  },
  words: { fontFamily: FONTS.regular, fontSize: APP_FILTER.size, lineHeight: APP_FILTER.line, letterSpacing: 0 },
  on: { fontFamily: FONTS.medium },
});
