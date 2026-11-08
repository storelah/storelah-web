// The Data view (web DataTables.tsx): the app's tables as a data grid, read straight from the collection (GET
// /api/collections/[id]/rows), so what is stored is exactly what is seen. Top to bottom: the tables as underline tabs,
// each with its count ("Expenses 24 · Income 3"), the shown one in ink; a toolbar on the right with a round search
// button (it opens a search field that narrows the rows read so far) and the black "+ Add row" pill (the app's own
// form for the table, or a plain one, opened in place); then the grid itself, full-bleed (DataGrid: the ID gutter and
// the identifying column pinned, the rest scrolling sideways), newest insert first, with "Saving…" rows on top for the
// captures still being filled in (the collection's summary, GET /api/collections/[id]/summary, with the ones this
// phone has just routed here). A row opens its entry in a sheet (app/record/[id].tsx), where it is edited and deleted.
// The last table picked is kept per app until the app is closed. A table once shown stays mounted, hidden, while
// another is picked, so it keeps its place and its search.
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import Animated from "react-native-reanimated";

import { NOTIFICATION_STATUS } from "@storelah/shared/logs/notification";
import { fullTableConfig } from "@storelah/shared/render/table";
import type { FormConfig } from "@storelah/shared/registry/components";

import type { AppBundle } from "@/lib/api/queries/apps";
import { qk } from "@/lib/api/queries/keys";
import { flattenRows, useCollectionRows } from "@/lib/api/queries/rows";
import { useCollectionSummary } from "@/lib/api/queries/summary";
import { LINKS } from "@/lib/links";
import { optionsOf } from "@/lib/validate";
import { DataGrid, type GridPending } from "@/renderer/blocks/DataGrid";
import { UnderlineTabs } from "@/renderer/blocks/UnderlineTabs";
import { gridFields, matchRows, type GridField } from "@/renderer/grid";
import { EntryForm } from "@/renderer/views/form";
import type { Collection } from "@/renderer/views";
import { mergePending, useRoutedEntries } from "@/store/pending";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { label } from "@/ui/copy";
import { Icon } from "@/ui/Icon";
import { FADE_IN, FADE_OUT } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { controlInk, PLACEHOLDER, RADII, SPACE, TEXT, useInk } from "@/ui/tokens";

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

/** The grid's columns: every field the full table shows, in the schema's order. */
function columnsOf(col: Collection): GridField[] {
  const keys = fullTableConfig({
    key: col.key,
    fields: col.fields.map((f) => ({ key: f.key, type: f.type, options: optionsOf(f) })),
  }).columns;
  const all = gridFields(col);
  return keys.map((k) => all.find((f) => f.key === k)).filter((f): f is GridField => f !== undefined);
}

function CollectionTable({
  slug,
  col,
  addForm,
  today,
}: {
  slug: string;
  col: Collection;
  addForm: AddForm;
  today: string;
}) {
  const router = useRouter();
  const client = useQueryClient();
  const ink = useInk();
  const rowsQuery = useCollectionRows(col.id);
  const summary = useCollectionSummary(col.id);
  const routed = useRoutedEntries();
  const [adding, setAdding] = useState(false);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");

  const rows = flattenRows(rowsQuery.data);
  const fields = useMemo(() => columnsOf(col), [col]);
  const shown = useMemo(() => matchRows(rows, fields, query), [rows, fields, query]);
  const serverPending = summary.data?.pending;
  const pending = useMemo<GridPending[]>(
    () =>
      mergePending(col.id, routed, serverPending).map((p) => ({
        key: p.captureId,
        text: `${NOTIFICATION_STATUS.working}${p.transcript ? ` “${p.transcript}”` : ""}`,
      })),
    [col.id, routed, serverPending],
  );

  // A capture the server listed as being filled in that it no longer lists has landed: its row is in the table now.
  const seen = useRef<string[]>([]);
  useEffect(() => {
    const now = (serverPending ?? []).map((p) => p.captureId);
    if (landed(seen.current, now).length > 0) void client.invalidateQueries({ queryKey: qk.collectionRows(col.id) });
    seen.current = now;
  }, [serverPending, client, col.id]);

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

  const n = controlInk(ink);
  return (
    <View style={styles.table} testID={`table-${col.key}`}>
      <View style={styles.toolbar}>
        {searching ? (
          <Animated.View entering={FADE_IN} exiting={FADE_OUT} style={[styles.search, { backgroundColor: n.surface }]}>
            <Icon name="search" size={16} tone="ink3" />
            <TextInput
              value={query}
              onChangeText={setQuery}
              autoFocus
              placeholder="Search"
              placeholderTextColor={PLACEHOLDER}
              returnKeyType="search"
              clearButtonMode="while-editing"
              accessibilityLabel={label`Search ${col.label}`}
              style={[styles.searchInput, { color: n.ink }]}
              testID={`table-${col.key}-search-input`}
            />
          </Animated.View>
        ) : null}
        <PressableScale
          onPress={() => {
            if (searching) setQuery("");
            setSearching((s) => !s);
          }}
          accessibilityRole="button"
          accessibilityLabel={searching ? "Close search" : "Search"}
          style={[styles.round, { backgroundColor: n.surface }]}
          testID={`table-${col.key}-search`}
        >
          <Icon name={searching ? "close" : "search"} size={18} tone="ink" strokeWidth={1.7} />
        </PressableScale>
        <PressableScale
          onPress={() => setAdding((a) => !a)}
          accessibilityRole="button"
          accessibilityLabel={adding ? "Cancel" : "Add row"}
          accessibilityHint={adding ? "Closes the form" : `Opens a form for a new entry in ${col.label}`}
          style={[styles.add, { backgroundColor: n.ink }]}
          testID={`table-${col.key}-add`}
        >
          {adding ? null : <Icon name="add" size={16} tone="onStrong" strokeWidth={2} />}
          <Text style={[TEXT.label, { color: n.bg }]}>{adding ? "Cancel" : "Add row"}</Text>
        </PressableScale>
      </View>

      {adding ? (
        <Animated.View entering={FADE_IN} exiting={FADE_OUT} style={styles.form}>
          <EntryForm
            config={addForm.config}
            col={col}
            today={today}
            onSaved={() => setAdding(false)}
            testID={`table-${col.key}-form`}
          />
        </Animated.View>
      ) : null}

      <View style={styles.bleed}>
        <DataGrid
          fields={fields}
          rows={shown}
          pending={query ? [] : pending}
          loading={rowsQuery.isPending}
          emptyText={query ? "Nothing matches." : "No entries yet."}
          onRowPress={(r) => router.push(LINKS.record(slug, col.key, r.id))}
          testID={`table-${col.key}-grid`}
        />
      </View>
      {rowsQuery.hasNextPage ? (
        <Button
          label="Load More"
          variant="secondary"
          onPress={() => void rowsQuery.fetchNextPage()}
          loading={rowsQuery.isFetchingNextPage}
          style={styles.more}
          testID={`table-${col.key}-more`}
        />
      ) : null}
      {rowsQuery.isFetchNextPageError ? (
        <Text variant="caption" tone="bad" accessibilityRole="alert" testID={`table-${col.key}-error`}>
          More entries did not load. Try again.
        </Text>
      ) : null}
    </View>
  );
}

/** The table picked in each app's Data (by app slug), kept while the app runs. */
const pickedTables = new Map<string, string>();

/** Forgets the tables picked (tests). */
export function forgetPickedTables() {
  pickedTables.clear();
}

/** `table`: the table a link opens on (Home's band), over the one picked last; it becomes the pick. */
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
  // The table picked, or the first (a table since removed falls back to the first too).
  const shown = cols.find((c) => c.key === picked) ?? cols[0];
  const shownTotal = useCollectionSummary(shown?.id ?? "").data?.total;
  if (shown && !opened.has(shown.id)) setOpened(new Set(opened).add(shown.id));
  if (!shown) {
    return (
      <Text tone="ink2" style={styles.empty}>
        This app has no tables yet.
      </Text>
    );
  }
  // The shown table's count follows its adds and deletes (its summary); the others' come with the bundle.
  const counts = new Map(cols.map((c) => [c.key, c.recordCount]));
  if (shownTotal != null) counts.set(shown.key, shownTotal);
  const pick = (key: string) => {
    pickedTables.set(slug, key);
    setPicked(key);
  };
  return (
    <View style={styles.list}>
      <UnderlineTabs
        tabs={cols.map((t) => ({ id: t.key, label: t.label, count: counts.get(t.key) }))}
        value={shown.key}
        onChange={pick}
        accessibilityLabel="Table"
        testID="data-tables-picker"
      />
      {cols.map((c) =>
        c.id === shown.id || opened.has(c.id) ? (
          <View
            key={c.id}
            style={c.id === shown.id ? null : styles.hidden}
            accessibilityElementsHidden={c.id !== shown.id}
            importantForAccessibility={c.id === shown.id ? "auto" : "no-hide-descendants"}
          >
            <CollectionTable slug={slug} col={c} addForm={forms.get(c.key)!} today={bundle.today} />
          </View>
        ) : null,
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // The tabs sit 10 pt under the page's Overview | Data switch (the page's own step between its parts is SPACE.md).
  list: { gap: SPACE.sm, marginTop: SPACE.sm + 2 - SPACE.md },
  table: { gap: SPACE.sm },
  toolbar: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: SPACE.sm },
  round: { width: 36, height: 36, borderRadius: RADII.pill, alignItems: "center", justifyContent: "center" },
  add: {
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.xs,
    paddingHorizontal: SPACE.md - 2,
    borderRadius: RADII.pill,
  },
  search: {
    flex: 1,
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    paddingHorizontal: SPACE.sm + 4,
    borderRadius: RADII.sm,
  },
  searchInput: { flex: 1, ...TEXT.body, paddingVertical: 0 },
  form: { paddingBottom: SPACE.sm },
  // Full-bleed: out to the screen's edges past the page's 16 pt inset.
  bleed: { marginHorizontal: -SPACE.md },
  more: { alignSelf: "center" },
  empty: { paddingVertical: SPACE.md },
  hidden: { display: "none" },
});
