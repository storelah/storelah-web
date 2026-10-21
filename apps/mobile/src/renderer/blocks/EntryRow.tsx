// One entry in a list: its title, a grey meta line ("Food · Cash"), and what trails it (an amount, a badge, a green ↗
// for a recent best), parted from the next by a hairline. Sized for where it is drawn: Home's dark band, an app page,
// or inside a grey card. Every colour comes from the ink in place, so it reads on the band as on the page.
import { StyleSheet, View } from "react-native";

import { TrendArrow } from "@/renderer/GlanceParts";
import { Badge } from "@/renderer/ListItem";
import { Text } from "@/ui/Text";
import { GLANCE_TEXT, SPACE, TEXT, useInk, WIDGET, type BadgeTone } from "@/ui/tokens";

export type RowSize = "band" | "page" | "card";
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
  size: RowSize;
  testID?: string;
};

/** TrendArrow is drawn at 18 pt; the ↗ beside a value is 16. */
const ICON_SCALE = WIDGET.trendIcon / 18;

export function EntryRow({ title, meta, trailing, trailingIcon, badge, divider = false, size, testID }: EntryRowProps) {
  const ink = useInk();
  const spoken = [title, meta, trailing, trailingIcon ? "recent" : undefined, badge?.label].filter(Boolean).join(", ");
  return (
    <View
      style={[styles.row, { minHeight: WIDGET.row[size], gap: size === "band" ? SPACE.sm : SPACE.md - SPACE.xs }]}
      accessible
      accessibilityLabel={spoken}
      testID={testID ?? "entry-row"}
    >
      <View style={styles.text}>
        <Text numberOfLines={1}>{title}</Text>
        {meta ? (
          <Text variant="caption" tone="ink3" numberOfLines={1}>
            {meta}
          </Text>
        ) : null}
      </View>
      {trailing ? (
        <View style={styles.trailing}>
          <Text tabular style={size === "card" ? TEXT.heading : GLANCE_TEXT.unit} numberOfLines={1}>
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
      {divider ? <View pointerEvents="none" testID="row-divider" style={[styles.divider, { backgroundColor: ink.line }]} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  text: { flex: 1, minWidth: 0 },
  trailing: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 },
  icon: { width: WIDGET.trendIcon, height: WIDGET.trendIcon, alignItems: "center", justifyContent: "center", transform: [{ scale: ICON_SCALE }] },
  divider: { position: "absolute", left: 0, right: 0, bottom: 0, height: 1 },
});
