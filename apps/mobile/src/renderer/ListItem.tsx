// The rows every list view draws (the upcoming list on the app page and on Home's sheet, Home's Today card on the dark
// band): a header with the list's title and a quiet summary, then rows with a title, a quieter second line and what
// trails it (an amount, a badge), parted by a soft hairline from the text's left edge (none after the last row), as
// the Notifications rows are. The badge is a soft tinted pill: late in red, due today in blue, anything else grey.
// Every look comes from the ink in place (useInk), so the same parts read on the page, a colour card and the band.
import type { ReactNode } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";

import { Text } from "@/ui/Text";
import { badgeLook, FONTS, RADII, SPACE, TYPE, useInk, type BadgeTone } from "@/ui/tokens";

/** A row's room above and below its words: `regular` for the cards, `compact` where rows are counted to fit (Today). */
export const ROW_PAD = { regular: SPACE.sm + SPACE.xs, compact: SPACE.sm } as const;

/** A list's head: its title in semibold, and a quiet summary across from it (a count, "2 overdue" in red). */
export function ListHeader({ title, summary, tone }: { title: string; summary?: string; tone?: "bad" }) {
  return (
    <View style={styles.header}>
      <Text style={styles.headerTitle} numberOfLines={2} accessibilityRole="header">
        {title}
      </Text>
      {summary ? (
        <Text variant="caption" tone={tone ?? "ink3"} numberOfLines={1} style={styles.summary}>
          {summary}
        </Text>
      ) : null}
    </View>
  );
}

/** A soft tinted pill with a few words ("2d overdue", "Today", "Tomorrow"): one line, never wrapped. */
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

/** `upcomingRelative`'s tone as a badge's: late is red, today blue, the rest grey. */
export function dueTone(tone: "bad" | "warn" | "neutral"): BadgeTone {
  return tone === "bad" ? "bad" : tone === "warn" ? "today" : "neutral";
}

export type ListItemProps = {
  title: string;
  /** The quieter second line (a client, a priority, the time). */
  secondary?: ReactNode;
  secondaryTone?: "ink3" | "bad";
  /** Before the words (a ring, a tick, a to-do's circle). */
  lead?: ReactNode;
  /** After them (an amount, a badge, a button). */
  trailing?: ReactNode;
  /** The hairline under the row: every row but the last. */
  divider?: boolean;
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
  trailing,
  divider = false,
  pad = "regular",
  accessibilityLabel,
  live = false,
  testID,
  rowTestID,
  onLayout,
}: ListItemProps) {
  const ink = useInk();
  return (
    <View style={[styles.row, { paddingVertical: ROW_PAD[pad] }]} onLayout={onLayout} testID={rowTestID}>
      <View
        style={styles.body}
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
          style={[styles.divider, lead ? styles.dividerAfterLead : null, { backgroundColor: ink.line }]}
        />
      ) : null}
    </View>
  );
}

const LEAD = 20;
const GAP = SPACE.sm + SPACE.xs;

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: SPACE.sm,
    marginBottom: SPACE.xs,
  },
  headerTitle: { flexShrink: 1, fontFamily: FONTS.semibold, fontSize: TYPE.lg, lineHeight: 22, letterSpacing: -0.2 },
  summary: { flexShrink: 0, maxWidth: "50%", fontFamily: FONTS.medium },
  badge: {
    flexShrink: 0,
    minHeight: 24,
    justifyContent: "center",
    paddingHorizontal: SPACE.sm + 2,
    paddingVertical: SPACE.xs,
    borderRadius: RADII.pill,
    borderCurve: "continuous",
  },
  badgeText: { fontFamily: FONTS.medium, fontSize: TYPE.sm, lineHeight: 16 },
  row: { flexDirection: "row", alignItems: "center", gap: GAP },
  body: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: GAP },
  lead: { width: LEAD, alignItems: "center" },
  text: { flex: 1, minWidth: 0, gap: 2 },
  // From the words' left edge to the row's end, on the row's bottom edge.
  divider: { position: "absolute", left: 0, right: 0, bottom: 0, height: StyleSheet.hairlineWidth },
  dividerAfterLead: { left: LEAD + GAP },
});
