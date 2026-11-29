// Home's Recently added (the Templates board's round 46: recentHome, recentRow, SHEETS["recent-all"]): one list across
// every app, newest added first, six rows on Home. Its header is one button, "Recently added · 72 ›", which opens the
// full list (60 rows at most) in a white sheet.
//
// A row is two lines. Line 1: the app's badge in its poster's colours (ui/AppBadge), the title, and the value at the right
// ("RM 9.50", "Due today, 8 pm"; a to-do with no day shows none, a done one "Done"). Line 2, from the row's left edge
// under the badge, in grey: when it was added ("Added today, 12:40 pm", "Added yesterday, 9:15 pm"). A tap opens the entry's preview: a
// template's table opens its row in its drawer over Home, in the app's own look, as the app's own Home page does; any
// other opens the entry's sheet.
//
// What an app lists comes from its own `layout.home` (./recent.ts recentSources), so a new template is listed with no
// change here. With no app that lists anything, the section draws nothing.
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { memo, useCallback, useMemo, useRef, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";

import type { ResponseOf } from "@storelah/shared/api/contracts";
import { APP_TZ, zonedInstant } from "@storelah/shared/clock";
import { tableDataOf } from "@storelah/shared/templates/data-view";

import { EntryDrawer } from "@/features/record/RowDrawer";
import { DrawerShell } from "@/features/setup/Drawer";
import { appBundleQuery, useAppBundle, useApps } from "@/lib/api/queries/apps";
import { useHomeNow } from "@/lib/api/queries/home";
import { flattenRows, useCollectionRows } from "@/lib/api/queries/rows";
import { useCollectionTotals } from "@/lib/api/queries/summary";
import { LINKS } from "@/lib/links";
import { useNow } from "@/lib/now";
import { APP_BADGE, AppBadge } from "@/ui/AppBadge";
import { Banner } from "@/ui/Banner";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { FONTS, LookProvider, lookOf, useShelfInk, type ShelfInk } from "@/ui/tokens";

import {
  NOTHING_YET,
  RECENT_IN_SHEET,
  RECENT_ON_HOME,
  RECENTLY_ADDED,
  recentLabel,
  recentRows,
  recentSources,
  type RecentRow,
} from "./recent";

type App = ResponseOf<"apps">["apps"][number];
const NO_APPS: App[] = [];

/** The most tables Recently added reads: one read each, a fixed number so the hooks keep their order. */
export const RECENT_TABLES = 8;
/** A row (`.rr`): 12 above and below; the badge 24 high; the added time 4 under line 1. */
export const RECENT_ROW = { pad: 12, badge: APP_BADGE.height, gap: 10, under: 4 };

/**
 * Every app's newest rows in one list, newest added first: each table's newest added (one page from the server,
 * `order: "added"`, under the table's own key so a save, a tick or an edit shows here at once), and how many entries
 * the tables hold in all. `rows` is null until every table is read; `listed` is whether any app lists anything.
 */
export function useRecentlyAdded() {
  const apps = useApps().data?.apps ?? NO_APPS;
  const sources = useMemo(() => apps.flatMap(recentSources).slice(0, RECENT_TABLES), [apps]);
  const newest = (i: number) => ({ enabled: !!sources[i], order: "added" as const });
  const queries = [
    useCollectionRows(sources[0]?.table.id ?? "", newest(0)),
    useCollectionRows(sources[1]?.table.id ?? "", newest(1)),
    useCollectionRows(sources[2]?.table.id ?? "", newest(2)),
    useCollectionRows(sources[3]?.table.id ?? "", newest(3)),
    useCollectionRows(sources[4]?.table.id ?? "", newest(4)),
    useCollectionRows(sources[5]?.table.id ?? "", newest(5)),
    useCollectionRows(sources[6]?.table.id ?? "", newest(6)),
    useCollectionRows(sources[7]?.table.id ?? "", newest(7)),
  ];
  const reads = queries.slice(0, sources.length);
  const ids = useMemo(() => sources.map((s) => s.table.id), [sources]);
  const total = useCollectionTotals(ids);
  // The server's day, at the clock's time: what "today" and "yesterday" are read against.
  const clock = useNow();
  const today = useHomeNow({ enabled: apps.length > 0 }).data?.day ?? clock.slice(0, 10);
  const read = reads.every((r) => !!r.data);
  // Only a first read that failed has nothing to show: a refresh that fails keeps the list it had.
  const failed = reads.some((r) => r.isError && !r.data);
  const [d0, d1, d2, d3, d4, d5, d6, d7] = queries.map((q) => q.data);
  const [r0, r1, r2, r3, r4, r5, r6, r7] = queries.map((q) => q.refetch);
  const listed = sources.length;
  const retry = useCallback(
    () => [r0, r1, r2, r3, r4, r5, r6, r7].slice(0, listed).forEach((refetch) => void refetch()),
    [r0, r1, r2, r3, r4, r5, r6, r7, listed],
  );
  const minute = clock.slice(11, 16);
  // Made again only when a table's rows, the day or the minute change.
  const rows = useMemo(() => {
    if (!read) return null;
    const now = Date.parse(zonedInstant(APP_TZ, `${today}T${minute}`) ?? "");
    const pages = [d0, d1, d2, d3, d4, d5, d6, d7];
    return recentRows(
      sources.map((source, i) => ({ source, rows: flattenRows(pages[i]) })),
      today,
      now,
    );
  }, [read, sources, today, minute, d0, d1, d2, d3, d4, d5, d6, d7]);
  return { rows, total, listed: listed > 0, failed, retry };
}

/** One row. `line`: the hairline over it (every row on Home; all but the first in the sheet). */
export const RecentLine = memo(function RecentLine({
  row,
  line,
  ink,
  onOpen,
  testID,
}: {
  row: RecentRow;
  line: boolean;
  ink: ShelfInk;
  onOpen: (row: RecentRow) => void;
  testID: string;
}) {
  return (
    <PressableScale
      onPress={() => onOpen(row)}
      feedback="opacity"
      accessibilityRole="button"
      accessibilityLabel={recentLabel(row)}
      accessibilityHint="Opens it"
      style={[styles.row, line ? { borderTopWidth: 1, borderTopColor: ink.line } : null]}
      testID={testID}
    >
      <View style={styles.first}>
        <AppBadge name={row.appName} templateSlug={row.templateSlug} testID={`${testID}-badge`} />
        <Text style={[styles.title, { color: ink.ink }]} numberOfLines={1}>
          {row.title}
        </Text>
        {row.right ? (
          <Text style={[styles.right, { color: ink.ink }]} numberOfLines={1} tabular testID={`${testID}-value`}>
            {row.right}
          </Text>
        ) : null}
      </View>
      {row.added ? (
        <Text style={[styles.added, { color: ink.ink3 }]} numberOfLines={1} testID={`${testID}-added`}>
          {row.added}
        </Text>
      ) : null}
    </PressableScale>
  );
});

/** The section on Home, under the shelf's dots. */
export function RecentlyAdded() {
  const router = useRouter();
  const ink = useShelfInk();
  const { rows, total, listed, failed, retry } = useRecentlyAdded();
  const [all, setAll] = useState(false);
  const apps = useApps().data?.apps ?? NO_APPS;
  // The row whose preview is open in its table's drawer, which draws from its app's bundle.
  const [preview, setPreview] = useState<RecentRow | null>(null);
  const bundle = useAppBundle(preview?.appSlug ?? "");
  const client = useQueryClient();
  // The row last tapped, while its app's bundle is read: a later tap takes over from it.
  const asked = useRef<RecentRow | null>(null);
  const openSheet = useCallback(
    (row: RecentRow) => router.push(LINKS.record(row.appSlug, row.table, row.id)),
    [router],
  );
  const open = useCallback(
    (row: RecentRow) => {
      setAll(false);
      const app = apps.find((a) => a.slug === row.appSlug);
      asked.current = app && tableDataOf(app.config)[row.table] ? row : null;
      if (!asked.current) return openSheet(row);
      // The preview opens once the app's bundle is here (the phone's own, else read now). The app not loading opens the
      // entry's own sheet instead, which reads the entry alone, and no preview is left to come up when the app does.
      void client.ensureQueryData(appBundleQuery(row.appSlug)).then(
        () => {
          if (asked.current === row) setPreview(row);
        },
        () => {
          if (asked.current !== row) return;
          asked.current = null;
          openSheet(row);
        },
      );
    },
    [apps, client, openSheet],
  );
  // No app lists anything (none yet, or none that names what it lists): the section draws nothing.
  if (!listed) return <View style={styles.section} testID="home-recent" />;
  // How many there are in all; the rows read stand in until the tables' totals are.
  const count = rows ? Math.max(total ?? 0, rows.length) : total;
  return (
    <View style={styles.section} testID="home-recent">
      <PressableScale
        onPress={() => setAll(true)}
        disabled={!rows?.length}
        feedback="opacity"
        accessibilityRole="button"
        accessibilityLabel={count == null ? RECENTLY_ADDED : `${RECENTLY_ADDED}, all ${count}`}
        style={styles.head}
        testID="home-recent-all"
      >
        <Text style={[styles.headWords, { color: ink.ink }]} accessibilityRole="header" numberOfLines={1} tabular>
          {count == null ? RECENTLY_ADDED : `${RECENTLY_ADDED} · ${count}`}
        </Text>
        <Icon name="chevronRight" size={18} tone="ink" />
      </PressableScale>
      {failed ? (
        <Banner
          tone="bad"
          title="These did not load"
          message="Check your connection, then try again."
          action={{ label: "Try Again", onPress: retry }}
          testID="home-recent-error"
        />
      ) : !rows ? (
        <View testID="home-recent-loading">
          {[0, 1, 2].map((i) => (
            <View key={i} style={[styles.row, styles.waiting, { borderTopWidth: 1, borderTopColor: ink.line }]}>
              <View style={styles.first}>
                <Skeleton width={76} height={RECENT_ROW.badge} radius={RECENT_ROW.badge / 2} />
                <Skeleton width="48%" height={16} />
              </View>
              <Skeleton width={64} height={12} />
            </View>
          ))}
        </View>
      ) : rows.length ? (
        rows
          .slice(0, RECENT_ON_HOME)
          .map((row) => (
            <RecentLine key={row.id} row={row} line ink={ink} onOpen={open} testID={`home-recent-${row.id}`} />
          ))
      ) : (
        <Text style={[styles.none, { color: ink.ink3, borderTopColor: ink.line }]} testID="home-recent-none">
          {NOTHING_YET}
        </Text>
      )}
      {all && rows ? <RecentSheet rows={rows} ink={ink} onOpen={open} onClose={() => setAll(false)} /> : null}
      {preview && bundle.data ? (
        <LookProvider look={lookOf(bundle.data.app.templateSlug)}>
          <EntryDrawer
            bundle={bundle.data}
            table={preview.table}
            target={{ kind: "row", id: preview.id }}
            onClose={() => setPreview(null)}
          />
        </LookProvider>
      ) : null}
    </View>
  );
}

/** Recently added, all of it: Home's rows in a sheet, 60 at most. */
function RecentSheet({
  rows,
  ink,
  onOpen,
  onClose,
}: {
  rows: readonly RecentRow[];
  ink: ShelfInk;
  onOpen: (row: RecentRow) => void;
  onClose: () => void;
}) {
  return (
    <DrawerShell onClose={onClose} testID="home-recent-sheet">
      <View style={styles.sheet}>
        <View style={[styles.grab, { backgroundColor: ink.addLine }]} />
        <View style={styles.sheetHead}>
          <Text style={[styles.sheetTitle, { color: ink.ink }]} accessibilityRole="header" numberOfLines={1}>
            {RECENTLY_ADDED}
          </Text>
          <PressableScale
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
            style={[styles.close, { backgroundColor: ink.surface2 }]}
            testID="home-recent-close"
          >
            <Icon name="close" size={16} tone="ink2" />
          </PressableScale>
        </View>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.body}>
          {rows.slice(0, RECENT_IN_SHEET).map((row, i) => (
            <RecentLine
              key={row.id}
              row={row}
              line={i > 0}
              ink={ink}
              onOpen={onOpen}
              testID={`home-recent-sheet-${row.id}`}
            />
          ))}
        </ScrollView>
      </View>
    </DrawerShell>
  );
}

const styles = StyleSheet.create({
  // `.shf-rc`: 6 under the dots, the page's 20 gutter (the page's own foot clears the dock).
  section: { paddingTop: 6, paddingHorizontal: 20 },
  // `.shf-rh`: one button, 44 high, its chevron 2 after the words.
  head: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 2, minHeight: 44 },
  headWords: { fontFamily: FONTS.semibold, fontSize: 15, lineHeight: 20 },
  // `.rr`: 12 above and below, a hairline over it.
  row: { paddingVertical: RECENT_ROW.pad },
  waiting: { gap: 8 },
  // `.rr-1`: the badge, the title, the value, 10 apart.
  first: { flexDirection: "row", alignItems: "center", gap: RECENT_ROW.gap, minWidth: 0 },

  title: { flex: 1, minWidth: 0, fontFamily: FONTS.semibold, fontSize: 16, lineHeight: 22 },
  right: { flexShrink: 0, fontFamily: FONTS.semibold, fontSize: 15, lineHeight: 22 },
  // `.rr-2`: 4 under line 1, from the row's left edge.
  added: { marginTop: RECENT_ROW.under, fontFamily: FONTS.regular, fontSize: 13, lineHeight: 18 },
  // `.rr-none`.
  none: { paddingVertical: 14, borderTopWidth: 1, fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20 },
  // `.sheet-up.wlist.rall`: the Messages sheet's frame, on the page's white (DrawerShell's own ground).
  sheet: { flexShrink: 1, minHeight: 0, paddingTop: 8, paddingHorizontal: 16, gap: 14 },
  grab: { alignSelf: "center", width: 36, height: 5, borderRadius: 3 },
  sheetHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  sheetTitle: { flex: 1, fontFamily: FONTS.semibold, fontSize: 26, lineHeight: 32, letterSpacing: -0.48 },
  close: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { paddingHorizontal: 4, paddingBottom: 24 },
});
