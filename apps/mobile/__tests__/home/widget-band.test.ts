// Home for an app made from a template: its two `home` widgets on the sheet (by their order), and the band listing its
// open to-dos (with "1d ago" / "Today" / "Tomorrow" badges) or its newest entries ("Food · Cash", "RM 9.50"). An app
// without widgets keeps the older glance and band reads (today.test.ts).
import { donePatch, undonePatch } from "@storelah/shared/records/mark-done";
import { patchRowPages } from "@storelah/shared/records/row-patch";
import { openItemsFromRows } from "@storelah/shared/widgets/derive";

import {
  aboveOf,
  bandSource,
  glanceComponents,
  homeCollection,
  onlyHeld,
  pagedTodoList,
  todoRule,
  widgetHeld,
  withLeaving,
  widgetList,
} from "@/features/home/today";
import type { AppBundle } from "@/lib/api/queries/apps";

type Comp = AppBundle["components"][number];
type Collection = AppBundle["collections"][number];

const comp = (id: string, type: string, config: Record<string, unknown> = {}): Comp =>
  ({ id, type, version: 1, title: id, config, position: 0 }) as unknown as Comp;
const field = (key: string, type: string, options: Record<string, unknown> = {}) => ({
  id: key,
  key,
  label: key,
  type,
  options,
  required: false,
  description: "",
  position: 0,
});
const col = (key: string, dateFieldKey: string | null, fields: ReturnType<typeof field>[]) =>
  ({
    id: `c-${key}`,
    appId: "a",
    key,
    label: key,
    description: "",
    dateFieldKey,
    position: 0,
    createdAt: "",
    fields,
  }) as unknown as Collection;

const TODAY = "2026-10-21";
const NOW = `${TODAY}T10:00`;

const expenses = col("expenses", "date", [
  field("date", "date"),
  field("item", "text"),
  field("amount", "currency", { currency: "MYR" }),
  field("category", "select", { choices: [{ value: "food", label: "Food" }] }),
  field("payment", "select", { choices: [{ value: "cash", label: "Cash" }] }),
]);
const tasks = col("tasks", "due", [field("title", "text"), field("due", "datetime"), field("done", "boolean")]);

const total = comp("w-total", "widget", { collection: "expenses", kind: "total", home: { order: 1 } });
const bars = comp("w-bars", "widget", { collection: "expenses", kind: "daily_bars", home: { order: 2 } });
const share = comp("w-share", "widget", { collection: "expenses", kind: "group_share" });
const recent = comp("w-recent", "widget", {
  collection: "expenses",
  kind: "entries",
  titleField: "item",
  metaFields: ["category", "payment"],
  trailingField: "amount",
});
const open = comp("w-open", "widget", {
  collection: "tasks",
  kind: "open_items",
  titleField: "title",
  home: { order: 1 },
  page: false,
});
const board = comp("w-board", "widget", { collection: "tasks", kind: "item_board", titleField: "title" });

describe("glanceComponents for an app with widgets", () => {
  it("shows its two home widgets, by their order, and nothing else", () => {
    expect(glanceComponents([share, bars, recent, total]).map((c) => c.id)).toEqual(["w-total", "w-bars"]);
  });

  it("keeps the older pick for an app without home widgets", () => {
    const summary = comp("s", "summary_card", { collection: "expenses" });
    expect(glanceComponents([share, summary]).map((c) => c.id)).toEqual(["s"]);
  });

  it("reads the band's table from the first home widget", () => {
    const bundle = { collections: [tasks, expenses], components: [total, bars] };
    expect(homeCollection(bundle, glanceComponents(bundle.components)).key).toBe("expenses");
  });
});

describe("bandSource", () => {
  it("lists a to-do table's open items, the Today card's before the board's", () => {
    expect(bandSource(tasks, [board, open])?.id).toBe("w-open");
    expect(bandSource(tasks, [board])?.id).toBe("w-board");
  });

  it("never lists the to-dos waiting longest (a Putting off card)", () => {
    const waiting = comp("w-waiting", "widget", {
      collection: "tasks",
      kind: "open_items",
      titleField: "title",
      waitingDays: 7,
    });
    expect(bandSource(tasks, [waiting, board])?.id).toBe("w-board");
    expect(bandSource(tasks, [waiting])).toBeNull();
  });

  it("lists an entry table's entry widget, and nothing for an app without one", () => {
    expect(bandSource(expenses, [total, recent])?.id).toBe("w-recent");
    expect(bandSource(expenses, [total, bars])).toBeNull();
    expect(bandSource(expenses, [comp("u", "upcoming", { collection: "expenses" })])).toBeNull();
  });
});

describe("widgetList", () => {
  it("lists open to-dos overdue first with the band's due badges", () => {
    const list = widgetList(
      tasks,
      open,
      {
        kind: "open_items",
        items: [
          { id: "b", title: "Book dentist", due: "2026-10-22", time: null, done: false, doneAt: null },
          { id: "a", title: "Renew road tax", due: "2026-10-20", time: null, done: false, doneAt: null },
          { id: "c", title: "Call TNB", due: TODAY, time: null, done: false, doneAt: null },
          { id: "d", title: "Done one", due: TODAY, time: null, done: true, doneAt: null },
        ],
        total: 4,
        any: true,
      },
      TODAY,
      NOW,
    );
    expect(list.kind).toBe("todo");
    expect(list.items.map((i) => [i.title, i.trailing, i.due])).toEqual([
      ["Renew road tax", "1d ago", "late"],
      ["Call TNB", "Today", "soon"],
      ["Book dentist", "Tomorrow", "later"],
    ]);
  });

  it("a Today card that rolls the overdue in says where one came from, in grey, never late", () => {
    const today = comp("w-today", "widget", {
      collection: "tasks",
      kind: "open_items",
      titleField: "title",
      period: "today",
      home: { order: 1 },
    });
    const list = widgetList(
      tasks,
      today,
      {
        kind: "open_items",
        items: [
          { id: "a", title: "Renew road tax", due: "2026-10-16", time: null, done: false, doneAt: null },
          { id: "c", title: "Call TNB", due: TODAY, time: null, done: false, doneAt: null },
        ],
        total: 2,
        any: true,
      },
      TODAY,
      NOW,
    );
    expect(list.items.map((i) => [i.title, i.trailing, i.due, i.late])).toEqual([
      ["Renew road tax", "from Fri", "later", false],
      ["Call TNB", "Today", "soon", false],
    ]);
  });

  it("merges the table's paged open rows past the widget's own read, in due order (the raised band)", () => {
    const own = [{ id: "a", title: "Renew road tax", due: "2026-10-20", time: null, done: false, doneAt: null }];
    const rows = [
      { id: "z", seq: 9, source: "form", data: { title: "Later one", due: "2026-10-30T01:00:00Z", done: false } },
      { id: "a", seq: 1, source: "form", data: { title: "Renew road tax", due: "2026-10-20T01:00:00Z", done: false } },
      { id: "y", seq: 8, source: "form", data: { title: "Due today", due: "2026-10-21T01:00:00Z", done: false } },
      { id: "x", seq: 7, source: "form", data: { title: "Done", due: "2026-10-19T01:00:00Z", done: true } },
    ];
    const rest = openItemsFromRows(
      rows,
      { titleField: "title", dueField: "due", doneField: "done" },
      "datetime",
      new Set(["a"]),
    );
    const list = widgetList(
      tasks,
      open,
      { kind: "open_items", items: [...own, ...rest], total: 3, any: true },
      TODAY,
      NOW,
    );
    expect(list.items.map((i) => i.title)).toEqual(["Renew road tax", "Due today", "Later one"]);
  });

  it("lists entries with their detail line and amount", () => {
    const list = widgetList(
      expenses,
      recent,
      {
        kind: "entries",
        rows: [
          {
            id: "r1",
            seq: 1,
            source: "voice",
            data: { date: TODAY, item: "Nasi lemak", amount: 9.5, category: "food", payment: "cash" },
          },
        ],
        total: 1,
      },
      TODAY,
      NOW,
    );
    expect(list.kind).toBe("log");
    expect(list.items[0]).toMatchObject({ title: "Nasi lemak", meta: "Food · Cash" });
    expect(list.items[0].trailing).toMatch(/^RM\s9\.50$/);
  });
});

describe("todoRule for a to-do widget on the band", () => {
  it("checks a row off with the widget's own done flag and when, the same patch its tick sends", () => {
    const withAt = col("tasks", "due", [...tasks.fields, field("done_at", "datetime")]);
    const w = comp("w", "widget", {
      collection: "tasks",
      kind: "open_items",
      doneField: "done",
      doneAtField: "done_at",
    });
    const rule = todoRule(withAt, w)!;
    expect(rule).toEqual({ field: "done", value: true, label: "Done", atField: "done_at", atType: "datetime" });
    expect(donePatch(rule, "2026-10-21T02:00:00.000Z")).toEqual({ done: true, done_at: "2026-10-21T02:00:00.000Z" });
    expect(undonePatch(rule, null)).toEqual({ done: false, done_at: null });
  });

  it("writes only the day to a date done-at field, and clears it on undo", () => {
    const withOn = col("tasks", "due", [...tasks.fields, field("done_on", "date")]);
    const w = comp("w", "widget", {
      collection: "tasks",
      kind: "open_items",
      doneField: "done",
      doneAtField: "done_on",
    });
    const rule = todoRule(withOn, w)!;
    expect(donePatch(rule, "2026-10-22T01:00:00+08:00")).toEqual({ done: true, done_on: "2026-10-22" });
    expect(undonePatch(rule, null)).toEqual({ done: false, done_on: null });
  });

  it("offers no check without a boolean done field, or on a widget that lists no to-dos", () => {
    expect(todoRule(tasks, comp("w", "widget", { collection: "tasks", kind: "open_items" }))).toBeNull();
    expect(
      todoRule(tasks, comp("w", "widget", { collection: "tasks", kind: "open_items", doneField: "title" })),
    ).toBeNull();
    expect(
      todoRule(tasks, comp("w", "widget", { collection: "tasks", kind: "entries", doneField: "done" })),
    ).toBeNull();
    expect(
      todoRule(tasks, comp("w", "widget", { collection: "tasks", kind: "item_board", doneField: "done" })),
    ).toEqual({
      field: "done",
      value: true,
      label: "Done",
    });
  });
});

describe("widgetHeld: what a to-do widget's band reads still hold", () => {
  const w = comp("w", "widget", {
    collection: "tasks",
    kind: "item_board",
    titleField: "title",
    dueField: "due",
    doneField: "done",
  });
  const it_ = (id: string, done: boolean) => ({ id, title: id, due: TODAY, time: null, done, doneAt: null });
  const board = (items: ReturnType<typeof it_>[]) => ({
    kind: "item_board" as const,
    items,
    total: items.filter((i) => !i.done).length,
    any: true,
  });
  const row = (id: string, done: boolean) => ({
    id,
    seq: 1,
    source: "form",
    data: { title: id, due: `${TODAY}T01:00:00Z`, done },
  });

  it("holds open rows only: the widget's own and the table's pages', never done ones", () => {
    const held = widgetHeld(
      tasks,
      w,
      board([it_("a", false), it_("d", true)]),
      [row("p", false), row("q", true)],
      true,
    );
    expect([...held].sort()).toEqual(["a", "p"]);
  });

  it("shows a to-do again when it comes back open after being checked off here", () => {
    // Checked off on Home: hidden while the read still lists it open.
    let left: ReadonlySet<string> = new Set(["a"]);
    left = onlyHeld(left, widgetHeld(tasks, w, board([it_("a", false), it_("b", false)]), [], false));
    expect(left.has("a")).toBe(true);
    // The server reads it done (the board's Done list holds it): no longer held, so no longer hidden.
    left = onlyHeld(left, widgetHeld(tasks, w, board([it_("a", true), it_("b", false)]), [], false));
    expect(left.has("a")).toBe(false);
    // Opened again from the board's Done tab: it is listed, and nothing hides it.
    const data = board([it_("a", false), it_("b", false)]);
    left = onlyHeld(left, widgetHeld(tasks, w, data, [], false));
    const shown = widgetList(tasks, w, data, TODAY, NOW).items.filter((i) => !left.has(i.id));
    expect(shown.map((i) => i.id)).toContain("a");
  });

  it("leaves out the table's pages while the band is not paging them, stale as they may be", () => {
    // The rows query is off (the band down, or nothing past the widget's read): its cached pages still list "a" open.
    const stale = [row("a", false), row("b", false)];
    let left: ReadonlySet<string> = new Set(["a"]);
    left = onlyHeld(left, widgetHeld(tasks, w, board([it_("a", true), it_("b", false)]), stale, false));
    expect(left.has("a")).toBe(false);
    // Opened again: it shows.
    const data = board([it_("a", false), it_("b", false)]);
    left = onlyHeld(left, widgetHeld(tasks, w, data, stale, false));
    expect(
      widgetList(tasks, w, data, TODAY, NOW)
        .items.filter((i) => !left.has(i.id))
        .map((i) => i.id),
    ).toContain("a");
    // While paging, the pages' open rows count.
    expect(widgetHeld(tasks, w, board([it_("b", false)]), stale, true).has("a")).toBe(true);
  });

  it("holds every row an entry list read", () => {
    const entries = { kind: "entries" as const, rows: [{ id: "e1", seq: 1, source: "form", data: {} }], total: 1 };
    expect(
      [...widgetHeld(expenses, recent, entries, [{ id: "e2", seq: 2, source: "form", data: {} }], false)].sort(),
    ).toEqual(["e1", "e2"]);
  });
});

describe("pagedTodoList: the raised band's pages past a to-do widget's read", () => {
  const w = comp("w", "widget", {
    collection: "tasks",
    kind: "open_items",
    titleField: "title",
    dueField: "due",
    doneField: "done",
  });
  const own = {
    kind: "open_items" as const,
    items: [{ id: "a", title: "Own", due: TODAY, time: null, done: false, doneAt: null }],
    total: 3,
    any: true,
  };
  const row = (id: string, done: boolean) => ({
    id,
    seq: 1,
    source: "form",
    data: { title: id, due: `${TODAY}T01:00:00Z`, done },
  });
  const cached = { pages: [{ rows: [row("X", false), row("Y", false)], nextCursor: null }], pageParams: [null] };
  const ids = (pages: typeof cached) =>
    pagedTodoList(
      tasks,
      w,
      own,
      pages.pages.flatMap((p) => p.rows),
      TODAY,
      NOW,
    ).items.map((i) => i.id);

  it("merges the cached pages' open rows in due order", () => {
    // X and Y are due at 09:00 today, "a" today with no time.
    expect(ids(cached)).toEqual(["X", "Y", "a"]);
  });

  it("a list of today's pages on through the rows due by today's end alone", () => {
    const today = comp("w", "widget", {
      collection: "tasks",
      kind: "open_items",
      titleField: "title",
      dueField: "due",
      doneField: "done",
      period: "today",
    });
    const later = { id: "L", seq: 1, source: "form", data: { title: "L", due: "2026-10-28T01:00:00Z", done: false } };
    const undated = { id: "U", seq: 1, source: "form", data: { title: "U", due: null, done: false } };
    const rows = [...cached.pages[0].rows, later, undated];
    expect(pagedTodoList(tasks, today, own, rows, TODAY, NOW).items.map((i) => i.id)).toEqual(["X", "Y", "a"]);
  });

  it("a to-do checked off with the band down is done in the cached pages (useUpdateRecord patches them): not shown when raised", () => {
    const ticked = patchRowPages(cached, "X", { done: true })!;
    expect(ids(ticked)).toEqual(["Y", "a"]);
    // A refused save patches it back: open again in the pages, listed again.
    expect(ids(patchRowPages(ticked, "X", { done: false })!)).toEqual(["X", "Y", "a"]);
  });
});

describe("a row checked off on the band, on its way out (leaving)", () => {
  const w = comp("w", "widget", {
    collection: "tasks",
    kind: "open_items",
    titleField: "title",
    dueField: "due",
    doneField: "done",
  });
  const it_ = (id: string, due: string, done = false) => ({ id, title: id, due, time: null, done, doneAt: null });
  // The cached item already reads done (the change shows at once in every widget).
  const data = {
    kind: "open_items" as const,
    items: [it_("a", "2026-10-20", true), it_("b", "2026-10-22")],
    total: 2,
    any: true,
  };
  /** Rows leaving, as the band drew them (snapshots) and the ids drawn above them then. */
  const going = (...rows: [string, string[]][]) =>
    new Map(rows.map(([id, above]) => [id, { item: { id, title: id, meta: "", trailing: "1d ago" }, above }]));

  it("stays listed, in its place, while leaving; then the done item is no longer listed", () => {
    expect(widgetList(tasks, w, data, TODAY, NOW, going(["a", []])).items.map((i) => i.id)).toEqual(["a", "b"]);
    expect(widgetList(tasks, w, data, TODAY, NOW).items.map((i) => i.id)).toEqual(["b"]);
  });

  it("is held while leaving, so the band does not let it go before it has left", () => {
    expect(widgetHeld(tasks, w, data, [], false, going(["a", []])).has("a")).toBe(true);
    expect(widgetHeld(tasks, w, data, [], false).has("a")).toBe(false);
  });

  it("a paged row leaving stays listed too", () => {
    const own = { ...data, items: [it_("b", "2026-10-22")], total: 3 };
    const pages = [{ id: "p", seq: 1, source: "form", data: { title: "p", due: "2026-10-21T01:00:00Z", done: true } }];
    expect(pagedTodoList(tasks, w, own, pages, TODAY, NOW, going(["p", []])).items.map((i) => i.id)).toEqual([
      "p",
      "b",
    ]);
    expect(pagedTodoList(tasks, w, own, pages, TODAY, NOW).items.map((i) => i.id)).toEqual(["b"]);
  });

  it("stays in its place from its snapshot when a read no longer returns it at all (an open_items read sends no done rows)", () => {
    const refetched = {
      kind: "open_items" as const,
      items: [it_("b", "2026-10-22"), it_("c", "2026-10-23")],
      total: 2,
      any: true,
    };
    const list = widgetList(tasks, w, refetched, TODAY, NOW, going(["a", []]));
    expect(list.items.map((i) => i.id)).toEqual(["a", "b", "c"]);
    expect(list.items[0].trailing).toBe("1d ago");
    // Below the nearest row above it that is still drawn.
    expect(
      withLeaving({ kind: "todo", items: list.items.slice(1) }, going(["a", ["b", "c"]])).items.map((i) => i.id),
    ).toEqual(["b", "c", "a"]);
    expect(
      withLeaving({ kind: "todo", items: list.items.slice(1, 2) }, going(["a", []], ["c", ["a", "b"]])).items.map(
        (i) => i.id,
      ),
    ).toEqual(["a", "b", "c"]);
  });

  const ids = (l: { items: { id: string }[] }) => l.items.map((i) => i.id);
  const todo = (...rest: string[]) => ({
    kind: "todo" as const,
    items: rest.map((id) => ({ id, title: id, meta: "", trailing: "" })),
  });

  it("two quick ticks then a read without both: B stays above C once A has left (anchored, not indexed)", () => {
    // Drawn [A, B, C]: A checked, then B (A still drawn above it).
    expect(ids(withLeaving(todo("C"), going(["A", []], ["B", ["A"]])))).toEqual(["A", "B", "C"]);
    // A's fade ends (onLeft): B, still fading, stays first.
    expect(ids(withLeaving(todo("C"), going(["B", ["A"]])))).toEqual(["B", "C"]);
  });

  it("three quick ticks keep their order, whichever have left", () => {
    const all = going(["A", []], ["B", ["A"]], ["C", ["A", "B"]]);
    expect(ids(withLeaving(todo("D"), all))).toEqual(["A", "B", "C", "D"]);
    expect(ids(withLeaving(todo("D"), going(["B", ["A"]], ["C", ["A", "B"]])))).toEqual(["B", "C", "D"]);
    expect(ids(withLeaving(todo("D"), going(["A", []], ["C", ["A", "B"]])))).toEqual(["A", "C", "D"]);
  });

  it("a missing anchor falls back to the nearest row above that is still drawn, else first", () => {
    // Drawn [X, Y, B, Z]: B checked; then Y is gone too: B goes below X.
    expect(ids(withLeaving(todo("X", "Z"), going(["B", ["X", "Y"]])))).toEqual(["X", "B", "Z"]);
    // Every row above it gone: first.
    expect(ids(withLeaving(todo("Z"), going(["B", ["X", "Y"]])))).toEqual(["B", "Z"]);
    // aboveOf: the ids drawn above a row, nearest last.
    expect(aboveOf(todo("X", "Y", "B", "Z"), "B")).toEqual(["X", "Y"]);
    expect(aboveOf(todo("X"), "B")).toEqual([]);
  });
});
