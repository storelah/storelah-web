// An app's badge (the Templates board's round 63, "App colour"): its name on a small badge in the app's own colour, from
// its template (lookOf(templateSlug).poster.badge): Expenses #0077b6 with white words, To-do #ffb627 with #3d1a00, and
// storelah's blue for a template without its own; the same in the light and the dark. Wherever a row says whose it is:
// Notifications' cards, Home's Recently added (round 83) and a row's preview.
import { StyleSheet, View } from "react-native";

import { Text } from "./Text";
import { lookOf } from "./tokens";

/**
 * The badge (board v110, round 81: "less rounded and more well spaced"): Radix Themes' Badge at size 2, 24 high, 4 by 8
 * in, 4 corners, 12/16 Medium on one line. 24 is its height at the default text size: it grows with Dynamic Type, so
 * larger words are never cut.
 */
export const APP_BADGE = { height: 24, padV: 4, padH: 8, radius: 4 };

export function AppBadge({
  name,
  templateSlug,
  shrink = false,
  testID,
}: {
  name: string;
  /** The template the app was made from: whose colour the badge is. */
  templateSlug: string | null | undefined;
  /**
   * It gives way to what follows it on a full row, its name ending in an ellipsis (Recently added's time). Otherwise it
   * keeps its width and what is beside it gives way.
   */
  shrink?: boolean;
  testID?: string;
}) {
  const { fill, ink } = lookOf(templateSlug).poster.badge;
  return (
    <View style={[styles.badge, shrink ? styles.shrink : null, { backgroundColor: fill }]} testID={testID}>
      <Text variant="badge" style={{ color: ink }} numberOfLines={1}>
        {name}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexShrink: 0,
    alignSelf: "flex-start",
    minHeight: APP_BADGE.height,
    paddingVertical: APP_BADGE.padV,
    paddingHorizontal: APP_BADGE.padH,
    borderRadius: APP_BADGE.radius,
    justifyContent: "center",
  },
  shrink: { flexShrink: 1, minWidth: 0 },
});
