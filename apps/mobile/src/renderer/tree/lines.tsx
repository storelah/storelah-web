// `lines`: the short reasoning, in her numbers (`poc.html` `.calc`). Each line shows when its condition holds, and the
// engine's named values decide that, so a card can't say something its figures don't.
import { StyleSheet, View } from "react-native";

import { fillText, holds } from "@storelah/shared/blocks/bind";

import { Text } from "@/ui/Text";
import { COLORS, FONTS } from "@/ui/tokens";

import { useBound, type BlockProps } from "./bind";

type Line = { if?: unknown; text: string };

export function LinesBlock({ node }: BlockProps) {
  const scope = useBound(node);
  const shown = ((node.lines ?? []) as Line[]).filter((l) => l.if === undefined || holds(l.if, scope));
  if (shown.length === 0) return null;
  return (
    <View style={styles.box} testID={node.id}>
      {shown.map((line, i) => (
        <Text key={i} style={styles.line} tabular>
          {fillText(line.text, scope).map((s, k) => (
            <Text key={k} style={s.bold ? styles.bold : styles.line}>
              {s.text}
            </Text>
          ))}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    gap: 6,
    marginTop: 8,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: COLORS.bg,
  },
  line: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20, color: COLORS.ink2 },
  bold: { fontFamily: FONTS.semibold, fontSize: 15, lineHeight: 20, color: COLORS.ink },
});
