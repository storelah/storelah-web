// `lines`: the short reasoning, in her numbers (`poc.html` `.calc`), or in a sheet its paragraphs (`.why-lines`). Each
// line shows when its condition holds, and the engine's named values decide that, so a card can't say something its
// figures don't. With `style: "sentence"` (v69), the lines shown in a sheet run on as one paragraph in the summary's
// type, each figure a soft chip of the app's colour (sentence.tsx SentenceWords).
import { useContext } from "react";
import { StyleSheet, View } from "react-native";

import { fillText, holds } from "@storelah/shared/blocks/bind";

import { Text } from "@/ui/Text";
import { FONTS, useThemedStyles, type ThemeLook } from "@/ui/tokens";

import { useBound, type BlockProps } from "./bind";
import { SentenceWords } from "./sentence";
import { InSheetContext } from "./sheet";

type Line = { if?: unknown; text: string };

/** A figure that doesn't break across lines, "RM 33" whole (`.why-lines b`). */
const keepTogether = (text: string) => text.replace(/ /g, "\u00a0");

export function LinesBlock({ node }: BlockProps) {
  const scope = useBound(node);
  const inSheet = useContext(InSheetContext);
  const themed = useThemedStyles(makeThemed);
  const shown = ((node.lines ?? []) as Line[]).filter((l) => l.if === undefined || holds(l.if, scope));
  if (shown.length === 0) return null;
  if (inSheet && node.style === "sentence")
    return <SentenceWords lines={shown.map((l) => l.text)} scope={scope} testID={node.id} />;
  const look = inSheet ? sheet : styles;
  return (
    <View style={[look.box, inSheet ? null : themed.box]} testID={node.id}>
      {shown.map((line, i) => (
        <Text key={i} style={[look.line, themed.line]} tabular>
          {fillText(line.text, scope).map((s, k) => (
            <Text key={k} style={s.bold ? [look.bold, themed.bold] : [look.line, themed.line]}>
              {inSheet && s.bold ? keepTogether(s.text) : s.text}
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
  },
  line: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20 },
  bold: { fontFamily: FONTS.semibold, fontSize: 15, lineHeight: 20 },
});

const sheet = StyleSheet.create({
  box: { gap: 14, paddingBottom: 6 },
  line: { fontFamily: FONTS.regular, fontSize: 17, lineHeight: 25 },
  bold: { fontFamily: FONTS.semibold, fontSize: 17, lineHeight: 25 },
});

// Colour only, one set per scheme (useThemedStyles): `.calc`'s page-coloured box on the card, its lines in ink-2 and
// its figures in ink.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    box: { backgroundColor: t.ink.bg },
    line: { color: t.ink.ink2 },
    bold: { color: t.ink.ink },
  });
