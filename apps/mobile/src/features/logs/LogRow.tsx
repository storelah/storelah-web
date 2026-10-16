// The notification-style pieces shared by Logs and Chats (web logs/rows.tsx): a day header, the icon tile and a row
// (tile, title, muted meta, unread dot). Rows are recycled by FlashList, so nothing here animates on mount.
import { memo, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { dayLabel, groupByDay } from "@storelah/shared/logs/days";

import { Icon, type IconName } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, SPACE, type Tone } from "@/ui/tokens";

export type DayItem<T> = { type: "header"; key: string; label: string } | { type: "row"; key: string; row: T };

/** Rows flattened under their day headers, for one FlashList. `now` is the server's clock, never the phone's. */
export function dayItems<T extends { id: string }>(rows: T[], at: (r: T) => string, now: Date): DayItem<T>[] {
  return groupByDay(rows, at).flatMap((g) => [
    { type: "header" as const, key: `day-${g.key}`, label: dayLabel(g.key, now) },
    ...g.items.map((row) => ({ type: "row" as const, key: row.id, row })),
  ]);
}

export function DayHeader({ label }: { label: string }) {
  return (
    <Text variant="label" tone="ink2" accessibilityRole="header" style={styles.header}>
      {label}
    </Text>
  );
}

/** A rounded square with an icon. The icon's shape carries the meaning; its colour only repeats it. `onSurface` puts
 * it on the canvas colour, for a row whose own background is already the surface (a highlighted row). */
export function Tile({
  icon,
  tone = "ink2",
  onSurface,
  testID,
}: {
  icon: IconName;
  tone?: Tone;
  onSurface?: boolean;
  testID?: string;
}) {
  return (
    <View testID={testID} style={[styles.tile, onSurface && styles.tileOnSurface]}>
      <Icon name={icon} size={20} tone={tone} strokeWidth={1.9} />
    </View>
  );
}

type LogRowProps = {
  lead: ReactNode;
  title: string;
  /** Read out before the title: what the lead shows ("Saved to Gym"). */
  leadLabel?: string;
  meta: string;
  unread?: boolean;
  /** The entry a link asked for. */
  highlighted?: boolean;
  onPress?: () => void;
  testID?: string;
};

export const LogRow = memo(function LogRow({
  lead,
  title,
  leadLabel,
  meta,
  unread,
  highlighted,
  onPress,
  testID,
}: LogRowProps) {
  const label = [unread ? "Unread" : null, leadLabel, title, meta].filter(Boolean).join(", ");
  const body = (
    <>
      {lead}
      <View style={styles.text}>
        <Text variant={unread ? "label" : "body"} numberOfLines={2}>
          {title}
        </Text>
        <Text variant="caption" numberOfLines={1}>
          {meta}
        </Text>
      </View>
      {unread ? <View testID={testID ? `${testID}-unread` : undefined} style={styles.dot} /> : null}
    </>
  );
  const style = [styles.row, highlighted && styles.highlighted];
  if (onPress) {
    return (
      <PressableScale
        onPress={onPress}
        feedback="opacity"
        accessibilityRole="link"
        accessibilityLabel={label}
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
      accessibilityLabel={label}
      accessibilityState={{ selected: !!highlighted }}
      testID={testID}
      style={style}
    >
      {body}
    </View>
  );
});

const styles = StyleSheet.create({
  header: { paddingHorizontal: SPACE.md, paddingTop: SPACE.lg, paddingBottom: SPACE.xs },
  row: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.md,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm,
  },
  highlighted: { backgroundColor: COLORS.surface },
  text: { flex: 1, gap: 2 },
  tile: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderCurve: "continuous",
    backgroundColor: COLORS.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  tileOnSurface: { backgroundColor: COLORS.bg },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: COLORS.data },
});
