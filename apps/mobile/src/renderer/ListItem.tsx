// The rows every list view draws (the upcoming list on the app page and on Home's sheet, Home's Today card on the dark
// band): under the card's head (CardParts' CardTitle), rows with a title, a quieter second line and what
// trails it (an amount, a badge), parted by a soft hairline from the text's left edge (none after the last row), as
// the Notifications rows are. The badge is a soft tinted pill: late in red, due within the day in amber, anything else grey.
// Every look comes from the ink in place (useInk), so the same parts read on the page, a colour card and the band.
import type { ReactNode } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";

import type { DueTone } from "@storelah/shared/render/due";

import { Text } from "@/ui/Text";
import { badgeLook, RADII, SPACE, TEXT, useInk, type BadgeTone } from "@/ui/tokens";

/** A row's room above and below its words: `regular` for the cards, `compact` where rows are counted to fit (Today). */
export const ROW_PAD = { regular: SPACE.sm + SPACE.xs, compact: SPACE.sm } as const;

/**
 * A compact row's least height: a two-line row's (its 22 pt title, 2 pt gap, 16 pt second line and its room above and
 * below), so every compact row is as tall with or without a second line and a list counted in rows fits exactly.
 */
export const COMPACT_ROW_HEIGHT = ROW_PAD.compact * 2 + 22 + 2 + 16;

/** A soft tinted pill with a few words ("7d left", "5h left", "Today", "3h ago"): one line, never wrapped. */
export function Badge({ tone = "neutral", children, testID }: { tone?: BadgeTone; children: string; testID?: string }) {
  const look = badgeLook(tone, useInk());
  return (
    <View style={[styles.badge, { backgroundColor: look.bg }]} testID={testID}>
      <Text tabular numberOfLines={1} style={[styles.badgeText, { color: look.text }]}>
        {children}
      </Text>
    </View>
  );
}

/** A due badge's tone (@storelah/shared/render/due) as a badge's: late is red, due within the day amber, later grey. */
export function dueTone(tone: DueTone): BadgeTone {
  return tone === "late" ? "bad" : tone === "soon" ? "soon" : "neutral";
}

export type ListItemProps = {
  title: string;
  /** The quieter second line (a client, a priority, the time). */
  secondary?: ReactNode;
  secondaryTone?: "ink3" | "bad";
  /** Before the words (a ring, a tick, a to-do's circle). */
  lead?: ReactNode;
  /**
   * A control in the lead's place (a to-do's check on Home): outside the words' one accessible element, so VoiceOver
   * reaches it on its own. A row has a lead or a control, not both.
   */
  control?: ReactNode;
  /** After them (an amount, a badge, a button). */
  trailing?: ReactNode;
  /** The hairline under the row: every row but the last. */
  divider?: boolean;
  /** The hairline runs the row's whole width, not from the words' left edge. */
  dividerFull?: boolean;
  /**
   * A 1 pt line on the row's top edge, its whole width (Home's Today list, the first row included): the list's rows
   * are parted above each one, so none trails the last.
   */
  topLine?: boolean;
  pad?: keyof typeof ROW_PAD;
  /** What VoiceOver reads for the row's words; they are read as one element. */
  accessibilityLabel: string;
  /** Announces changes (a capture's step) politely. */
  live?: boolean;
  /** On the words (what VoiceOver reads). */
  testID?: string;
  /** On the whole row, its trailing badge or button included. */
  rowTestID?: string;
  onLayout?: (e: LayoutChangeEvent) => void;
};

export function ListItem({
  title,
  secondary,
  secondaryTone = "ink3",
  lead,
  control,
  trailing,
  divider = false,
  dividerFull = false,
  topLine = false,
  pad = "regular",
  accessibilityLabel,
  live = false,
  testID,
  rowTestID,
  onLayout,
}: ListItemProps) {
  const ink = useInk();
  return (
    <View
      style={[styles.row, { paddingVertical: ROW_PAD[pad] }, pad === "compact" ? styles.compact : null]}
      onLayout={onLayout}
      testID={rowTestID}
    >
      {topLine ? <View pointerEvents="none" style={[styles.topLine, { backgroundColor: ink.line }]} /> : null}
      {control ? <View style={[styles.lead, pad === "compact" ? styles.compactControl : null]}>{control}</View> : null}
      <View
        style={[styles.body, pad === "compact" ? styles.compactBody : null]}
        accessible
        accessibilityLabel={accessibilityLabel}
        accessibilityLiveRegion={live ? "polite" : undefined}
        testID={testID}
      >
        {lead ? <View style={styles.lead}>{lead}</View> : null}
        <View style={styles.text}>
          <Text numberOfLines={1}>{title}</Text>
          {secondary ? (
            <Text variant="caption" tone={secondaryTone} numberOfLines={1}>
              {secondary}
            </Text>
          ) : null}
        </View>
      </View>
      {trailing}
      {divider ? (
        <View
          pointerEvents="none"
          testID={rowTestID || testID ? `${rowTestID ?? testID}-divider` : undefined}
          style={[styles.divider, lead && !dividerFull ? styles.dividerAfterLead : null, { backgroundColor: ink.line }]}
        />
      ) : null}
    </View>
  );
}

const LEAD = 20;
const GAP = SPACE.sm + SPACE.xs;
/** A compact row's room between its lead and its words (the Home reference's 8 pt). */
const COMPACT_GAP = SPACE.sm;

const styles = StyleSheet.create({
  badge: {
    flexShrink: 0,
    minHeight: 24,
    justifyContent: "center",
    paddingHorizontal: SPACE.sm + 2,
    paddingVertical: SPACE.xs,
    borderRadius: RADII.pill,
    borderCurve: "continuous",
  },
  badgeText: TEXT.eyebrow,
  row: { flexDirection: "row", alignItems: "center", gap: GAP },
  compact: { minHeight: COMPACT_ROW_HEIGHT },
  body: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: GAP },
  compactBody: { gap: COMPACT_GAP },
  // The row's gap is the regular one; a compact row's control keeps the compact gap to its words, as a lead does.
  compactControl: { marginRight: COMPACT_GAP - GAP },
  lead: { width: LEAD, alignItems: "center" },
  text: { flex: 1, minWidth: 0, gap: 2 },
  // From the words' left edge to the row's end, on the row's bottom edge.
  divider: { position: "absolute", left: 0, right: 0, bottom: 0, height: StyleSheet.hairlineWidth },
  dividerAfterLead: { left: LEAD + GAP },
  topLine: { position: "absolute", left: 0, right: 0, top: 0, height: 1 },
});
