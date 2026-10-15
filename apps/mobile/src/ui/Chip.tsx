// A status chip (web components/ui Chip): outlined, never tinted. The page background, a hairline, and the tone carried
// by the text alone. On a colour card it reads the card's re-declared tokens, so it stays legible on any fill.
import { StyleSheet, View } from "react-native";

import { Text } from "./Text";
import { FONTS, RADII, useInk } from "./tokens";

export type ChipTone = "neutral" | "ok" | "warn" | "bad" | "ink";

const TEXT_TONE = { neutral: "ink2", ok: "ok", warn: "warn", bad: "bad", ink: "ink" } as const;

export function Chip({ tone = "neutral", children, testID }: { tone?: ChipTone; children: string; testID?: string }) {
  const ink = useInk();
  return (
    <View testID={testID} style={[styles.chip, { backgroundColor: ink.bg, borderColor: ink.line }]}>
      <Text variant="caption" tone={TEXT_TONE[tone]} tabular style={styles.text} numberOfLines={1}>
        {children}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  text: { fontFamily: FONTS.medium },
});
