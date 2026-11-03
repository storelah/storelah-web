// One entry in a list: its title, a grey meta line ("Food · Cash"), and what trails it (an amount, a badge, a green ↗
// for a recent best), parted from the next by a hairline. Sized for where it is drawn: Home's dark band, an app page,
// or inside a grey card. Every colour comes from the ink in place, so it reads on the band as on the page.
// Optional parts for lists that hold more than entries (Home's band): a `lead` before the words (a capture's working
// ring, its tick), a line on the row's top edge instead of the divider under it, the meta line in red, and an
// `accessory` after everything (a remove ×, a dismiss) that stays its own button for VoiceOver.
import type { ReactNode } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";

import { TrendArrow } from "@/renderer/GlanceParts";
import { Badge } from "@/renderer/ListItem";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { GLANCE_TEXT, HOME_TEXT, SPACE, TEXT, useInk, WIDGET, type BadgeTone } from "@/ui/tokens";

export type RowSize = "band" | "page" | "card" | "paper";
export type RowTone = "bad" | "warn" | "neutral";

/** A widget's tone as a list badge's (late red, soon amber, else grey). */
export const badgeTone = (tone: RowTone): BadgeTone => (tone === "warn" ? "soon" : tone);

export type EntryRowProps = {
  title: string;
  meta?: string;
  trailing?: string;
  trailingIcon?: "trendUp";
  badge?: { label: string; tone: RowTone };
  divider?: boolean;
  /** A 1 pt line on the row's top edge, its whole width (a list parted above every row, the first included). */
  topLine?: boolean;
  size: RowSize;
  /** Taller than the size's own row; the words stay centred in it. */
  minHeight?: number;
  /** Before the words: a capture's ring or tick. */
  lead?: ReactNode;
  metaTone?: "ink3" | "bad";
  /** After everything, outside the row's spoken words: its own button (remove, dismiss). */
  accessory?: ReactNode;
  /** The row's words open it (a button: its accessory stays its own); without it they are plain text. */
  onPress?: () => void;
  /** What VoiceOver reads for the row; its words by default. */
  accessibilityLabel?: string;
  /** Announces changes (a capture's step) politely. */
  live?: boolean;
  onLayout?: (e: LayoutChangeEvent) => void;
  /** On the whole row. */
  testID?: string;
  /** On the row's spoken words (what VoiceOver reads as one element). */
  bodyTestID?: string;
};

/** TrendArrow is drawn at 18 pt; the ↗ beside a value is 16. */
const ICON_SCALE = WIDGET.trendIcon / 18;

export function EntryRow({
  title,
  meta,
  trailing,
  trailingIcon,
  badge,
  divider = false,
  topLine = false,
  size,
  minHeight,
  lead,
  metaTone = "ink3",
  accessory,
  onPress,
  accessibilityLabel,
  live = false,
  onLayout,
  testID,
  bodyTestID,
}: EntryRowProps) {
  const ink = useInk();
  const spoken =
    accessibilityLabel ??
    [title, meta, trailing, trailingIcon ? "recent" : undefined, badge?.label].filter(Boolean).join(", ");
  const gap = size === "band" ? SPACE.sm : size === "paper" ? WIDGET.task.gap.paper : SPACE.md - SPACE.xs;
  const paper = size === "paper";
  const content = (
    <>
      {lead ? <View style={styles.lead}>{lead}</View> : null}
      <View style={styles.text}>
        <Text style={paper ? HOME_TEXT.row : undefined} numberOfLines={1}>
          {title}
        </Text>
        {meta ? (
          <Text variant="caption" style={paper ? HOME_TEXT.day : undefined} tone={metaTone} numberOfLines={1}>
            {meta}
          </Text>
        ) : null}
      </View>
      {trailing ? (
        <View style={styles.trailing}>
          <Text
            tabular
            style={paper ? HOME_TEXT.row : size === "card" ? TEXT.heading : GLANCE_TEXT.unit}
            numberOfLines={1}
          >
            {trailing}
          </Text>
          {trailingIcon === "trendUp" ? (
            <View style={styles.icon} testID="entry-trend-up">
              <TrendArrow up color={ink.ok} />
            </View>
          ) : null}
        </View>
      ) : null}
      {badge ? <Badge tone={badgeTone(badge.tone)}>{badge.label}</Badge> : null}
    </>
  );
  return (
    <View
      style={[styles.row, paper && styles.inset, { minHeight: Math.max(minHeight ?? 0, WIDGET.row[size]), gap }]}
      onLayout={onLayout}
      testID={testID ?? "entry-row"}
    >
      {topLine ? <View pointerEvents="none" style={[styles.topLine, { backgroundColor: ink.line }]} /> : null}
      {onPress ? (
        <PressableScale
          onPress={onPress}
          feedback="opacity"
          accessibilityRole="button"
          accessibilityLabel={spoken}
          accessibilityHint="Opens this entry"
          style={[styles.body, styles.press, { gap }]}
          testID={bodyTestID}
        >
          {content}
        </PressableScale>
      ) : (
        <View
          style={[styles.body, { gap }]}
          accessible
          accessibilityLabel={spoken}
          accessibilityLiveRegion={live ? "polite" : undefined}
          testID={bodyTestID}
        >
          {content}
        </View>
      )}
      {accessory}
      {divider ? (
        <View pointerEvents="none" testID="row-divider" style={[styles.divider, { backgroundColor: ink.line }]} />
      ) : null}
    </View>
  );
}

/** A lead's box: as wide as a to-do's 20 pt circle, so a list's words start level whatever leads them. */
const LEAD = 20;

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  // On Home's receipt a row runs the phone's width, its words inset (`poc.html` .erow).
  inset: { paddingHorizontal: SPACE.md },
  body: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center" },
  lead: { width: LEAD, alignItems: "center" },
  press: { alignSelf: "stretch" },
  text: { flex: 1, minWidth: 0 },
  trailing: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 },
  icon: {
    width: WIDGET.trendIcon,
    height: WIDGET.trendIcon,
    alignItems: "center",
    justifyContent: "center",
    transform: [{ scale: ICON_SCALE }],
  },
  divider: { position: "absolute", left: 0, right: 0, bottom: 0, height: 1 },
  topLine: { position: "absolute", left: 0, right: 0, top: 0, height: 1 },
});
