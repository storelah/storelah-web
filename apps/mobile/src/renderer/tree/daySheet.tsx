// A calendar's day in a sheet (`poc.html` v88 SHEETS["exp-day"], SHEETS["td-day"]; rounds 49 and 64): a Drawer with
// v88's head, "Today" or its weekday (600 22/28) over its date ("25 October", 400 15/20, grey) and Close on the right,
// and what's on the day under them. A tap on a date opens it (useDaySheet); the date stays picked on the grid after the
// sheet closes, until the page changes. What a tick in it says ("Done" and its Undo, or why it was refused) shows over
// the sheet, as the page's toast is under its scrim. An entry opened from the sheet (its preview, the add form) takes
// the screen while it's open, and closing it comes back to the sheet (`poc.html` calDayBack, td.dayBack): the sheet
// steps aside first, so two sheets are never presented at once.
import { useEffect, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { monthName } from "@storelah/shared/money/ymd";

import { Drawer } from "@/features/setup/Drawer";
import { Text } from "@/ui/Text";
import { FONTS, useThemedStyles, type ThemeLook } from "@/ui/tokens";

import { useTree } from "./bind";
import { sheetKey, stateKey, treeStore } from "./store";
import { SHEET_TICK, weekday } from "./todo";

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
  return (
    <Drawer
      title={date === today ? todayWord : weekday(date)}
      sub={sheetDate(date)}
      small
      toast
      // A To-do row's tick is pulled into the gutter; the scroll reaches as far, so its whole target takes a tap.
      reach={SHEET_TICK.reach}
      onClose={onClose}
      testID={testID}
    >
      <View style={styles.body}>{children(leave)}</View>
    </Drawer>
  );
}

/** A grey card of rows in a day sheet (`.tday .cal-card`): 8 apart, round 12, its rows 14 in. */
export function SheetCard({ children, testID }: { children: ReactNode; testID?: string }) {
  const themed = useThemedStyles(makeThemed);
  return (
    <View style={[styles.card, themed.surface]} testID={testID}>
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
  const themed = useThemedStyles(makeThemed);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={expanded === undefined ? undefined : { expanded }}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.row, line ? [styles.line, themed.line] : null, pressed ? styles.pressed : null]}
      testID={testID}
    >
      <Text style={[styles.rowTitle, themed.ink]} numberOfLines={1}>
        {title}
        {small ? <Text style={[styles.small, themed.secondary]}>{`  ${small}`}</Text> : null}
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
  const themed = useThemedStyles(makeThemed);
  return (
    <View style={[styles.total, themed.top]} accessible accessibilityLabel={label} testID={testID}>
      <View style={styles.totalWords}>
        <View style={[styles.dot, { backgroundColor: dot }]} />
        <Text style={[styles.totalText, themed.ink]}>{words}</Text>
      </View>
      <View style={styles.right}>{amount}</View>
    </View>
  );
}

/** A quiet line in a sheet: "Nothing spent", "Nothing on this day". */
export function SheetQuiet({ text, testID }: { text: string; testID: string }) {
  const themed = useThemedStyles(makeThemed);
  return (
    <Text style={[styles.quiet, themed.secondary]} testID={testID}>
      {text}
    </Text>
  );
}

/** Money, a row's or a total's: 400 16/22 in a row, 600 in a total. */
export function SheetAmount({ children, total = false }: { children: ReactNode; total?: boolean }) {
  const themed = useThemedStyles(makeThemed);
  return (
    <Text style={[total ? styles.totalText : styles.rowWords, themed.ink]} tabular>
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  // `.eday .tday-body`: 4 more in, the cards 8 apart.
  body: { gap: 8, paddingHorizontal: 4 },
  // `.spent-all`: the first row 4 under the card's edge.
  card: {
    borderRadius: 12,
    borderCurve: "continuous",
    paddingHorizontal: 14,
    paddingTop: 4,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    minHeight: 40,
    paddingVertical: 9,
  },
  line: { borderBottomWidth: 1 },
  pressed: { opacity: 0.6 },
  rowTitle: { flexShrink: 1, fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22 },
  small: { fontFamily: FONTS.regular, fontSize: 13 },
  right: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 },
  rowWords: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22 },
  total: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingVertical: 12,
    borderTopWidth: 1,
  },
  totalWords: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  totalText: { fontFamily: FONTS.semibold, fontSize: 16, lineHeight: 22 },
  // `.eday .cal-sum .quiet` (`.r.quiet`: the day sheet's rows are 400 16/22).
  quiet: {
    paddingTop: 4,
    paddingBottom: 8,
    paddingHorizontal: 2,
    fontFamily: FONTS.regular,
    fontSize: 16,
    lineHeight: 22,
  },
});

// Colour only, one set per scheme (useThemedStyles): the sheet's grey cards (`.tday .cal-card`, `--surface`), their
// hairlines, and the page's inks.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    surface: { backgroundColor: t.ink.surface },
    line: { borderBottomColor: t.ink.line },
    top: { borderTopColor: t.ink.line },
    ink: { color: t.ink.ink },
    secondary: { color: t.secondaryText },
  });
