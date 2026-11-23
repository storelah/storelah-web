// The notification-style pieces shared by Notifications and Chats (web notifications/rows.tsx): a day header, the icon
// tile (Chats) and a row. A Notifications row is plain text (`board-v59` .nrow, round 37: no tile, no dot): the app it
// went into and the time on top (Footnote 13/18), what was said on one line (Subhead semibold 15/20), and, when there is
// one, its status in words under it (Subhead 15/20). Unread is said, not drawn. Its colours come from the ink it is drawn
// in (the dark Notifications screen, an app's light Recordings view). Rows in a day are parted by a hairline in the
// ink's faintest line, inset to the text as iOS lists inset theirs, and none under a day's last row (its next day's
// header parts them). Rows are recycled by FlashList, so nothing here animates on mount.
import { memo, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { dayLabel, groupByDay } from "@storelah/shared/logs/days";
import type { NotificationState } from "@storelah/shared/logs/notification";

import { Icon, type IconName } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { FONTS, SPACE, useInk, type Tone } from "@/ui/tokens";


/** A row item's `last`: the last row of its day, drawn without the hairline under it. */
export type DayItem<T> =
  { type: "header"; key: string; day: string; label: string } | { type: "row"; key: string; row: T; last: boolean };

/** Rows flattened under their day headers, for one FlashList. `now` is the server's clock, never the phone's. */
export function dayItems<T extends { id: string }>(rows: T[], at: (r: T) => string, now: Date): DayItem<T>[] {
  return groupByDay(rows, at).flatMap((g) => [
    { type: "header" as const, key: `day-${g.key}`, day: g.key, label: dayLabel(g.key, now) },
    ...g.items.map((row, n) => ({ type: "row" as const, key: row.id, row, last: n === g.items.length - 1 })),
  ]);
}

/** A day's heading (`.n-dh`): 20/25 SemiBold in ink, 20 above it and 4 under it. */
export function DayHeader({ label }: { label: string }) {
  return (
    <Text accessibilityRole="header" style={styles.header}>
      {label}
    </Text>
  );
}

/** A rounded square with an icon on the ink's surface (a Chats row's lead). */
export function Tile({ icon, tone = "ink2", testID }: { icon: IconName; tone?: Tone; testID?: string }) {
  const ink = useInk();
  return (
    <View testID={testID} style={[styles.tile, { backgroundColor: ink.surface }]}>
      <Icon name={icon} size={20} tone={tone} strokeWidth={1.9} />
    </View>
  );
}

type LogRowProps = {
  /** A Chats row's tile. Notifications rows lead with nothing. */
  lead?: ReactNode;
  /** The row's name on top, beside the time: the app the entry went into. Without it the time goes under the title. */
  label?: string;
  title: string;
  /** The time ("4:41 pm", "Updated 4:41 pm"). */
  meta: string;
  /** One quiet status and its word ("Choose where to save"); none for an entry its app's name already explains. */
  status?: { state: NotificationState; text: string };
  /** A quiet button after the status ("Try again" on a save that failed). */
  action?: { label: string; onPress: () => void };
  unread?: boolean;
  /** The entry a link asked for. */
  highlighted?: boolean;
  /** A hairline under the row: every row of a day but its last. */
  divider?: boolean;
  /** One of the money engine's lines (`poc.html` `.nrow`): larger words, and its date under them. */
  line?: boolean;
  onPress?: () => void;
  testID?: string;
};

export const LogRow = memo(function LogRow({
  lead,
  label,
  title,
  meta,
  status,
  action,
  unread,
  highlighted,
  divider,
  line = false,
  onPress,
  testID,
}: LogRowProps) {
  const ink = useInk();
  const a11y = [unread ? "Unread" : null, label, title, meta, status?.text].filter(Boolean).join(", ");
  const named = label != null;
  const body = (
    <>
      {lead}
      <View style={styles.text}>
        {named ? (
          <View style={styles.top}>
            <Text tone="ink3" numberOfLines={1} style={[styles.foot, styles.name]}>
              {label}
            </Text>
            <Text tone="ink3" tabular style={styles.foot}>
              {meta}
            </Text>
          </View>
        ) : null}
        <Text tone="ink" numberOfLines={named ? 1 : 2} style={named ? styles.title : line ? styles.lineTitle : null}>
          {title}
        </Text>
        {!named || status ? (
          <View style={styles.status}>
            {named ? null : (
              <Text variant="caption" tone="ink3" style={line ? styles.lineDate : null}>
                {status ? `${meta} ·` : meta}
              </Text>
            )}
            {status ? (
              <Text
                tone={status.state === "needs" ? "ink" : "ink2"}
                numberOfLines={1}
                style={[styles.subhead, styles.flex]}
                testID={testID ? `${testID}-status-${status.state}` : undefined}
              >
                {status.text}
              </Text>
            ) : null}
            {action ? (
              <PressableScale
                onPress={action.onPress}
                feedback="opacity"
                accessibilityRole="button"
                accessibilityLabel={action.label}
                testID={testID ? `${testID}-action` : undefined}
                style={styles.action}
              >
                <Text variant="caption" tone="ink2">
                  {action.label}
                </Text>
              </PressableScale>
            ) : null}
          </View>
        ) : null}
        {divider ? (
          <View
            testID={testID ? `${testID}-divider` : undefined}
            pointerEvents="none"
            style={[styles.divider, { backgroundColor: ink.line }]}
          />
        ) : null}
      </View>
    </>
  );
  const style = [styles.row, highlighted && { backgroundColor: ink.surface }];
  if (onPress) {
    return (
      <PressableScale
        onPress={onPress}
        feedback="opacity"
        accessibilityRole="link"
        accessibilityLabel={a11y}
        accessibilityState={{ selected: !!highlighted }}
        testID={testID}
        style={style}
      >
        {body}
      </PressableScale>
    );
  }
  return (
    <View
      accessible
      accessibilityLabel={a11y}
      accessibilityState={{ selected: !!highlighted }}
      testID={testID}
      style={style}
    >
      {body}
    </View>
  );
});

const ROW_PAD_RIGHT = SPACE.md;
const ROW_PAD_V = 12;

const styles = StyleSheet.create({
  lineTitle: { fontSize: 18, lineHeight: 24 },
  lineDate: { fontSize: 15, lineHeight: 20 },
  header: {
    paddingHorizontal: SPACE.md,
    paddingTop: 20,
    paddingBottom: SPACE.xs,
    fontFamily: FONTS.semibold,
    fontSize: 20,
    lineHeight: 25,
    letterSpacing: -0.2,
  },
  // `.nrow`: 12 above and below, on the page's 16 pt edges.
  row: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.md,
    paddingLeft: SPACE.md,
    paddingRight: ROW_PAD_RIGHT,
    paddingVertical: ROW_PAD_V,
  },
  // `.n-app`, `.n-when`: Footnote 13/18.
  foot: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 18 },
  // `.n-t`: Subhead SemiBold 15/20, one line.
  title: { marginTop: 1, fontFamily: FONTS.semibold, fontSize: 15, lineHeight: 20 },
  // `.n-l`: Subhead 15/20.
  subhead: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20 },
  flex: { flex: 1 },
  // Stretched to the row's height, so the divider at its foot sits on the row's bottom edge whatever the text's height.
  text: { flex: 1, alignSelf: "stretch", justifyContent: "center" },
  // From the text's left edge to the trailing edge of the screen, in the row's bottom padding.
  divider: {
    position: "absolute",
    left: 0,
    right: -ROW_PAD_RIGHT,
    bottom: -ROW_PAD_V,
    height: StyleSheet.hairlineWidth,
  },
  top: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  name: { flex: 1 },
  status: { flexDirection: "row", alignItems: "center", gap: SPACE.xs + 2 },
  action: { minHeight: 32, justifyContent: "center", paddingHorizontal: SPACE.xs },
  tile: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
});
