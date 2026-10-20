// upcoming (web UpcomingComponent.tsx): what is due next and what is late, soonest first, each with a badge for how far
// away it is (late in red, today in blue, renderer/ListItem.tsx). Each row: the title, then the subtitle (an amount,
// shortened from 1,000 up, or a client or a priority), the status and the date. How far away and the date text come from @storelah/shared/render/upcoming, so they match the web.
import { StyleSheet, View } from "react-native";

import { formatValue, shortValue } from "@storelah/shared/format";
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";
import { upcomingDayText, upcomingRelative } from "@storelah/shared/render/upcoming";

import { Text } from "@/ui/Text";
import { FONTS, SPACE } from "@/ui/tokens";

import { CardTitle } from "../CardParts";
import { ColorCard, fillOf } from "../ColorCard";
import { GLANCE_ROWS, useGlance } from "../glance";
import { Badge, dueTone, ListItem } from "../ListItem";
import { defineView, type ViewProps } from "./view";

function UpcomingView({ data: rows, ctx }: ViewProps<ConfigOf<"upcoming">, ComponentDataByType["upcoming"]>) {
  const { config, today } = ctx;
  // A glance shows the first few, each with one line under its title.
  const glance = useGlance();
  const shown = glance ? rows.slice(0, GLANCE_ROWS) : rows;
  const fill = fillOf(config, ctx.colors);
  const titleField = ctx.field(config.titleField);
  const subtitleField = ctx.field(config.subtitleField);
  const statusField = ctx.field(config.statusField);
  const overdue = rows.filter((r) => upcomingRelative(today, r).tone === "bad").length;
  const hint = overdue ? (
    <Text variant="caption" tone="bad" numberOfLines={1} style={styles.hint}>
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
        <View accessibilityRole="list">
          {shown.map((row, i) => {
            const rel = upcomingRelative(today, row);
            const sub = row.subtitle != null && row.subtitle !== "" ? shortValue(row.subtitle, subtitleField) : null;
            const status = row.status && statusField ? formatValue(row.status, statusField) : null;
            const when = `${upcomingDayText(row.date)}${row.time ? `, ${row.time}` : ""}`;
            const title = formatValue(row.title, titleField) || "Untitled";
            // The second line: who or what it is for (a client, a priority), then its status and day; a glance keeps
            // the first of them only.
            const second = glance
              ? (sub?.short ?? [status, when].filter(Boolean).join(" · "))
              : [sub?.short, status, when].filter(Boolean).join(" · ");
            return (
              <ListItem
                key={row.id}
                title={title}
                secondary={second}
                trailing={<Badge tone={dueTone(rel.tone)}>{rel.label}</Badge>}
                divider={i < shown.length - 1}
                // Read as shown: a glance's one line (the subtitle in full, else its status and day).
                accessibilityLabel={(glance
                  ? [title, sub?.full ?? second, rel.label]
                  : [title, sub?.full, status, when, rel.label]
                )
                  .filter(Boolean)
                  .join(", ")}
                rowTestID={`upcoming-${row.id}`}
              />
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
  hint: { flexShrink: 0, maxWidth: "50%", fontFamily: FONTS.medium },
  empty: { textAlign: "center", paddingVertical: SPACE.lg },
});
