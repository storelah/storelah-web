// The summary's sets (`poc.html` tdSummary, tdSetList, tdInSet): what each names, what its reads send, how many of it are
// still to do, which one the week's fold shows, and the rows ticked while it shows, which the card keeps.
import type { BindScope } from "@storelah/shared/blocks/bind";
import type { BlockReadResult, BlockRow } from "@storelah/shared/records/component-data";

import { useGlance } from "@/renderer/glance";

import { useStateValue, useTree, type TreeNode } from "./bind";
import { treeStore, type TreeStore } from "./store";
import { isDone, readName } from "./todo";

/**
 * The summary's set shown in the week's fold, on the app page only: Home and a template's phone show their day as
 * always. Null while none is.
 */
export function useSetShown(name: unknown): [string | null, (value: string | null) => void] {
  const { slug } = useTree();
  const home = useGlance();
  const [stored, set] = useStateValue(typeof name === "string" ? name : undefined);
  const shown = !home && !!slug && typeof stored === "string" ? stored : null;
  return [shown, set];
}

/** A set as a block names it (catalogue `DaySet`). */
export type SetSpec = {
  key: string;
  label: string;
  word: string;
  tone: string;
  empty: string;
  lists: { label: string; rows: string; tone: string; subField?: string }[];
  /** One of the sets of which a summary says only the first with any left (Today, Tomorrow, This week). */
  soon?: boolean;
  /** Its to-dos are all on one day, so its fold names no day over them. */
  oneDay?: boolean;
  /** false: its count is said with no "item" after its word ("4 due today"). */
  noun?: boolean;
  /** What its count says at none, in place of the summary's ("none due today"). */
  none?: string;
};

/** The sets a block names. */
export const setsIn = (node: TreeNode): SetSpec[] => (Array.isArray(node.sets) ? (node.sets as SetSpec[]) : []);

/** A list's rows read in a set: the 24 soonest it sends and how many match. */
export function setRead(scope: BindScope, ref: string): { rows: BlockRow[]; count: number } {
  const read = (scope.read as Record<string, BlockReadResult | undefined> | undefined)?.[readName(ref)];
  if (!read || read.kind !== "rows") return { rows: [], count: 0 };
  return { rows: read.rows, count: read.count ?? read.rows.length };
}

/** A row of a set, with the list it is in. */
export type SetRow = { row: BlockRow; list: SetSpec["lists"][number] };
/** The rows of a set ticked while it shows, by id, each as it now stands. */
export type KeptRows = Readonly<Record<string, SetRow>>;
const NONE_KEPT: KeptRows = {};

/**
 * How many of a set are still to do: what each list's read counted, less those ticked since it was read (the cached
 * rows show a tick at once; the next read leaves them out of its count), and the rows kept while it shows that a read no
 * longer sends and are open again.
 */
export function setLeft(
  set: SetSpec,
  scope: BindScope,
  doneField: string | undefined,
  kept: KeptRows = NONE_KEPT,
): number {
  const sent = new Set<string>();
  const read = set.lists.reduce((n, list) => {
    const { rows, count } = setRead(scope, list.rows);
    for (const r of rows) sent.add(r.id);
    return n + Math.max(0, count - rows.filter((r) => isDone(r, doneField)).length);
  }, 0);
  return read + Object.values(kept).filter((r) => !sent.has(r.row.id) && !isDone(r.row, doneField)).length;
}

/** Where a card keeps the rows ticked while a set shows: the phone's alone, apart on Home and on the app page. */
const keptKey = (owner: string) => `${owner}:~kept`;
type Kept = { set: string; rows: KeptRows };

/**
 * The rows ticked while set `key` shows, and a way to keep one more as it now stands. The summary reads them too, so its
 * count follows a tick of a row the set's read no longer sends.
 */
export function useKept(key: string | null): [KeptRows, (r: SetRow) => void] {
  const { slug, owner } = useTree();
  const stored = treeStore(slug)((s) => s.values[keptKey(owner)]) as Kept | undefined;
  const rows = key && stored?.set === key ? stored.rows : NONE_KEPT;
  const keep = (r: SetRow) => {
    if (!key) return;
    const store = treeStore(slug).getState();
    const was = store.values[keptKey(owner)] as Kept | undefined;
    store.setValue(keptKey(owner), { set: key, rows: { ...(was?.set === key ? was.rows : null), [r.row.id]: r } });
  };
  return [rows, keep];
}

/**
 * A write of a row's done, wherever it comes from (a tick, the toast's Undo, a write refused and put back): a row kept
 * in the set shown takes it at once, as the cached reads do (patchBlockRows), since the set's read may no longer send it.
 */
export function keptDone(store: TreeStore, owner: string, id: string, field: string, done: boolean): void {
  const was = store.getState().values[keptKey(owner)] as Kept | undefined;
  const kept = was?.rows[id];
  if (!was || !kept || isDone(kept.row, field) === done) return;
  const row = { ...kept.row, data: { ...kept.row.data, [field]: done } };
  store.getState().setValue(keptKey(owner), { set: was.set, rows: { ...was.rows, [id]: { ...kept, row } } });
}

/** Forgets the rows kept: a set shown afresh, or a day picked in its place, starts with none. */
export function useForgetKept(): () => void {
  const { slug, owner } = useTree();
  return () => treeStore(slug).getState().setValue(keptKey(owner), undefined);
}
