// A status chip (web components/ui Chip): outlined, never tinted. The page background, a half-point line, and the tone
// carried by the text alone. On a colour card it reads the card's re-declared tokens, so it stays legible on any fill.
import { StyleSheet, View } from "react-native";

import { Text } from "./Text";
import { RADII, useInk } from "./tokens";

export type ChipTone = "neutral" | "ok" | "warn" | "bad" | "ink";

const TEXT_TONE = { neutral: "ink2", ok: "ok", warn: "warn", bad: "bad", ink: "ink" } as const;

/** The chip's height and edge (the Home reference's 22 pt pill with a 0.5 pt line); it grows with larger text. */
export const CHIP_HEIGHT = 22;
const CHIP_EDGE = 0.5;

export function Chip({ tone = "neutral", children, testID }: { tone?: ChipTone; children: string; testID?: string }) {
  const ink = useInk();
  return (
    <View testID={testID} style={[styles.chip, { backgroundColor: ink.bg, borderColor: ink.line }]}>
      <Text
        variant="eyebrow"
        tone={TEXT_TONE[tone]}
        // "On track" is drawn in the ok green itself, as the reference draws it, not deepened toward ink for contrast.
        style={tone === "ok" ? { color: ink.ok } : undefined}
        tabular
        numberOfLines={1}
      >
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
    minHeight: CHIP_HEIGHT,
    paddingHorizontal: 9,
    borderRadius: RADII.pill,
    borderWidth: CHIP_EDGE,
  },
});
