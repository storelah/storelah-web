/**
 * Who may write what, as one pure rule the server and the phone both read. Commands check their human actor here, then
 * apply their effects as actor "app", so a locked table has one writer. The database holds the same line as a backstop
 * (records_write_guard and fields_guard, drizzle/0015_write_policy.sql), and record-limits.ts says its refusals in these
 * words. docs/architecture/template-foundation.md section 5 has the table.
 */
import type { WritePolicy } from "../domain/enums";

/** Whose row it is: the app's own, or one somebody added, whichever way it came in. */
export type RowOrigin = "person" | "app";
export type WriteActor = "person" | "speech" | "claude" | "app";
export type WriteOp = "insert" | "edit" | "delete" | "moveTable" | "moveDate";
export type WriteDecision = { ok: true; signed: boolean } | { ok: false; reason: string };

export const LOCKED_TABLE_REASON = "The app keeps this table. Change it with Change your numbers.";
export const APP_ROW_REASON = "The app added this row. Add a one-off beside it, or use Change your numbers.";
/** The same, as Claude reads it over MCP: the way forward is the tool that makes the change. */
export const APP_ROW_MCP_REASON = "The app added this row. Add a one-off beside it, or use change_numbers.";
export const COLUMNS_LOCKED_REASON = "This app's template sets its columns, so they can't change.";
const OTHER_REASON = "This entry can't be changed that way.";

/** `source` is free text with no contract limit, and only this value makes an app row. */
export const originOf = (source: string): RowOrigin => (source === "app" ? "app" : "person");

/**
 * On an app row, "moveDate" is the calendar's moveStart: a person or Claude may ask for it, and the command writes it as
 * the app. Editing a typed row's date is an "edit". "moveTable" takes a typed row to another open table of its app, as
 * a to-do moves from Work to Personal; it's asked of both tables, and the row keeps when it was added.
 */
const ON_OPEN: Record<WriteActor, Record<RowOrigin, readonly WriteOp[]>> = {
  speech: { person: ["insert", "edit", "delete", "moveTable"], app: [] },
  person: { person: ["insert", "edit", "delete", "moveTable"], app: ["moveDate"] },
  claude: { person: ["insert", "edit", "delete", "moveTable"], app: ["moveDate"] },
  app: { person: ["insert"], app: ["insert", "moveDate"] },
};

/** Whether `actor` may store a negative where the table allows one (its signed_field_key): never speech. */
export const storesNegatives = (actor: WriteActor): boolean => actor !== "speech";

/** `signed` is storesNegatives: whether a negative may be stored where the table allows one. */
export function decide({
  policy,
  origin,
  actor,
  op,
}: {
  policy: WritePolicy;
  origin: RowOrigin;
  actor: WriteActor;
  op: WriteOp;
}): WriteDecision {
  if (policy === "locked" && actor !== "app") return { ok: false, reason: LOCKED_TABLE_REASON };
  if (policy === "locked" || ON_OPEN[actor][origin].includes(op)) return { ok: true, signed: storesNegatives(actor) };
  return { ok: false, reason: origin === "app" ? APP_ROW_REASON : OTHER_REASON };
}
