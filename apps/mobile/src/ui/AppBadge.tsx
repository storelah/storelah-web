// An app's badge (the Templates board's round 46 appBadge, `.rr-b`): its name on a small pill in its template's poster
// colours, so a row or a group reads as that app's poster on Home's shelf. One component for Home's Recently added, its
// full list and the Messages sheet's groups. The colours are read from the template (lookOf(templateSlug).poster), the
// same in the light and the dark; a template without a poster takes storelah's blue.
import { StyleSheet, View } from "react-native";

import { Text } from "./Text";
import { FONTS, lookOf } from "./tokens";

/** `.rr-b`: 24 high, 10 in at its sides, fully round, 13 pt semibold. */
export const APP_BADGE = { height: 24, pad: 10 };

export function AppBadge({
  name,
  templateSlug,
  testID,
}: {
  name: string;
  /** The template the app was made from: whose poster colours the badge. */
  templateSlug: string | null | undefined;
  testID?: string;
}) {
  const poster = lookOf(templateSlug).poster;
  return (
    <View style={[styles.badge, { backgroundColor: poster.bg }]} testID={testID}>
      <Text style={[styles.words, { color: poster.ink }]} numberOfLines={1}>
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
    paddingHorizontal: APP_BADGE.pad,
    borderRadius: APP_BADGE.height / 2,
    borderCurve: "continuous",
    justifyContent: "center",
  },
  words: { fontFamily: FONTS.semibold, fontSize: 13, lineHeight: 18 },
});
