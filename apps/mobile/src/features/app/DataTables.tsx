// The "My data" view (web DataTables.tsx): one plain table per collection with every field, newest first, read
// straight from the collection (GET /api/collections/[id]/rows), so what is stored is exactly what is seen. The
// collection's summary (GET /api/collections/[id]/summary) gives the total and the entries still being filled in,
// drawn as "Filling in…" rows above the rest together with the captures this phone has just routed here. "Add Entry"
// opens the app's own form for the collection (its field order and submit label) or a plain one. Rows are selected by
// tapping; Delete removes them on the server at once (POST .../records/delete) and Undo, offered until dismissed,
// brings the batch back (POST /api/records/restore).
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";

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
import { haptic } from "@/ui/haptics";
import { Text } from "@/ui/Text";
import { SPACE } from "@/ui/tokens";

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

export function DataTables({ bundle }: { bundle: AppBundle }) {
  const forms = useMemo(() => addFormsFor(bundle), [bundle]);
  if (bundle.collections.length === 0) {
    return (
      <Text tone="ink2" style={styles.empty}>
        This app has no tables yet.
      </Text>
    );
  }
  return (
    <View style={styles.list}>
      {bundle.collections.map((col) => (
        <CollectionTable key={col.id} col={col} addForm={forms.get(col.key)!} today={bundle.today} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: SPACE.lg },
  empty: { paddingVertical: SPACE.md },
});
