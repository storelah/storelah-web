"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "motion/react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Delete02Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { NOTIFICATION_STATUS } from "@storelah/shared/logs/notification";
import FuseButton from "@/components/reactbits/FuseButton";
import { UndoToast, type UndoToastState } from "@/components/ui/UndoToast";
import type { CollectionWithFields, PendingEntry } from "@/lib/apps";
import { captureQueue } from "@/lib/audio/capture-queue";
import { useWatchCaptures } from "@/lib/audio/use-live-captures";
import { FieldValue } from "@/components/FieldValue";
import { useKeptPages } from "@/lib/use-kept-pages";
import type { TablePage, TableRow } from "@/lib/records";
import type { FormConfig, TableConfig } from "@/lib/registry/components";
import { Button, Card, CardTitle, cx } from "@/components/ui";
import { decide, originOf } from "@storelah/shared/records/write-policy";
import { FormComponent } from "./FormComponent";

/** How long Undo is offered on the button (its fuse) and in the toast. The server keeps deleted entries far longer. */
const UNDO_MS = 6000;

type Pending = { ids: string[]; done: Promise<{ batchId: string } | null> };

/**
 * Shows one page from the server and fetches the next on demand. `addForm` puts an
 * "Add entry" toggle in the card header that opens the collection's form in place.
 *
 * With `deleteUrl` ("My data"), tapping rows selects them and a red Delete (React Bits' Fuse button) appears beside
 * "Add entry", except a row the app added, which only the app changes. The delete happens on the server the moment it is pressed (src/lib/record-trash.ts), so leaving
 * the page at once is safe; the button's fuse and a toast then offer Undo for a few seconds, which restores them.
 *
 * Entries on their way in (a capture routed to this table and still being filled in) are listed first as muted
 * "Saving…" rows (the word their Notifications row uses) with what was said: `filling` from the server, plus those this
 * page's record button has just routed here (the capture queue), so the table does not look empty right after the card
 * flew into the app. They turn into the real rows when the save lands (the page refreshes then).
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
  deleteUrl,
  filling,
}: {
  componentId?: string;
  /** Where the next pages come from; defaults to the table component's own rows endpoint. May carry a query (page filters). */
  rowsUrl?: string;
  title: string;
  config: TableConfig;
  collection: CollectionWithFields;
  /** First page, rendered on the server. A refresh hands in a new one; the pages loaded since are kept (useKeptPages). */
  initial: TablePage;
  total: number;
  addForm?: { title: string; config: FormConfig };
  /** Where selected entries are deleted (POST { ids }). Without it, rows are not selectable. */
  deleteUrl?: string;
  /**
   * Entries routed to this table and still being filled in (pendingEntries), newest first. Without it (a filtered
   * view, a preview) no "Saving…" rows are shown, not even this page's own routed captures.
   */
  filling?: PendingEntry[];
}) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  // Deleted here and not yet gone from the server's page; a refresh hands in a page without them.
  const [hidden, setHidden] = useState<{ base: TablePage; ids: Set<string> }>({ base: initial, ids: new Set() });
  const [armed, setArmed] = useState(false);
  const [fuseKey, setFuseKey] = useState(0);
  const [toast, setToast] = useState<UndoToastState>(null);
  const pending = useRef<Pending | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A refresh (after a delete, a save landing) hands in a new first page; the pages loaded with "Load more" stay and are
  // fetched again.
  const kept = useKeptPages<TableRow>(initial, async (cursor) => {
    const base = rowsUrl ?? `/api/components/${componentId}/rows`;
    // rowsUrl may already carry a query (the page filters): add the cursor to it.
    const res = await fetch(`${base}${base.includes("?") ? "&" : "?"}cursor=${encodeURIComponent(cursor)}`);
    const json = (await res.json()) as TablePage & { error?: string };
    if (!res.ok) throw new Error(json.error ?? "Could not load more entries.");
    return json;
  });
  const { cursor, busy, loadMore } = kept;
  // Deleted rows stay hidden until the server's pages no longer hold them: the new first page, and the loaded pages
  // once fetched again.
  const gone = hidden.base === initial || kept.refreshing ? hidden.ids : new Set<string>();
  const rows = kept.rows.filter((r) => !gone.has(r.id));
  const shownTotal = total - gone.size;
  const fields = config.columns.map((k) => collection.fields.find((f) => f.key === k)).filter((f): f is NonNullable<typeof f> => !!f);
  const routedHere = useSyncExternalStore(captureQueue.subscribe, captureQueue.pending, captureQueue.serverPending);
  // Only where the server lists them too (`filling` given): a view under page filters, which they cannot be checked
  // against yet, shows none.
  const ghosts = filling
    ? [
        ...routedHere.filter((p) => p.collectionId === collection.id).map((p) => ({ captureId: p.captureId, transcript: p.heard })),
        ...filling.filter((p) => !routedHere.some((q) => q.captureId === p.captureId)),
      ]
    : [];
  // The server's pending rows that this page did not route itself: refreshed when they are saved.
  useWatchCaptures((filling ?? []).map((p) => p.captureId));

  function toggleRow(id: string) {
    setSelected((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  /** Pressed: the rows leave the table now and the server deletes them; Undo stays possible until the toast goes. */
  function remove() {
    if (!deleteUrl || selected.size === 0) return;
    const ids = [...selected];
    setSelected(new Set());
    setError(null);
    setHidden({ base: initial, ids: new Set([...gone, ...ids]) });
    const done = fetch(deleteUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids }) })
      .then(async (res) => {
        const json = (await res.json().catch(() => ({}))) as { batchId?: string; error?: string };
        if (!res.ok || !json.batchId) throw new Error(json.error ?? "Could not delete them.");
        router.refresh();
        return { batchId: json.batchId };
      })
      .catch((e: Error) => {
        // Nothing was deleted: the rows come back and there is nothing to undo.
        setHidden((h) => ({ base: h.base, ids: new Set([...h.ids].filter((id) => !ids.includes(id))) }));
        setError(e.message);
        setToast(null);
        setFuseKey((k) => k + 1);
        return null;
      });
    pending.current = { ids, done };
    setToast({ id: Date.now(), message: ids.length === 1 ? "1 entry deleted" : `${ids.length} entries deleted` });
  }

  /** From the button's Undo or the toast's: waits for the delete if it is still on its way, then restores the batch. */
  async function undo() {
    const p = pending.current;
    pending.current = null;
    setToast(null);
    setFuseKey((k) => k + 1);
    if (!p) return;
    const done = await p.done;
    if (!done) return;
    const res = await fetch("/api/records/restore", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ batchId: done.batchId }) });
    if (!res.ok) {
      setError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Could not restore them.");
      return;
    }
    setHidden((h) => ({ base: h.base, ids: new Set([...h.ids].filter((id) => !p.ids.includes(id))) }));
    router.refresh();
  }

  const selectable = !!deleteUrl;
  const cell = "px-4 py-3 align-top whitespace-nowrap";
  return (
    // On a phone the card frame is dropped: the table gets the full width and scrolls sideways on its own.
    <Card className="max-sm:rounded-none max-sm:border-0 max-sm:p-0 lg:col-span-2">
      <CardTitle
        hint={
          <div className="flex items-center gap-2">
            {selectable && (selected.size > 0 || armed) && (
              <FuseButton
                // Remounted after an undo from the toast, so the button drops its own Undo too.
                key={fuseKey}
                size="sm"
                radius={18}
                label={`Delete ${selected.size || ""}`.trim()}
                doneLabel="Deleted"
                icon={<HugeiconsIcon icon={Delete02Icon} size={14} strokeWidth={1.9} />}
                color="#ffffff"
                background="var(--color-bad)"
                fuseColor="#ffffff"
                undoWindow={UNDO_MS}
                commitOn="press"
                onCommit={remove}
                onUndo={() => void undo()}
                onPhaseChange={(phase) => setArmed(phase === "armed")}
              />
            )}
            {addForm && (
              <Button size="sm" variant={adding ? "ghost" : "primary"} onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
                {adding ? "Cancel" : "+ Add entry"}
              </Button>
            )}
          </div>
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
            {ghosts.map((g) => (
              <tr key={`pending-${g.captureId}`} aria-busy className="border-t border-line text-ink-3">
                <td className={`${cell} font-mono text-xs`}>…</td>
                <td colSpan={fields.length + 1} className="px-4 py-3 align-top whitespace-normal break-words">
                  {NOTIFICATION_STATUS.working}
                  {g.transcript && ` “${g.transcript}”`}
                </td>
              </tr>
            ))}
            {rows.map((r) => {
              const on = selected.has(r.id);
              const picks = selectable && decide({ policy: collection.writePolicy, origin: originOf(r.source), actor: "person", op: "delete" }).ok;
              return (
                <tr
                  key={r.id}
                  onClick={picks ? () => toggleRow(r.id) : undefined}
                  aria-selected={picks ? on : undefined}
                  className={cx("border-t border-line", picks && "cursor-pointer select-none transition-colors hover:bg-surface", on && "bg-bad/8 hover:bg-bad/10")}
                >
                  <td className={`${cell} font-mono text-xs text-ink-3`}>
                    {on ? (
                      <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-bad text-white" aria-label="Selected">
                        <HugeiconsIcon icon={Tick02Icon} size={11} strokeWidth={2.6} />
                      </span>
                    ) : (
                      `#${r.seq}`
                    )}
                  </td>
                  {fields.map((f) => (
                    // Long values wrap downwards instead of being cut off: a column is at least 12rem and at most 20rem wide,
                    // and a word longer than that (a link, a code) breaks rather than widening the table.
                    <td key={f.key} className="min-w-48 max-w-80 px-4 py-3 align-top whitespace-normal break-words text-ink">
                      <FieldValue field={f} value={r.data[f.key]} />
                    </td>
                  ))}
                  <td className={`${cell} text-xs text-ink-3`}>{r.source}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
        {/* Outside the scrolling area, so it stays centred on screen however wide the table is. */}
        {rows.length === 0 && ghosts.length === 0 && <p className="border-t border-line px-4 py-10 text-center text-sm text-ink-3">No entries yet.</p>}
      </div>
      <div className="mt-3 flex items-center justify-between gap-3">
        <p className="text-xs text-ink-3">
          {selected.size > 0
            ? `${selected.size} selected`
            : rows.length < shownTotal
              ? `Showing ${rows.length} of ${shownTotal.toLocaleString("en-MY")} entries`
              : `${shownTotal.toLocaleString("en-MY")} ${shownTotal === 1 ? "entry" : "entries"}`}
        </p>
        {(error || kept.error) && <p className="text-xs text-bad">{error || kept.error}</p>}
        {cursor && (
          <Button size="sm" variant="secondary" onClick={loadMore} disabled={busy}>
            {busy ? "Loading…" : "Load more"}
          </Button>
        )}
      </div>
      {selectable && <UndoToast toast={toast} ms={UNDO_MS} onUndo={() => void undo()} onClose={() => setToast(null)} />}
    </Card>
  );
}
