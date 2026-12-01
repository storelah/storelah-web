// `note`: a quiet line. Words with holes centred above the grid ("Moved from 25 Oct. Kept in Oct and Nov changed."), or a
// list of lines under the calendar's grid ("SPayLater ended 31 Jan") (`poc.html` `.cal-note`, `.cal-sum .quiet`).
import { StyleSheet, View } from "react-native";

import { holds, plainText, resolve } from "@storelah/shared/blocks/bind";

import { Text } from "@/ui/Text";
import { FONTS, useTheme } from "@/ui/tokens";

import { useBound, type BlockProps } from "./bind";
import { UNDER_GRID } from "./payCalendar";

export function NoteBlock({ node }: BlockProps) {
  const scope = useBound(node);
  const t = useTheme();
  const quiet = { color: t.secondaryText };
  if (node.if !== undefined && !holds(node.if, scope)) return null;
  if (typeof node.lines === "string") {
    const lines = resolve(node.lines, scope);
    if (!Array.isArray(lines) || lines.length === 0) return null;
    return (
      <View style={[styles.lines, { borderTopColor: t.ink.line }]} testID={node.id}>
        {lines.map((line, i) => (
          <Text key={i} style={[styles.words, quiet]}>
            {String(line)}
          </Text>
        ))}
      </View>
    );
  }
  return (
    <Text style={[styles.words, styles.centred, quiet]} testID={node.id}>
      {plainText(String(node.text ?? ""), scope)}
    </Text>
  );
}

const styles = StyleSheet.create({
  words: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 18 },
  centred: { marginTop: 6, textAlign: "center" },
  lines: { ...UNDER_GRID, gap: 6 },
});
