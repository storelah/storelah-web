// Home's apps page (GET /api/home/now, docs/architecture/notifications.md): what every app's notification rules hold now,
// overdue first, and each app's card. It is worked out afresh on the server, so it is read whenever entries change
// (invalidateRecords); a tick or a delete takes its line off at once, and puts it back if the server refuses. Under it,
// To-do's far days: its lists read for their open to-dos soonest first, when Home's lines hold none for today or
// tomorrow, and marked at once with Home's lines when one is ticked.
import { useQuery, type QueryClient } from "@tanstack/react-query";

import type { HomeNowResponse, ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";
import { notePlain } from "@storelah/shared/notes/rich";
import { fillWords, itemOf, notifyTable } from "@storelah/shared/notify/evaluate";
import type { DueRule } from "@storelah/shared/notify/rules";
import type { UpNextTick } from "@storelah/shared/notify/up-next";

import { apiFetch } from "../client";
import { qk } from "./keys";

export type { HomeNowResponse };
export type DueLine = HomeNowResponse["entries"][number];

/** GET /api/home/now. */
export function useHomeNow({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: qk.homeNow,
    queryFn: () => apiFetch<HomeNowResponse>(routes.homeNow()),
    enabled,
  });
}

/**
 * Takes off the lines a change ends: an entry deleted (`data` absent), or ticked (its line's `doneField` set to true).
 * Returns what was there, for `restoreDueLines`, or undefined when nothing changed.
 */
export function hideDueLines(
  client: QueryClient,
  ids: readonly string[],
  data?: Readonly<Record<string, unknown>>,
): HomeNowResponse | undefined {
  const before = client.getQueryData<HomeNowResponse>(qk.homeNow);
  if (!Array.isArray(before?.entries)) return undefined;
  const ends = (line: DueLine) =>
    !!line.recordId && ids.includes(line.recordId) && (!data || (!!line.doneField && data[line.doneField] === true));
  const entries = before.entries.filter((line) => !ends(line));
  if (entries.length === before.entries.length) return undefined;
  // A read on its way would put the line back: dropped, in the same step, so this stays synchronous. The change's own
  // settling reads it again (invalidateRecords). Only Home's lines: the reads under them (To-do's far days) keep theirs.
  void client.cancelQueries({ queryKey: qk.homeNow, exact: true });
  client.setQueryData<HomeNowResponse>(qk.homeNow, { ...before, entries });
  return before;
}

/** Puts back what hideDueLines took off, when the server refused the change. */
export function restoreDueLines(client: QueryClient, before: HomeNowResponse | undefined) {
  if (before) client.setQueryData(qk.homeNow, before);
}

type List = ResponseOf<"apps">["apps"][number]["collections"][number];

/** The rule that reads a to-do app's lists (its first `due` rule over tables), for the fields a to-do has. */
export type ListRule = DueRule & { from: { tables: string[]; date: string; time?: string; done?: string } };

/** A to-do of To-do's far days, as `useNearestTodos` reads it. */
export type FarRow = {
  id: string;
  date: string | null;
  time: string | null;
  done: boolean;
  title: string;
  /** The row's notes, when its table keeps a text field keyed "notes"; else null. */
  note: string | null;
  tick: UpNextTick;
};

/** At most this many pages of a list are read past its overdue to-dos, which come first, to reach today. */
const FAR_PAGES = 5;

/** A list's open to-dos soonest first, page after page until one is due `today` or later (or undated). */
export async function farRows(c: List, rule: ListRule, done: string, today: string): Promise<FarRow[]> {
  const { date, time } = rule.from;
  const table = notifyTable(c);
  const text = (v: unknown) => (typeof v === "string" ? v : null);
  const notes = c.fields.some((f) => f.key === "notes" && f.type === "text") ? "notes" : null;
  const out: FarRow[] = [];
  let cursor: string | null = null;
  for (let n = 0; n < FAR_PAGES; n++) {
    const page: ResponseOf<"collectionRows"> = await apiFetch(
      routes.collectionRows(c.id, { f: [`${done}:false`], sort: `${date}:asc`, cursor }),
    );
    for (const r of page.rows) {
      out.push({
        id: r.id,
        date: text(r.data[date]),
        time: time ? text(r.data[time]) : null,
        done: r.data[done] === true,
        title: fillWords(rule.subject, { item: itemOf(r, table) }),
        // One line wherever it shows (Notifications, Home): a note's plain words (round 97).
        note: notes ? notePlain(text(r.data[notes])) || null : null,
        tick: { recordId: r.id, collectionId: c.id, field: done },
      });
    }
    const last = out.at(-1)?.date;
    if (!page.nextCursor || !last || last.slice(0, 10) >= today) break;
    cursor = page.nextCursor;
  }
  return out;
}

/**
 * To-do's far days: each of its `lists` read for its open to-dos soonest first, under Home's lines' key so a change
 * reads them again (invalidateRecords). Read only while `enabled` (Home's lines hold none for today or tomorrow).
 */
export function useNearestTodos(
  slug: string,
  today: string,
  lists: { tables: readonly List[]; rule: ListRule; done: string } | null,
  enabled: boolean,
) {
  return useQuery({
    queryKey: qk.homeNearest(slug, today),
    enabled: enabled && !!lists && lists.tables.length > 0,
    queryFn: async () =>
      lists ? (await Promise.all(lists.tables.map((c) => farRows(c, lists.rule, lists.done, today)))).flat() : [],
  });
}

/**
 * Marks a to-do done or not at once in To-do's far days' reads, so its card moves on in the same step as Home's lines
 * do (useUpdateRecord's onMutate, hideDueLines); returns how to put them back when the server refuses. The change's own
 * settling reads them again (they're under `homeNow`).
 */
export function markNearest(client: QueryClient, id: string, done: boolean): () => void {
  const before = client.getQueriesData<FarRow[]>({ queryKey: qk.homeNearestAll });
  void client.cancelQueries({ queryKey: qk.homeNearestAll });
  client.setQueriesData<FarRow[]>({ queryKey: qk.homeNearestAll }, (rows) =>
    rows?.map((r) => (r.id === id ? { ...r, done } : r)),
  );
  return () => {
    for (const [key, rows] of before) client.setQueryData(key, rows);
  };
}
