// upcoming (web UpcomingComponent.tsx): what is due next and what is late, soonest first, each with a badge for how long
// is left or how long ago it was due (late in red, within the day amber, later grey: dueBadge in
// @storelah/shared/render/due, drawn by renderer/ListItem.tsx). Each row: the title, then the subtitle (an amount,
// shortened from 1,000 up, or a client or a priority), the status and the date. The date text comes from
// @storelah/shared/render/upcoming, so it matches the web. On Home's glance (the shared card, GlanceCard: StatCard)
// the overdue count is the badge in the title's corner ("1 overdue", nothing there when none is late) and the first few rows are plain words: the title, and
// one grey line of its subtitle (else its status) and how long is left or ago ("Jiba Technologies · 1d ago"), parted
// by hairlines, with no coloured badges.
import { StyleSheet, View } from "react-native";

import { formatValue, shortValue } from "@storelah/shared/format";
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";
import { dueBadge } from "@storelah/shared/render/due";
import { upcomingDayText } from "@storelah/shared/render/upcoming";

import { useNow } from "@/lib/now";
import { Text } from "@/ui/Text";
import { GLANCE, SPACE, useInk, WIDGET } from "@/ui/tokens";

import { CardTitle } from "../CardParts";
import { ColorCard, fillOf } from "../ColorCard";
import { GLANCE_ROWS, useGlance } from "../glance";
import { StatusBadge } from "../blocks/StatusBadge";
import { GlanceCard } from "../widgets/GlanceCard";
import { Badge, dueTone, ListItem } from "../ListItem";
import { defineView, type ViewProps } from "./view";

function UpcomingView({ data: rows, ctx }: ViewProps<ConfigOf<"upcoming">, ComponentDataByType["upcoming"]>) {
  const { config } = ctx;
  // Pinned by ctx.now (tests); else the clock, ticking with the minute so the badges turn late on time.
  const clock = useNow();
  const now = ctx.now ?? clock;
  const badgeOf = (row: (typeof rows)[number]) =>
    dueBadge(now, row, { done: config.doneValue != null && row.status === String(config.doneValue) });
  // A glance shows the first few, each with one line under its title.
  const glance = useGlance();
  const shown = glance ? rows.slice(0, GLANCE_ROWS) : rows;
  const fill = fillOf(config, ctx.colors);
  const titleField = ctx.field(config.titleField);
  const subtitleField = ctx.field(config.subtitleField);
  const statusField = ctx.field(config.statusField);
  const overdue = rows.filter((r) => badgeOf(r)?.tone === "late").length;
  const hint = overdue ? (
    <Text variant="eyebrow" tone="bad" numberOfLines={1} style={styles.hint}>
      {`${overdue} overdue`}
    </Text>
  ) : rows.length ? (
    `Next ${rows.length}`
  ) : undefined;

  if (glance) {
    return (
      <GlanceCard
        fill={fill}
        testID={`card-${ctx.componentId}`}
        title={ctx.title}
        status={overdue ? <StatusBadge label={`${overdue} overdue`} tone="bad" /> : null}
      >
        {rows.length === 0 ? (
          <Text variant="label" tone="ink3" style={styles.glanceEmpty}>
            {config.doneValue != null ? "All caught up. Nothing due." : "Nothing coming up."}
          </Text>
        ) : (
          <View accessibilityRole="list" style={styles.glanceList}>
            {shown.map((row, i) => {
              const badge = badgeOf(row);
              const sub = row.subtitle != null && row.subtitle !== "" ? shortValue(row.subtitle, subtitleField) : null;
              const status = row.status && statusField ? formatValue(row.status, statusField) : null;
              const when = badge?.label ?? `${upcomingDayText(row.date)}${row.time ? `, ${row.time}` : ""}`;
              const title = formatValue(row.title, titleField) || "Untitled";
              const second = [sub?.short ?? status, when].filter(Boolean).join(" · ");
              return (
                <GlanceRow
                  key={row.id}
                  title={title}
                  second={second}
                  first={i === 0}
                  label={[title, sub?.full ?? status, badge?.a11y ?? when].filter(Boolean).join(", ")}
                  testID={`upcoming-${row.id}`}
                />
              );
            })}
          </View>
        )}
      </GlanceCard>
    );
  }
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
            const badge = badgeOf(row);
            const sub = row.subtitle != null && row.subtitle !== "" ? shortValue(row.subtitle, subtitleField) : null;
            const status = row.status && statusField ? formatValue(row.status, statusField) : null;
            const when = `${upcomingDayText(row.date)}${row.time ? `, ${row.time}` : ""}`;
            const title = formatValue(row.title, titleField) || "Untitled";
            // The second line: who or what it is for (a client, a priority), then its status and day.
            const second = [sub?.short, status, when].filter(Boolean).join(" · ");
            return (
              <ListItem
                key={row.id}
                title={title}
                secondary={second}
                trailing={badge ? <Badge tone={dueTone(badge.tone)}>{badge.label}</Badge> : undefined}
                divider={i < shown.length - 1}
                accessibilityLabel={[title, sub?.full, status, when, badge?.a11y].filter(Boolean).join(", ")}
                rowTestID={`upcoming-${row.id}`}
              />
            );
          })}
        </View>
      )}
    </ColorCard>
  );
}

/** One glance row: its title over one grey line, a hairline above every row but the first. */
function GlanceRow({
  title,
  second,
  first,
  label,
  testID,
}: {
  title: string;
  second: string;
  first: boolean;
  label: string;
  testID: string;
}) {
  const ink = useInk();
  return (
    <View
      style={[styles.glanceRow, !first && { borderTopWidth: 1, borderTopColor: ink.line }]}
      accessible
      accessibilityLabel={label}
      testID={testID}
    >
      <Text numberOfLines={1} accessible={false}>
        {title}
      </Text>
      {second ? (
        <Text variant="caption" tone="ink3" numberOfLines={1} accessible={false}>
          {second}
        </Text>
      ) : null}
    </View>
  );
}

export const upcomingView = defineView("upcoming", {
  skeleton: () => ({ lines: 5 }),
  Render: UpcomingView,
});

const styles = StyleSheet.create({
  hint: { flexShrink: 0, maxWidth: "50%" },
  empty: { textAlign: "center", paddingVertical: SPACE.lg },
  // The rows start a little under the head (GLANCE.belowHead, not the card's body gap); each is its two lines with 4 pt
  // over and under them.
  glanceList: { marginTop: GLANCE.belowHead - WIDGET.card.bodyGap },
  glanceRow: { justifyContent: "center", paddingVertical: SPACE.xs },
  glanceEmpty: { marginTop: GLANCE.belowHead - WIDGET.card.bodyGap },
});
