// An app's badge (the Templates board's round 63, "App colour"): its name on a small pill in the app's own colour, from
// its template (lookOf(templateSlug).poster.badge): Expenses #0077b6 with white words, To-do #ffb627 with #3d1a00, and
// storelah's blue for a template without its own; the same in the light and the dark. A badge means a reminder: the
// Notifications cards and the Messages sheet's groups carry it; Home's Recently added names the app in words instead.
import { StyleSheet, View } from "react-native";

import { Text } from "./Text";
import { lookOf } from "./tokens";

/** The badge (round 63): 20 high, 2 by 8 in, fully round, 12/16 Medium on one line. */
export const APP_BADGE = { height: 20, padV: 2, padH: 8 };

export function AppBadge({
  name,
  templateSlug,
  testID,
}: {
  name: string;
  /** The template the app was made from: whose colour the badge is. */
  templateSlug: string | null | undefined;
  testID?: string;
}) {
  const { fill, ink } = lookOf(templateSlug).poster.badge;
  return (
    <View style={[styles.badge, { backgroundColor: fill }]} testID={testID}>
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
    height: APP_BADGE.height,
    paddingVertical: APP_BADGE.padV,
    paddingHorizontal: APP_BADGE.padH,
    borderRadius: APP_BADGE.height / 2,
    justifyContent: "center",
  },
});
