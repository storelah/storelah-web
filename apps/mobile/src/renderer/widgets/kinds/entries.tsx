// entries: the newest entries as rows: the title, a grey detail line ("Food · Cash", "Chest · 6 exercises") and the
// value at the end. On the page with `groupByDay` they sit under day headings (Today, Yesterday, 19 Oct) and the
// headings stand in for the title; `bare` draws them straight on the page, else in the grey card.
import { StyleSheet, View } from "react-native";

import { entryGroups } from "@storelah/shared/widgets/derive";

import { WIDGET } from "@/ui/tokens";

import { EmptyLine, EntryRow, SectionHeader, StatCard } from "../../blocks";
import { entryLine, type EntryLine } from "../lines";
import type { KindProps } from "./types";

export function EntriesKind({ cfg, data, ctx, look, title, on }: KindProps<"entries">) {
  const lines = data.rows.slice(0, look.rows ?? data.rows.length).map((r) => entryLine(r, cfg, ctx.col, data.related));
  const size = look.bare ? "page" : "card";
  const rows = (list: EntryLine[]) =>
    list.map((l, i) => (
      <EntryRow
        key={l.id}
        title={l.title}
        meta={l.meta || undefined}
        trailing={l.trailing || undefined}
        divider={i < list.length - 1}
        size={size}
        testID={`entry-${l.id}`}
      />
    ));
  const grouped = on === "page" && !!cfg.groupByDay;
  const body =
    lines.length === 0 ? (
      <EmptyLine />
    ) : grouped ? (
      entryGroups(lines, (l) => l.day ?? "", ctx.today).map((g, i) => (
        <View key={g.key} style={i > 0 ? styles.group : undefined}>
          <SectionHeader label={g.label} />
          <View>{rows(g.rows)}</View>
        </View>
      ))
    ) : (
      rows(lines)
    );
  if (look.bare) {
    return (
      <View testID={`widget-${ctx.componentId}`} accessibilityRole="list" accessibilityLabel={title}>
        {grouped && lines.length > 0 ? null : <SectionHeader label={title} />}
        {body}
      </View>
    );
  }
  return (
    <StatCard title={title} testID={`widget-${ctx.componentId}`}>
      <View accessibilityRole="list">{body}</View>
    </StatCard>
  );
}

// The page's gap between one day's rows and the next day's head (the head adds its own step above it).
const styles = StyleSheet.create({ group: { marginTop: WIDGET.section.groupGap } });
