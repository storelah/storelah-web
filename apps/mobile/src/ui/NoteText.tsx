// A note drawn in full (board round 97 `.sv-note`, noteHtml): its words with their marks, bold in SemiBold and the ink,
// italic in Geist's italic, underlined; a "- " line a bullet and a "1. " line a number, each marker in ink-3 in the
// list's 24 to the left of the words, the items 2 apart. Where a note is cut to one line it is notePlain's words instead.
import { memo } from "react";
import { StyleSheet, Text as RNText, View, type StyleProp, type TextStyle, type ViewStyle } from "react-native";

import { noteBlocks, type NoteRun } from "@storelah/shared/notes/rich";

import { Text } from "./Text";
import { FONTS, useTheme } from "./tokens";

/** `.sv-note ul, .sv-note ol { padding-left: 24px }`, `li + li { margin-top: 2px }`. */
export const NOTE_LIST = { indent: 24, gap: 2 } as const;

/** A run's face: SemiBold for bold (`.sv-note strong { font-weight: 600 }`), Geist's italic faces for italic. */
export function runFace(run: Pick<NoteRun, "bold" | "italic">, regular: string = FONTS.regular): string {
  if (run.bold) return run.italic ? FONTS.semiboldItalic : FONTS.semibold;
  return run.italic ? FONTS.italic : regular;
}

function Runs({ runs, ink }: { runs: readonly NoteRun[]; ink: string }) {
  // An empty line keeps its height (`.sv-note p:empty::before { content: "\200b" }`).
  if (!runs.length) return "\u200b";
  return runs.map((r, i) =>
    r.bold || r.italic || r.underline ? (
      <RNText
        key={i}
        style={[{ fontFamily: runFace(r) }, r.bold ? { color: ink } : null, r.underline ? styles.underline : null]}
      >
        {r.text}
      </RNText>
    ) : (
      r.text
    ),
  );
}

/**
 * A note's lines, formatted. `style` is the words' own (the preview's Regular 16/22 in ink-2); `testID` names the whole
 * note, and each line is `${testID}-line-${i}`.
 */
export const NoteText = memo(function NoteText({
  note,
  style,
  containerStyle,
  testID,
}: {
  note: string;
  style?: StyleProp<TextStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const theme = useTheme();
  const blocks = noteBlocks(note);
  // One plain paragraph is one Text, as a note was before it could be formatted.
  if (blocks.length === 1 && blocks[0]!.kind === "p")
    return (
      <Text style={[style, containerStyle as StyleProp<TextStyle>]} testID={testID}>
        <Runs runs={blocks[0]!.runs} ink={theme.ink.ink} />
      </Text>
    );
  return (
    <View style={containerStyle} testID={testID}>
      {blocks.map((b, i) =>
        b.kind === "p" ? (
          <Text key={i} style={style} testID={testID ? `${testID}-line-${i}` : undefined}>
            <Runs runs={b.runs} ink={theme.ink.ink} />
          </Text>
        ) : (
          <View
            key={i}
            style={[styles.item, i > 0 && blocks[i - 1]!.kind === b.kind ? styles.next : null]}
            testID={testID ? `${testID}-line-${i}` : undefined}
          >
            {/* `li::marker { color: var(--ink-3) }`: the bullet or the number, at the words' size, right against the 24. */}
            <Text
              style={[style, styles.marker, { color: theme.secondaryText }]}
              accessible={false}
              importantForAccessibility="no"
            >
              {b.kind === "ul" ? "•" : `${b.n}.`}
            </Text>
            <Text style={[style, styles.words]}>
              <Runs runs={b.runs} ink={theme.ink.ink} />
            </Text>
          </View>
        ),
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  // `.sv-note u { text-decoration-thickness: 1px }` (React Native draws the font's own underline).
  underline: { textDecorationLine: "underline" },
  item: { flexDirection: "row", alignItems: "flex-start" },
  next: { marginTop: NOTE_LIST.gap },
  // The marker sits in the list's 24, 6 short of the words, as a browser's outside marker does.
  marker: { width: NOTE_LIST.indent, paddingRight: 6, textAlign: "right" },
  words: { flex: 1, minWidth: 0 },
});
