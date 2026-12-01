// Settings › Licences: the notices for the art, icons and fonts the app ships (licence-notices.ts), each under its
// project's name, what the app uses of it and its licence, then the notice word for word. A plain, quiet page: the
// notice small, in mono on the page's grey, selectable so it can be copied.
import { StyleSheet, View } from "react-native";

import { Screen } from "@/ui/Screen";
import { Text } from "@/ui/Text";
import { FONTS, RADII, SPACE, useThemedStyles, type ThemeLook } from "@/ui/tokens";

import { LICENCES } from "./licence-notices";

export function Licences() {
  const themed = useThemedStyles(makeThemed);
  return (
    <Screen contentContainerStyle={styles.content} testID="licences-screen">
      <Text variant="meta" tone="ink3">
        Storelah ships these from other projects, under their own licences.
      </Text>
      {LICENCES.map((l) => (
        <View key={l.name} style={styles.entry} testID={`licence-${l.name}`}>
          <Text variant="headline" accessibilityRole="header">
            {l.name}
          </Text>
          <Text variant="meta" tone="ink3">
            {`${l.use} · ${l.licence}`}
          </Text>
          <Text variant="meta" tone="ink3" selectable>
            {l.source}
          </Text>
          <View style={[styles.notice, themed.notice]}>
            <Text style={[styles.noticeText, themed.noticeText]} selectable>
              {l.text}
            </Text>
          </View>
        </View>
      ))}
    </Screen>
  );
}

// Layout only: it never changes with the scheme.
const styles = StyleSheet.create({
  content: { gap: SPACE.lg, paddingBottom: SPACE.xl },
  entry: { gap: 2 },
  notice: { marginTop: SPACE.sm, padding: SPACE.md, borderRadius: RADII.md, borderCurve: "continuous" },
  noticeText: { fontFamily: FONTS.mono, fontSize: 12, lineHeight: 16 },
});

// Colour only, per scheme (ui/tokens.ts useThemedStyles).
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    notice: { backgroundColor: t.ink.surface },
    noticeText: { color: t.ink.ink2 },
  });
