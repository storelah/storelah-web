// upcoming (web UpcomingComponent.tsx): what is due next and what is late, soonest first, overdue entries on a red
// tint with how late they are. Each row: the title, then the subtitle (an amount, shortened from 1,000 up), the status
// and the date. How far away and the date text come from @storelah/shared/render/upcoming, so they match the web.
import { StyleSheet, View } from "react-native";

import { formatValue, shortValue } from "@storelah/shared/format";
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";
import { upcomingDayText, upcomingRelative } from "@storelah/shared/render/upcoming";

import { Chip } from "@/ui/Chip";
import { Text } from "@/ui/Text";
import { FONTS, RADII, SPACE, useInk } from "@/ui/tokens";

import { CardTitle } from "../CardParts";
import { ColorCard, fillOf } from "../ColorCard";
import { defineView, type ViewProps } from "./view";

function UpcomingView({ data: rows, ctx }: ViewProps<ConfigOf<"upcoming">, ComponentDataByType["upcoming"]>) {
  const { config, today } = ctx;
  const ink = useInk();
  const fill = fillOf(config, ctx.colors);
  const titleField = ctx.field(config.titleField);
  const subtitleField = ctx.field(config.subtitleField);
  const statusField = ctx.field(config.statusField);
  const overdue = rows.filter((r) => upcomingRelative(today, r).tone === "bad").length;
  const hint = overdue ? (
    <Text variant="caption" tone="bad" style={styles.medium}>
      {`${overdue} overdue`}
    </Text>
  ) : rows.length ? (
    `Next ${rows.length}`
  ) : undefined;

  return (
    <ColorCard fill={fill} testID={`card-${ctx.componentId}`}>
      <CardTitle title={ctx.title} hint={hint} />
      {rows.length === 0 ? (
        <Text variant="label" tone="ink3" style={styles.empty}>
          {config.doneValue != null ? "All caught up. Nothing due." : "Nothing coming up."}
        </Text>
      ) : (
        <View style={[styles.list, fill ? styles.listOnColor : null]} accessibilityRole="list">
          {rows.map((row) => {
            const rel = upcomingRelative(today, row);
            const late = rel.tone === "bad";
            const sub = row.subtitle != null && row.subtitle !== "" ? shortValue(row.subtitle, subtitleField) : null;
            const status = row.status && statusField ? formatValue(row.status, statusField) : null;
            const when = `${upcomingDayText(row.date)}${row.time ? `, ${row.time}` : ""}`;
            const title = formatValue(row.title, titleField) || "Untitled";
            const meta = [status, when].filter(Boolean).join(" · ");
            return (
              <View
                key={row.id}
                style={styles.row}
                accessible
                accessibilityLabel={[title, sub?.full, meta, rel.label].filter(Boolean).join(", ")}
                testID={`upcoming-${row.id}`}
              >
                {/* On colour every row is a translucent surface; overdue ones are tinted red. */}
                {fill || late ? (
                  <View
                    style={[
                      StyleSheet.absoluteFill,
                      styles.tint,
                      late
                        ? { backgroundColor: ink.bad, opacity: fill ? 0.2 : 0.05 }
                        : { backgroundColor: ink.surface },
                    ]}
                  />
                ) : null}
                <View style={styles.grow}>
                  <Text variant="label" style={styles.title} numberOfLines={1}>
                    {title}
                  </Text>
                  <Text variant="caption" tone="ink3" numberOfLines={1}>
                    {sub ? (
                      <Text variant="caption" tone="ink2" tabular>
                        {`${sub.short} · `}
                      </Text>
                    ) : null}
                    {meta}
                  </Text>
                </View>
                <Chip tone={rel.tone}>{rel.label}</Chip>
              </View>
            );
          })}
        </View>
      )}
    </ColorCard>
  );
}

export const upcomingView = defineView("upcoming", {
  skeleton: () => ({ lines: 5 }),
  Render: UpcomingView,
});

const styles = StyleSheet.create({
  medium: { fontFamily: FONTS.medium },
  empty: { textAlign: "center", paddingVertical: SPACE.lg },
  list: { marginHorizontal: -SPACE.sm, gap: 2 },
  listOnColor: { gap: 6 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.md - 4,
    paddingHorizontal: SPACE.sm,
    paddingVertical: 10,
    borderRadius: RADII.sm,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  tint: { borderRadius: RADII.sm },
  grow: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontFamily: FONTS.regular },
});
