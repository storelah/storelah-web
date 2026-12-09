import { StyleSheet, View } from "react-native";

import { formatDateTime } from "@storelah/shared/format";

import { countWords as count, usedNow, type Usage } from "@/features/capture/quota";
import { Card } from "@/ui/Card";
import { label } from "@/ui/copy";
import { GROUPED_TYPE } from "@/ui/ListRow";
import { Text } from "@/ui/Text";
import { RADII, SPACE, accentShows, useAppTheme, useInk } from "@/ui/tokens";

/**
 * What counts against each quota shown, in the person's words (web src/components/UsageQuotas.tsx). Build has ended, so
 * its quota, which the server still sends for older builds, gets no bar.
 */
const COUNTS: Partial<Record<Usage["quota"], string>> = {
  ingest: "Entries, recorded or typed, and voice sessions",
};

/** "Monday 19 Oct, 12:00 am", Kuala Lumpur time: the week resets at midnight going into a Monday. */
const resetsOn = (iso: string) => `Monday ${formatDateTime(iso, false)}`;

/**
 * This week's Ingest quota from /api/me, as the phone counts it (features/capture/quota.ts: one more for each entry
 * sent, none once the week has reset). A limit of 0 means no quota, so it gets no bar.
 */
export function UsageQuotas({ usage }: { usage: Usage[] }) {
  const theme = useAppTheme();
  const ink = useInk();
  // The bar is the accent where it shows on the grey card, else the ink; used up, it is the ink's red.
  const fillColor = accentShows(theme, ink.surface) ? theme.accent : ink.ink;
  const quotas = usage.filter((u) => u.limit > 0 && COUNTS[u.quota]);
  if (quotas.length === 0) return null;
  return (
    <View style={styles.section}>
      <Text variant="heading" style={GROUPED_TYPE.head}>
        {label("This Week")}
      </Text>
      <Card grouped style={styles.card}>
        {quotas.map((u) => {
          const used = usedNow(u);
          const full = used >= u.limit;
          const pct = Math.min(100, (used / u.limit) * 100);
          return (
            <View key={u.quota} style={styles.quota} testID={`quota-${u.quota}`}>
              <View style={styles.head}>
                <Text variant="body">{u.label}</Text>
                <Text variant="label" tone={full ? "bad" : "ink2"} tabular>
                  {`${count(used)} of ${count(u.limit)}`}
                </Text>
              </View>
              <View
                style={[styles.track, { backgroundColor: ink.lineStrong }]}
                accessible
                accessibilityRole="progressbar"
                accessibilityLabel={`${u.label} used this week`}
                accessibilityValue={{ min: 0, max: u.limit, now: Math.min(used, u.limit) }}
              >
                <View
                  testID={`quota-${u.quota}-fill`}
                  style={[styles.fill, { width: `${pct}%`, backgroundColor: full ? ink.bad : fillColor }]}
                />
              </View>
              <Text variant="caption" style={GROUPED_TYPE.small}>
                {full ? `Used up. It resets ${resetsOn(u.resetsAt)}.` : COUNTS[u.quota]}
              </Text>
            </View>
          );
        })}
        <Text variant="caption" style={GROUPED_TYPE.small}>{`Resets ${resetsOn(quotas[0].resetsAt)}.`}</Text>
      </Card>
    </View>
  );
}

// Board v127 `.ac-wk` and `.ac-q`: the title 8 over its grey card; in the card, the count's line, the bar and the two
// grey lines all 8 apart.
const styles = StyleSheet.create({
  section: { gap: SPACE.sm },
  card: { gap: SPACE.sm },
  quota: { gap: SPACE.sm },
  head: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: SPACE.sm },
  track: { height: 8, borderRadius: RADII.pill, overflow: "hidden" },
  fill: { height: "100%", borderRadius: RADII.pill },
});
