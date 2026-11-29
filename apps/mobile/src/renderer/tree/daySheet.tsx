// A calendar's day in a sheet (`poc.html` v88 SHEETS["exp-day"], SHEETS["td-day"]; rounds 49 and 64): a grabber, "Today"
// or its weekday (600 22/28) over its date ("25 October", 400 15/20, grey), Close on the right, and what's on the day
// under them. A tap on a date opens it (useDaySheet); the date stays picked on the grid after the sheet closes, until the
// page changes. An entry opened from the sheet (its preview, the add form) takes the screen while it's open, and closing
// it comes back to the sheet (`poc.html` calDayBack, td.dayBack): the sheet steps aside first, so two sheets are never
// presented at once.
import { useEffect, useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { monthName } from "@storelah/shared/money/ymd";

import { DrawerShell } from "@/features/setup/Drawer";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, SECONDARY_TEXT } from "@/ui/tokens";

import { useTree } from "./bind";
import { sheetKey, stateKey, treeStore } from "./store";
import { weekday } from "./todo";

/** "25 October": a day sheet's date, with no ordinal. */
export const sheetDate = (date: string): string => `${Number(date.slice(8, 10))} ${monthName(date)}`;

/**
 * Which date's sheet is open, by the date state `pick` names: the phone's own, under the card's owner, so the pick
 * (which the page may share) stays when the sheet closes.
 */
export function useDaySheet(pick: string | undefined): [string | null, (date: string | null) => void] {
  const { slug, config, owner } = useTree();
  const key = pick ? sheetKey(stateKey(config, owner, pick), owner) : "";
  const open = treeStore(slug)((s) => (key ? s.values[key] : undefined));
  const set = (date: string | null) => {
    if (key) treeStore(slug).getState().setValue(key, date);
  };
  return [typeof open === "string" ? open : null, set];
}

/** What a row in the sheet does: step the sheet aside, then open what it opens. */
export type Leave = (go: () => void) => void;

export function DaySheet({
  date,
  todayWord,
  onClose,
  testID,
  children,
}: {
  date: string;
  /** "Today", said for the server's today in place of its weekday. */
  todayWord: string;
  onClose: () => void;
  testID: string;
  children: (leave: Leave) => ReactNode;
}) {
  const { today, rowOpen } = useTree();
  // Stepping aside: the sheet's Modal goes before the entry's comes, a frame later.
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  useEffect(() => {
    if (!leaving) return;
    const frame = requestAnimationFrame(() => {
      leaving();
      setLeaving(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [leaving]);
  const leave: Leave = (go) => setLeaving(() => go);
  if (leaving || rowOpen) return null;
  const title = date === today ? todayWord : weekday(date);
  const sub = sheetDate(date);
  return (
    <DrawerShell onClose={onClose} testID={testID}>
      <View style={styles.content}>
        <View style={styles.grab} />
        <View style={styles.head}>
          <View
            style={styles.heading}
            accessible
            accessibilityRole="header"
            accessibilityLabel={`${title}, ${sub}`}
            testID={`${testID}-title`}
          >
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
            <Text style={styles.sub} numberOfLines={1}>
              {sub}
            </Text>
          </View>
          <PressableScale
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
            style={styles.close}
            testID={`${testID}-close`}
          >
            <Icon name="close" size={16} tone="ink2" />
          </PressableScale>
        </View>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.body} bounces={false}>
          {children(leave)}
        </ScrollView>
      </View>
    </DrawerShell>
  );
}

/** A grey card of rows in a day sheet (`.tday .cal-card`): 8 apart, round 12, its rows 14 in. */
export function SheetCard({ children, testID }: { children: ReactNode; testID?: string }) {
  return (
    <View style={styles.card} testID={testID}>
      {children}
    </View>
  );
}

/** One row of a sheet's card: its words on the left, its amount on the right, a hairline under it but the last. */
export function SheetRow({
  title,
  small,
  right,
  line,
  onPress,
  label,
  expanded,
  testID,
}: {
  title: string;
  /** Small grey words after the title: a category, "Expected". */
  small?: string;
  right: ReactNode;
  line: boolean;
  onPress?: () => void;
  label: string;
  expanded?: boolean;
  testID: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={expanded === undefined ? undefined : { expanded }}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.row, line ? styles.line : null, pressed ? styles.pressed : null]}
      testID={testID}
    >
      <Text style={styles.rowTitle} numberOfLines={1}>
        {title}
        {small ? <Text style={styles.small}>{`  ${small}`}</Text> : null}
      </Text>
      <View style={styles.right}>{right}</View>
    </Pressable>
  );
}

/** A card's total (`.cal-total`): its 6 pt dot 8 before the words, the amount on the right, a hairline over it. */
export function SheetTotal({
  dot,
  words,
  amount,
  label,
  testID,
}: {
  dot: string;
  words: string;
  amount: ReactNode;
  label: string;
  testID: string;
}) {
  return (
    <View style={styles.total} accessible accessibilityLabel={label} testID={testID}>
      <View style={styles.totalWords}>
        <View style={[styles.dot, { backgroundColor: dot }]} />
        <Text style={styles.totalText}>{words}</Text>
      </View>
      <View style={styles.right}>{amount}</View>
    </View>
  );
}

/** A quiet line in a sheet: "Nothing spent", "Nothing on this day". */
export function SheetQuiet({ text, testID }: { text: string; testID: string }) {
  return (
    <Text style={styles.quiet} testID={testID}>
      {text}
    </Text>
  );
}

/** Money, a row's or a total's: 400 16/22 in a row, 600 in a total. */
export function SheetAmount({ children, total = false }: { children: ReactNode; total?: boolean }) {
  return (
    <Text style={total ? styles.totalText : styles.rowWords} tabular>
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  // `.sheet-up.tday`: 8 at the top, 16 in; the shell keeps 34 under it.
  content: { flexShrink: 1, minHeight: 0, paddingTop: 8, paddingHorizontal: 16, gap: 14 },
  grab: { alignSelf: "center", width: 36, height: 5, borderRadius: 3, backgroundColor: COLORS.lineStrong },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  heading: { flexShrink: 1, minWidth: 0 },
  title: { fontFamily: FONTS.semibold, fontSize: 22, lineHeight: 28, letterSpacing: -0.48, color: COLORS.ink },
  sub: { marginTop: 2, fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20, color: SECONDARY_TEXT },
  close: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.surface,
  },
  scroll: { flexGrow: 0, flexShrink: 1 },
  // `.eday .tday-body`: 4 more in, the cards 8 apart.
  body: { gap: 8, paddingHorizontal: 4 },
  card: { backgroundColor: COLORS.surface, borderRadius: 12, borderCurve: "continuous", paddingHorizontal: 14 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    minHeight: 40,
    paddingVertical: 9,
  },
  line: { borderBottomWidth: 1, borderBottomColor: COLORS.line },
  pressed: { opacity: 0.6 },
  rowTitle: { flexShrink: 1, fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22, color: COLORS.ink },
  small: { fontFamily: FONTS.regular, fontSize: 13, color: SECONDARY_TEXT },
  right: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 },
  rowWords: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22, color: COLORS.ink },
  total: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
  },
  totalWords: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  totalText: { fontFamily: FONTS.semibold, fontSize: 16, lineHeight: 22, color: COLORS.ink },
  // `.eday .cal-sum .quiet`.
  quiet: {
    paddingTop: 4,
    paddingBottom: 8,
    paddingHorizontal: 2,
    fontFamily: FONTS.regular,
    fontSize: 15,
    lineHeight: 20,
    color: SECONDARY_TEXT,
  },
});
