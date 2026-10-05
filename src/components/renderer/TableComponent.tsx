"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { CollectionWithFields } from "@/lib/apps";
import { formatValue } from "@/lib/format";
import type { TablePage, TableRow } from "@/lib/records";
import type { FormConfig, TableConfig } from "@/lib/registry/components";
import { Button, Card, CardTitle } from "@/components/ui";
import { FormComponent } from "./FormComponent";

/**
 * Shows one page from the server and fetches the next on demand. `addForm` puts an
 * "Add entry" toggle in the card header that opens the collection's form in place.
 */
export function TableComponent({
  componentId,
  rowsUrl,
  title,
  config,
  collection,
  initial,
  total,
  addForm,
}: {
  componentId?: string;
  /** Where the next pages come from; defaults to the table component's own rows endpoint. */
  rowsUrl?: string;
  title: string;
  config: TableConfig;
  collection: CollectionWithFields;
  /** First page, rendered on the server. A refresh hands in a new one, which resets the pages loaded since. */
  initial: TablePage;
  total: number;
  addForm?: { title: string; config: FormConfig };
}) {
  const [adding, setAdding] = useState(false);
  const [loaded, setLoaded] = useState<{ base: TablePage; more: TableRow[]; cursor: string | null }>({ base: initial, more: [], cursor: initial.nextCursor });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Pages fetched on top of an older first page are stale once the server sends a new one.
  const { more, cursor } = loaded.base === initial ? loaded : { more: [], cursor: initial.nextCursor };
  const rows = [...initial.rows, ...more];
  const fields = config.columns.map((k) => collection.fields.find((f) => f.key === k)).filter((f): f is NonNullable<typeof f> => !!f);

  async function loadMore() {
    if (!cursor) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${rowsUrl ?? `/api/components/${componentId}/rows`}?cursor=${encodeURIComponent(cursor)}`);
      const json = (await res.json()) as TablePage & { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Could not load more entries.");
      setLoaded({ base: initial, more: [...more, ...json.rows], cursor: json.nextCursor });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const cell = "px-4 py-3 align-top whitespace-nowrap";
  return (
    // On a phone the card frame is dropped: the table gets the full width and scrolls sideways on its own.
    <Card className="max-sm:rounded-none max-sm:border-0 max-sm:p-0 lg:col-span-2">
      <CardTitle
        hint={
          addForm && (
            <Button size="sm" variant={adding ? "ghost" : "primary"} onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
              {adding ? "Cancel" : "+ Add entry"}
            </Button>
          )
        }
      >
        {title}
      </CardTitle>
      <AnimatePresence initial={false}>
        {adding && addForm && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ type: "spring", stiffness: 320, damping: 32 }}
            className="overflow-hidden"
          >
            <div className="pb-6 pt-2">
              <FormComponent title={addForm.title} config={addForm.config} collection={collection} embedded onSaved={() => setAdding(false)} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <div className="overflow-hidden rounded-[var(--radius-md)] border border-line">
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-surface">
            <tr className="text-left text-xs text-ink-3">
              <th className={`${cell} w-16 font-medium`}>ID</th>
              {fields.map((f) => (
                <th key={f.key} className={`${cell} font-medium`}>
                  {f.label}
                </th>
              ))}
              <th className={`${cell} font-medium`}>Source</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
                <tr key={r.id} className="border-t border-line">
                  <td className={`${cell} font-mono text-xs text-ink-3`}>#{r.seq}</td>
                  {fields.map((f) => (
                    // Long values wrap downwards instead of being cut off: a column is at least 12rem and at most 20rem wide,
                    // and a word longer than that (a link, a code) breaks rather than widening the table.
                    <td key={f.key} className="min-w-48 max-w-80 px-4 py-3 align-top whitespace-normal break-words text-ink">
                      {formatValue(r.data[f.key], f)}
                    </td>
                  ))}
                  <td className={`${cell} text-xs text-ink-3`}>{r.source}</td>
                </tr>
              ))}
          </tbody>
        </table>
        </div>
        {/* Outside the scrolling area, so it stays centred on screen however wide the table is. */}
        {rows.length === 0 && <p className="border-t border-line px-4 py-10 text-center text-sm text-ink-3">No entries yet.</p>}
      </div>
      <div className="mt-3 flex items-center justify-between gap-3">
        <p className="text-xs text-ink-3">
          {rows.length < total ? `Showing ${rows.length} of ${total.toLocaleString("en-MY")} entries` : `${total.toLocaleString("en-MY")} ${total === 1 ? "entry" : "entries"}`}
        </p>
        {error && <p className="text-xs text-bad">{error}</p>}
        {cursor && (
          <Button size="sm" variant="secondary" onClick={loadMore} disabled={busy}>
            {busy ? "Loading…" : "Load more"}
          </Button>
        )}
      </div>
    </Card>
  );
}
