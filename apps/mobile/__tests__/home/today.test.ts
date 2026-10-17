import type { CaptureCard } from "@storelah/shared/capture/queue-core";

import { glanceComponents, homeCollection, homeDate, homeStage, todayList } from "@/features/home/today";
import type { AppBundle } from "@/lib/api/queries/apps";

type Comp = AppBundle["components"][number];
type Collection = AppBundle["collections"][number];

const comp = (id: string, type: string, config: Record<string, unknown> = {}): Comp =>
  ({ id, type, version: 1, title: id, config, position: 0 }) as unknown as Comp;

const field = (key: string, type: string, position: number, options: Record<string, unknown> = {}) => ({
  id: key,
  key,
  label: key,
  type,
  options,
  required: false,
  description: "",
  position,
});

const expenses = {
  id: "c-exp",
  appId: "a",
  key: "expenses",
  label: "Expenses",
  description: "",
  dateFieldKey: "date",
  position: 0,
  createdAt: "2026-10-01T00:00:00Z",
  fields: [
    field("date", "date", 0),
    field("item", "text", 1),
    field("amount", "currency", 2, { currency: "MYR" }),
    field("category", "select", 3, { choices: [{ value: "food", label: "Food" }] }),
    field("payment", "select", 4, { choices: [{ value: "cash", label: "Cash" }] }),
  ],
} as unknown as Collection;

const tasks = {
  ...expenses,
  id: "c-tasks",
  key: "tasks",
  dateFieldKey: null,
  fields: [field("task", "text", 0), field("due", "date", 1), field("status", "select", 2)],
} as unknown as Collection;

const row = (id: string, data: Record<string, unknown>) => ({ id, seq: 0, data, source: "form" });

describe("glanceComponents", () => {
  it("takes the first figure, then the first card that pictures the data (Money)", () => {
    const money = [
      comp("spent", "summary_card", { collection: "expenses" }),
      comp("budget", "burndown", { collection: "expenses" }),
      comp("limit", "goal"),
      comp("chips", "filter_chips"),
    ];
    expect(glanceComponents(money).map((c) => c.id)).toEqual(["spent", "budget"]);
  });

  it("puts the figure first even when the app lists it later (To-dos), and skips boards and forms", () => {
    const todos = [
      comp("next", "upcoming", { collection: "tasks" }),
      comp("board", "kanban"),
      comp("week", "summary_card", { collection: "tasks" }),
      comp("add", "form"),
    ];
    expect(glanceComponents(todos).map((c) => c.id)).toEqual(["week", "next"]);
  });

  it("falls back to a second figure, and shows nothing for an app with only big views", () => {
    expect(glanceComponents([comp("g", "goal"), comp("s", "streak")]).map((c) => c.id)).toEqual(["g", "s"]);
    expect(glanceComponents([comp("t", "table"), comp("k", "kanban"), comp("c", "chart")])).toEqual([]);
  });
});

describe("homeCollection", () => {
  it("reads the table the sheet's first card is about, else the app's first", () => {
    const bundle = { collections: [tasks, expenses], components: [] };
    expect(homeCollection(bundle, [comp("s", "summary_card", { collection: "expenses" })])?.key).toBe("expenses");
    expect(homeCollection(bundle, [])?.key).toBe("tasks");
  });
});

describe("todayList", () => {
  it("lists today's entries with their choices and amount, headed by the day's sum", () => {
    const rows = [
      row("r1", { date: "2026-10-16", item: "Teh tarik", amount: 2, category: "food", payment: "cash" }),
      row("r2", { date: "2026-10-15", item: "Yesterday", amount: 50 }),
      row("r3", { date: "2026-10-16", item: "Nasi lemak", amount: "8.5" }),
    ];
    const list = todayList(expenses, [], rows, "2026-10-16");
    expect(list.kind).toBe("log");
    expect(list.label).toBe("Today");
    // Intl writes a no-break space after the currency.
    expect(list.total).toMatch(/^RM\s10\.50$/);
    expect(list.items.map((i) => i.title)).toEqual(["Teh tarik", "Nasi lemak"]);
    expect(list.items[0]).toMatchObject({ meta: "Food · Cash", trailing: expect.stringMatching(/^RM\s2\.00$/) });
  });

  it("adds the time for a date-and-time field, in the app's time zone", () => {
    const col = {
      ...expenses,
      dateFieldKey: "at",
      fields: [field("at", "datetime", 0), field("ml", "number", 1, { unit: "ml" })],
    } as unknown as Collection;
    const list = todayList(col, [], [row("w", { at: "2026-10-16T02:42:00Z", ml: 250 })], "2026-10-16");
    // No words to name it by: the time is its name.
    expect(list.items[0]).toMatchObject({ title: "10:42 am", meta: "", trailing: "250 ml" });
    expect(list.total).toBe("250 ml");
  });

  it("lists a to-do table's open tasks, soonest first, with how far away each is due", () => {
    const upcoming = comp("next", "upcoming", {
      collection: "tasks",
      dateField: "due",
      titleField: "task",
      statusField: "status",
      doneValue: "done",
    });
    const rows = [
      row("t1", { task: "Book dentist", due: "2026-10-18", status: "todo" }),
      row("t2", { task: "Done already", due: "2026-10-10", status: "done" }),
      row("t3", { task: "Renew road tax", due: "2026-10-14", status: "todo" }),
      row("t4", { task: "Call TNB", due: "2026-10-17", status: "doing" }),
      row("t5", { task: "Someday", status: "todo" }),
    ];
    const list = todayList(tasks, [upcoming], rows, "2026-10-16");
    expect(list).toMatchObject({ kind: "todo", label: "To do", total: "4 open" });
    expect(list.items.map((i) => [i.title, i.trailing, !!i.late])).toEqual([
      ["Renew road tax", "2d overdue", true],
      ["Call TNB", "Tomorrow", false],
      ["Book dentist", "Sun", false],
      ["Someday", "", false],
    ]);
  });

  it("leaves out unfinished entries older than the Upcoming card's overdueDays, as the card does", () => {
    const doses = comp("still", "upcoming", {
      collection: "tasks",
      dateField: "due",
      titleField: "task",
      statusField: "status",
      doneValue: "done",
      overdueDays: 1,
    });
    const rows = [
      row("m1", { task: "Missed last week", due: "2026-10-09", status: "missed" }),
      row("m2", { task: "Yesterday's", due: "2026-10-15", status: "due" }),
      row("m3", { task: "Today's", due: "2026-10-16", status: "due" }),
    ];
    const list = todayList(tasks, [doses], rows, "2026-10-16");
    expect(list.total).toBe("2 open");
    expect(list.items.map((i) => i.title)).toEqual(["Yesterday's", "Today's"]);
    // Without overdueDays, the card's default (30 days) holds.
    const loose = { ...doses, config: { ...doses.config, overdueDays: undefined } } as Comp;
    expect(todayList(tasks, [loose], rows, "2026-10-16").total).toBe("3 open");
  });

  it("reads a datetime due field's day in the app's time zone", () => {
    const appts = {
      ...tasks,
      fields: [field("task", "text", 0), field("due", "datetime", 1), field("status", "select", 2)],
    };
    const upcoming = comp("next", "upcoming", {
      collection: "tasks",
      dateField: "due",
      titleField: "task",
      statusField: "status",
      doneValue: "done",
    });
    // 07:00 on the 17th in Kuala Lumpur is the 16th in UTC.
    const rows = [row("a1", { task: "Dentist", due: "2026-10-16T23:00:00Z", status: "todo" })];
    const list = todayList(appts as Collection, [upcoming], rows, "2026-10-17");
    expect(list.items[0]).toMatchObject({ title: "Dentist", trailing: "Today", late: false });
  });
});

describe("homeDate", () => {
  it("spells the day as the sheet shows it", () => {
    expect(homeDate("2026-10-16")).toEqual({ weekday: "Fri", month: "October", day: "16" });
    expect(homeDate("2026-01-05")).toEqual({ weekday: "Mon", month: "January", day: "5" });
  });
});

describe("homeStage", () => {
  const card = (over: Partial<CaptureCard>): CaptureCard => ({
    key: "k",
    kind: "text",
    heard: "teh tarik ringgit two",
    state: "thinking",
    createdAt: 0,
    ...over,
  });

  it("says what the server is doing in a word or two", () => {
    expect(homeStage(card({ state: "sending" }))).toBe("Sending");
    expect(homeStage(card({ state: "sending", waiting: "offline" }))).toBe("Waiting for a connection");
    expect(homeStage(card({ stage: null }))).toBe("Thinking");
    expect(homeStage(card({ stage: "transcribing" }))).toBe("Thinking");
    expect(homeStage(card({ stage: "understanding" }))).toBe("Choosing app");
    expect(homeStage(card({ stage: "filing", stageDetail: { table: "Expenses" } }))).toBe("Choosing app");
    expect(homeStage(card({ stage: "saving" }))).toBe("Saving");
  });

  it("says how it ended", () => {
    expect(homeStage(card({ state: "failed" }))).toBe("Not saved");
    expect(homeStage(card({ state: "filed", routed: true, stageDetail: { app: "Money" } }))).toBe("Saved to Money");
  });
});
