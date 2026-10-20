// The "My data" view (web DataTables.tsx): one plain table per collection with every field, newest first, read
// straight from the collection (GET /api/collections/[id]/rows), so what is stored is exactly what is seen. The
// collection's summary (GET /api/collections/[id]/summary) gives the total and the entries still being filled in,
// drawn as "Saving…" rows above the rest together with the captures this phone has just routed here. "Add Entry"
// opens the app's own form for the collection (its field order and submit label) or a plain one. Rows are selected by
// tapping; Delete removes them on the server at once (POST .../records/delete) and Undo, offered until dismissed,
// brings the batch back (POST /api/records/restore).
// An app with two or three tables shows one at a time: a row of small glass pills with the tables' names picks which
// (the first table at first; the last one picked is kept per app until the app is closed), and "Add Entry" adds to the
// table shown. A table once shown stays mounted, hidden, while another is picked, so its "N deleted · Undo" offer is
// still there on the way back (the delete has run on the server; only that offer can bring the batch back).
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, ScrollView, StyleSheet, View } from "react-native";

import { fullTableConfig } from "@storelah/shared/render/table";
import type { FormConfig } from "@storelah/shared/registry/components";

import { ApiFailure } from "@/lib/api/client";
import type { AppBundle } from "@/lib/api/queries/apps";
import { qk } from "@/lib/api/queries/keys";
import { useDeleteRecords, useRestoreRecords } from "@/lib/api/queries/records";
import { flattenRows, useCollectionRows } from "@/lib/api/queries/rows";
import { useCollectionSummary, type CollectionSummary } from "@/lib/api/queries/summary";
import { optionsOf } from "@/lib/validate";
import { DataTable, type TableUndo } from "@/renderer/DataTable";
import type { Collection, Field } from "@/renderer/views";
import { mergePending, useRoutedEntries } from "@/store/pending";
import { Banner } from "@/ui/Banner";
import { label } from "@/ui/copy";
import { GLASS_BLEED, GlassSurface } from "@/ui/GlassSurface";
import { haptic } from "@/ui/haptics";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { RADII, SPACE } from "@/ui/tokens";

type AddForm = { title: string; config: FormConfig };

/** Each collection's form: the app's own (valid) form for it, else a plain one with every field. */
export function addFormsFor(bundle: Pick<AppBundle, "components" | "collections">): Map<string, AddForm> {
  const own = new Map<string, AddForm>();
  for (const c of bundle.components) {
    if (c.type !== "form" || c.valid === false) continue;
    const config = c.config as FormConfig;
    if (typeof config.collection === "string" && !own.has(config.collection)) {
      own.set(config.collection, { title: c.title, config });
    }
  }
  return new Map(
    bundle.collections.map((col) => [
      col.key,
      own.get(col.key) ?? { title: "Add entry", config: { collection: col.key } },
    ]),
  );
}

/** The capture ids that were pending before and are not now: their entries have landed. */
export function landed(before: readonly string[], now: readonly string[]): string[] {
  return before.filter((id) => !now.includes(id));
}

const entries = (n: number) => (n === 1 ? "1 entry" : `${n} entries`);

type Undoing = { message: string; ids: string[]; done: Promise<string | null> };

function CollectionTable({ col, addForm, today }: { col: Collection; addForm: AddForm; today: string }) {
  const client = useQueryClient();
  const rowsQuery = useCollectionRows(col.id);
  const summary = useCollectionSummary(col.id);
  const remove = useDeleteRecords(col.id);
  const restore = useRestoreRecords(col.id);
  const routed = useRoutedEntries();
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [undoing, setUndoing] = useState<Undoing | null>(null);
  const [error, setError] = useState<string | null>(null);

  const rows = flattenRows(rowsQuery.data);
  const serverPending = summary.data?.pending;
  const pending = useMemo(() => mergePending(col.id, routed, serverPending), [col.id, routed, serverPending]);
  const fields = useMemo(() => {
    const keys = fullTableConfig({
      key: col.key,
      fields: col.fields.map((f) => ({ key: f.key, type: f.type, options: optionsOf(f) })),
    }).columns;
    return keys.map((k) => col.fields.find((f) => f.key === k)).filter((f): f is Field => f !== undefined);
  }, [col.key, col.fields]);

  // A capture the server listed as being filled in that it no longer lists has landed: its row is in the table now.
  const seen = useRef<string[]>([]);
  useEffect(() => {
    const now = (serverPending ?? []).map((p) => p.captureId);
    if (landed(seen.current, now).length > 0) void client.invalidateQueries({ queryKey: qk.collectionRows(col.id) });
    seen.current = now;
  }, [serverPending, client, col.id]);

  const onToggle = useCallback((id: string) => {
    setSelected((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }, []);
  const onClear = useCallback(() => setSelected(new Set()), []);

  const onDelete = () => {
    const ids = [...selected];
    if (ids.length === 0) return;
    setSelected(new Set());
    setError(null);
    // The count drops with the rows; the summary's refetch after the delete settles it either way.
    client.setQueryData<CollectionSummary>(qk.collectionSummary(col.id), (s) =>
      s ? { ...s, total: Math.max(0, s.total - ids.length) } : s,
    );
    const done = remove
      .mutateAsync(ids)
      .then((r) => r.batchId)
      .catch((e: unknown) => {
        // Nothing was deleted: the rows came back (useDeleteRecords) and there is nothing to undo.
        setUndoing((u) => (u?.done === done ? null : u));
        setError(e instanceof Error ? e.message : "The entries were not deleted. Try again.");
        haptic.error();
        return null;
      });
    const message = `${entries(ids.length)} deleted`;
    setUndoing({ message, ids, done });
    AccessibilityInfo.announceForAccessibility(message);
  };

  const onUndo = async () => {
    const u = undoing;
    setUndoing(null);
    if (!u) return;
    // A delete still on its way is waited for: its batch is what comes back.
    const batchId = await u.done;
    if (!batchId) return;
    try {
      await restore.mutateAsync(batchId);
      haptic.success();
      AccessibilityInfo.announceForAccessibility(`${entries(u.ids.length)} restored`);
    } catch (e) {
      setError(
        e instanceof ApiFailure && e.status === 410
          ? "These entries can no longer be restored."
          : e instanceof Error
            ? e.message
            : "The entries were not restored. Try again.",
      );
      haptic.error();
    }
  };

  const undo: TableUndo | null = undoing
    ? { message: undoing.message, onUndo: () => void onUndo(), onDismiss: () => setUndoing(null) }
    : null;

  if (rowsQuery.error && !rowsQuery.data) {
    return (
      <Banner
        tone="bad"
        testID={`table-${col.key}-failed`}
        title={label`${col.label} did not load`}
        verbatim
        message="Check your connection, then try again."
        action={{ label: "Try Again", onPress: () => void rowsQuery.refetch() }}
      />
    );
  }

  return (
    <DataTable
      title={col.label}
      col={col}
      fields={fields}
      rows={rows}
      pending={pending}
      total={summary.data?.total ?? col.recordCount ?? rows.length}
      loading={rowsQuery.isPending}
      addForm={addForm}
      today={today}
      selection={{ selected, onToggle, onClear, onDelete }}
      undo={undo}
      error={error ?? (rowsQuery.isFetchNextPageError ? "More entries did not load. Try again." : null)}
      hasMore={rowsQuery.hasNextPage}
      loadingMore={rowsQuery.isFetchingNextPage}
      onLoadMore={() => void rowsQuery.fetchNextPage()}
      testID={`table-${col.key}`}
    />
  );
}

/** The table picked in each app's My data (by app slug), kept while the app runs. */
const pickedTables = new Map<string, string>();

/** Forgets the tables picked (tests). */
export function forgetPickedTables() {
  pickedTables.clear();
}

/** `table`: the table a link opens on (Home's Today card), over the one picked last; it becomes the pick. */
export function DataTables({ bundle, table }: { bundle: AppBundle; table?: string }) {
  const forms = useMemo(() => addFormsFor(bundle), [bundle]);
  const slug = bundle.app.slug;
  const cols = bundle.collections;
  const [picked, setPicked] = useState(() => {
    // A key the app no longer has is ignored: the table picked last, or the first, as without a link.
    if (!table || !cols.some((c) => c.key === table)) return pickedTables.get(slug);
    pickedTables.set(slug, table);
    return table;
  });
  // The tables shown so far (by collection id): mounted from their first showing on, so an unseen one is not fetched.
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  if (cols.length === 0) {
    return (
      <Text tone="ink2" style={styles.empty}>
        This app has no tables yet.
      </Text>
    );
  }
  // The table picked, or the first (a table since removed falls back to the first too).
  const shown = cols.find((c) => c.key === picked) ?? cols[0];
  if (!opened.has(shown.id)) setOpened(new Set(opened).add(shown.id));
  const pick = (key: string) => {
    pickedTables.set(slug, key);
    setPicked(key);
  };
  return (
    <View style={styles.list}>
      {cols.length > 1 ? <TablePicker tables={cols} value={shown.key} onChange={pick} /> : null}
      {cols.map((c) =>
        c.id === shown.id || opened.has(c.id) ? (
          <View
            key={c.id}
            style={c.id === shown.id ? null : styles.hidden}
            accessibilityElementsHidden={c.id !== shown.id}
            importantForAccessibility={c.id === shown.id ? "auto" : "no-hide-descendants"}
          >
            <CollectionTable col={c} addForm={forms.get(c.key)!} today={bundle.today} />
          </View>
        ) : null,
      )}
    </View>
  );
}

/** The app's tables as small glass pills, the shown one on a slightly stronger grey glass with its name bold and dark
 *  (the rest muted); no colour. */
function TablePicker({
  tables,
  value,
  onChange,
}: {
  tables: readonly Collection[];
  value: string;
  onChange: (key: string) => void;
}) {
  return (
    // Scrolls sideways at large text sizes rather than wrapping.
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="tablist"
      accessibilityLabel="Table"
      style={styles.picker}
      contentContainerStyle={styles.pickerRow}
      testID="data-tables-picker"
    >
      {tables.map((t) => {
        const on = t.key === value;
        return (
          <PressableScale
            key={t.id}
            onPress={() => {
              if (!on) onChange(t.key);
            }}
            accessibilityRole="tab"
            accessibilityLabel={t.label}
            accessibilityState={{ selected: on }}
            haptic={on ? undefined : "selection"}
            testID={`data-table-pick-${t.key}`}
          >
            <GlassSurface selected={on} style={styles.pill}>
              <Text
                variant="label"
                system
                tone={on ? "ink" : "ink3"}
                numberOfLines={1}
                style={on ? styles.on : styles.off}
              >
                {t.label}
              </Text>
            </GlassSurface>
          </PressableScale>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  list: { gap: SPACE.lg },
  // Vertical room for the glass's rim and shadow (a ScrollView clips to its own height), cancelled by the margin.
  picker: { marginHorizontal: -SPACE.md, marginVertical: -GLASS_BLEED, flexGrow: 0 },
  pickerRow: { paddingHorizontal: SPACE.md, paddingVertical: GLASS_BLEED, gap: SPACE.sm },
  // 32 pt: its touch area is the house pressable's 44 pt.
  pill: {
    minHeight: 32,
    paddingHorizontal: SPACE.sm + SPACE.xs,
    justifyContent: "center",
    borderRadius: RADII.pill,
    borderCurve: "continuous",
  },
  on: { fontWeight: "700" },
  off: { fontWeight: "500" },
  empty: { paddingVertical: SPACE.md },
  hidden: { display: "none" },
});
