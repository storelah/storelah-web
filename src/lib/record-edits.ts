/**
 * What a person's change to a captured entry logs (record_edits, read as "misses" on the admin users page): which
 * fields it set to a different value, by key and type only, never the values (the log is read across workspaces).
 * Pure, so changeRecord's transaction stays one read and two writes and the rules are tested without a database.
 */
import type { RecordEditChange } from "@/lib/db/schema";

/** Entry sources that come from a capture; a change to any other entry (a form, an AI client) is never a miss. */
export const CAPTURED_SOURCES: ReadonlySet<string> = new Set(["voice", "text"]);

/** How long after a capture saved an entry its changes are logged: the widest window the admin page offers. */
export const EDIT_LOG_HORIZON_MS = 24 * 60 * 60 * 1000;

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The fields `after` holds a different value in than `before`, of the keys the change named, in the table's order. */
export function editChanges(
  fields: readonly { key: string; type: string }[],
  given: readonly string[],
  before: Readonly<Record<string, unknown>>,
  after: Readonly<Record<string, unknown>>,
): RecordEditChange[] {
  const named = new Set(given);
  return fields.filter((f) => named.has(f.key) && !same(before[f.key], after[f.key])).map((f) => ({ key: f.key, type: f.type }));
}

/** Whether a change to this entry, now, is logged: a captured entry, changed within the horizon of being saved. */
export function logsEdit(source: string, createdAt: Date, now: Date = new Date()): boolean {
  return CAPTURED_SOURCES.has(source) && now.getTime() - createdAt.getTime() <= EDIT_LOG_HORIZON_MS;
}
