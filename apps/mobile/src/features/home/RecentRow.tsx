// One row of To-do's Recently added on Home's paper (`poc.html` tdRecentRow, `.rrow`): the title, how long ago it was
// added under it, and on the right when it's due with its time small under that; struck through once done. A tap
// edits it. On To-do's orange receipt the title and when it's due are semibold (`.td-theme .paper .tt`).
import { StyleSheet, View } from "react-native";

import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, SPACE, useLook } from "@/ui/tokens";

import type { RecentItem } from "./today";

/** Without `onOpen` (a template's picture of Home) it is only drawn. */
export function RecentRow({ item, line, onOpen }: { item: RecentItem; line: boolean; onOpen?: () => void }) {
  const due = item.due ? `${item.due}${item.time ? ` at ${item.time}` : ""}` : "";
  const bold = useLook().paperBold ? styles.bold : null;
  return (
    <PressableScale
      onPress={() => onOpen?.()}
      disabled={!onOpen}
      feedback="opacity"
      accessibilityRole="button"
      accessibilityLabel={[item.title, item.done ? "done" : "", `added ${item.ago}`, due].filter(Boolean).join(", ")}
      accessibilityHint="Edits it"
      style={[styles.row, line ? styles.line : null]}
      testID={`home-recent-${item.id}`}
    >
      <View style={styles.words}>
        <Text
          style={[styles.title, bold, item.done ? styles.done : null]}
          tone={item.done ? "ink3" : "ink"}
          numberOfLines={1}
        >
          {item.title}
        </Text>
        <Text style={styles.ago} tone="ink3" numberOfLines={1}>
          {item.ago}
        </Text>
      </View>
      {item.due ? (
        <View style={styles.due}>
          <Text style={[styles.dueWords, bold]} tabular>
            {item.due}
          </Text>
          {item.time ? (
            <Text style={styles.time} tone="ink3" tabular>
              {item.time}
            </Text>
          ) : null}
        </View>
      ) : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  // `.paper .rlist` inset, `.trow.rrow`: 52 high at least, 9 above and below.
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 52,
    paddingVertical: 9,
    marginHorizontal: SPACE.md,
  },
  line: { borderTopWidth: 1, borderTopColor: COLORS.paperLine },
  words: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontFamily: FONTS.regular, fontSize: 17, lineHeight: 22 },
  done: { textDecorationLine: "line-through" },
  ago: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 18 },
  due: { alignItems: "flex-end", gap: 2 },
  dueWords: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20 },
  time: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 16 },
  bold: { fontFamily: FONTS.semibold },
});
