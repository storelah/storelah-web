import type { CaptureCard } from "@storelah/shared/capture/queue-core";
import { CAPTURE_STAGES } from "@storelah/shared/domain/enums";
import { notificationOf } from "@storelah/shared/logs/notification";

import type { UpcomingRow } from "@storelah/shared/records/component-data";

import { cardStatus } from "@/features/capture/JobCardStack";
import {
  glanceComponents,
  homeCollection,
  homeDate,
  ordinalDay,
  homeStage,
  todayList,
  todoCard,
  todoList,
} from "@/features/home/today";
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

  it("shows the headline figures an Overview opens on, up to three, then what pictures them (a tall glance)", () => {
    const nest = [
      comp("saved", "summary_card"),
      comp("fund", "goal"),
      comp("run", "streak"),
      comp("plans", "upcoming"),
      comp("weekly", "chart"),
    ];
    expect(glanceComponents(nest).map((c) => c.id)).toEqual(["saved", "fund", "run", "plans"]);
    // Gym: four figures in a row and nothing that pictures them: the first three.
    const gym = [
      comp("w", "summary_card"),
      comp("c", "summary_card"),
      comp("g", "goal"),
      comp("s", "streak"),
      comp("chips", "filter_chips"),
    ];
    expect(glanceComponents(gym).map((c) => c.id)).toEqual(["w", "c", "g"]);
  });

  it("falls back to a second figure, and shows nothing for an app with only big views", () => {
    expect(glanceComponents([comp("g", "goal"), comp("s", "streak")]).map((c) => c.id)).toEqual(["g", "s"]);
    expect(
      glanceComponents([comp("f", "summary_card"), comp("x", "chart"), comp("g", "goal")]).map((c) => c.id),
    ).toEqual(["f", "g"]);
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
  it("lists the server's entries for today with their choices and amount, headed by the server's day sum", () => {
    const rows = [
      row("r1", { date: "2026-10-16", item: "Teh tarik", amount: 2, category: "food", payment: "cash" }),
      row("r3", { date: "2026-10-16", item: "Nasi lemak", amount: "8.5" }),
    ];
    // The sum covers every entry of the day (todayEntries), not just the rows the card has room for.
    const list = todayList(expenses, { rows, sum: 121 });
    expect(list.kind).toBe("log");
    expect(list.label).toBe("Saved today");
    // Intl writes a no-break space after the currency.
    expect(list.total).toMatch(/^RM\s121\.00$/);
    expect(list.items.map((i) => i.title)).toEqual(["Teh tarik", "Nasi lemak"]);
    expect(list.items[0]).toMatchObject({ meta: "Food · Cash", trailing: expect.stringMatching(/^RM\s2\.00$/) });
  });

  it("adds the time for a date-and-time field, in the app's time zone", () => {
    const col = {
      ...expenses,
      dateFieldKey: "at",
      fields: [field("at", "datetime", 0), field("ml", "number", 1, { unit: "ml" })],
    } as unknown as Collection;
    const list = todayList(col, { rows: [row("w", { at: "2026-10-16T02:42:00Z", ml: 250 })], sum: 250 });
    // No words to name it by: the time is its name.
    expect(list.items[0]).toMatchObject({ title: "10:42 am", meta: "", trailing: "250 ml" });
    expect(list.total).toBe("250 ml");
  });

  it("is headed Latest saved with no total for a table without a date field", () => {
    const col = { ...expenses, dateFieldKey: null, fields: expenses.fields.slice(1) } as unknown as Collection;
    const list = todayList(col, { rows: [row("r1", { item: "Teh tarik", amount: 2 })], sum: null });
    expect(list).toMatchObject({ label: "Latest saved", total: null });
    expect(list.items.map((i) => i.title)).toEqual(["Teh tarik"]);
  });

  it("names a run by where it was, not its note, with the distance on the right", () => {
    const runs = {
      ...expenses,
      key: "runs",
      label: "Runs",
      fields: [
        field("date", "date", 0),
        field("distance", "number", 1, { unit: "km" }),
        field("where", "location", 2),
        field("note", "text", 3),
      ],
    } as unknown as Collection;
    const where = { label: "Titiwangsa Lake", lat: 3.1789, lng: 101.7036 };
    const list = todayList(runs, { rows: [row("r1", { distance: 5, where, note: "Not bad" })], sum: 5 });
    expect(list.items[0]).toMatchObject({ title: "Titiwangsa Lake", trailing: "5 km" });
    const noPlace = todayList(runs, { rows: [row("r2", { distance: 5, note: "Not bad" })], sum: 5 });
    expect(noPlace.items[0].title).toBe("Not bad");
  });

  it("puts an expense's place on its meta line", () => {
    const col = { ...expenses, fields: [...expenses.fields, field("where", "location", 5)] } as unknown as Collection;
    const list = todayList(col, {
      rows: [row("r1", { item: "Nasi lemak", amount: 12, category: "food", where: { label: "Village Park" } })],
      sum: 12,
    });
    expect(list.items[0]).toMatchObject({ title: "Nasi lemak", meta: "Food · Village Park" });
  });
});

describe("todoCard", () => {
  const upcoming = (id: string, config: Record<string, unknown>) =>
    comp(id, "upcoming", { collection: "tasks", dateField: "due", titleField: "task", ...config });

  it("finds the table's Upcoming card that marks entries done by a status", () => {
    const done = upcoming("next", { statusField: "status", doneValue: "done" });
    expect(todoCard(tasks, [comp("week", "summary_card", { collection: "tasks" }), done])?.id).toBe("next");
  });

  it("is none without a done status, or on another table", () => {
    expect(todoCard(tasks, [upcoming("bills", {})])).toBeNull();
    expect(todoCard(expenses, [upcoming("next", { statusField: "status", doneValue: "done" })])).toBeNull();
  });
});

describe("todoList", () => {
  const card = comp("next", "upcoming", {
    collection: "tasks",
    dateField: "due",
    titleField: "task",
    statusField: "status",
    doneValue: "done",
  });
  const due = (id: string, title: unknown, date: string, total: number, overdue = false): UpcomingRow => ({
    id,
    title,
    date,
    time: null,
    status: "todo",
    overdue,
    total,
  });

  it("lists the Upcoming card's rows in its order, each with how far away it is due", () => {
    const rows = [
      due("t3", "Renew road tax", "2026-10-14", 5, true),
      due("t4", "Call TNB", "2026-10-17", 5),
      due("t1", "Book dentist", "2026-10-18", 5),
      due("t6", "", "2026-10-30", 5),
    ];
    const list = todoList(tasks, card, rows, "2026-10-16");
    expect(list).toMatchObject({ kind: "todo", label: "To do" });
    expect(list.items.map((i) => [i.title, i.trailing, !!i.late])).toEqual([
      ["Renew road tax", "2d overdue", true],
      ["Call TNB", "Tomorrow", false],
      ["Book dentist", "Sun", false],
      ["Untitled", "in 14d", false],
    ]);
  });

  it("counts every open entry the card's window holds, not just the rows it returned", () => {
    expect(todoList(tasks, card, [due("t1", "Book dentist", "2026-10-18", 12)], "2026-10-16").total).toBe("12 open");
    expect(todoList(tasks, card, [], "2026-10-16").total).toBe("0 open");
  });
});

describe("homeDate", () => {
  it("spells the day as the sheet heads it: the weekday in full over the day and month", () => {
    expect(homeDate("2026-10-20")).toEqual({ weekday: "Tuesday", date: "20th October" });
    expect(homeDate("2026-01-05")).toEqual({ weekday: "Monday", date: "5th January" });
  });

  it("says the day of the month as it is spoken", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 30, 31].map(ordinalDay)).toEqual([
      "1st",
      "2nd",
      "3rd",
      "4th",
      "11th",
      "12th",
      "13th",
      "21st",
      "22nd",
      "23rd",
      "30th",
      "31st",
    ]);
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
  /** A capture saved into Money's Spend table, as the server returns it. */
  const saved = {
    capture: { status: "saved", entries: [{ item: "Teh tarik", amount: 2 }] },
    collection: { label: "Spend", appName: "Money", fields: [{ key: "item", type: "text" }] },
  } as unknown as CaptureCard["result"];

  it("says what the server is doing in the floating card's words", () => {
    expect(homeStage(card({ state: "sending" }))).toBe("Sending");
    expect(homeStage(card({ state: "sending", waiting: "offline" }))).toBe("Waiting for a connection");
    expect(homeStage(card({ stage: null }))).toBe("Saving…");
    expect(homeStage(card({ stage: "transcribing" }))).toBe("Working out what you said");
    expect(homeStage(card({ stage: "understanding" }))).toBe("Understanding what you want");
    expect(homeStage(card({ stage: "filing", stageDetail: { table: "Expenses" } }))).toBe("Choosing where to save");
    expect(homeStage(card({ stage: "saving", stageDetail: { table: "Expenses" } }))).toBe("Saving to Expenses");
  });

  it("says it is still saving while a routed entry is filled in, as its Notifications row does", () => {
    const routed = card({
      state: "filed",
      routed: true,
      stage: "routed",
      stageDetail: { app: "Money", table: "Spend" },
    });
    expect(homeStage(routed)).toBe("Saving…");
    expect(notificationOf({ status: "processing", appName: "Money", collectionId: "c1" }).status).toBe("Saving…");
    // Once the save lands the same card carries its result, and the row ticks.
    expect(homeStage({ ...routed, result: saved })).toBe("Saved to Money");
  });

  it("says how it ended, in the words its Notifications row uses", () => {
    expect(homeStage(card({ state: "failed" }))).toBe("Couldn't save");
    expect(homeStage(card({ state: "failed", held: true, needs: "choose" }))).toBe("Choose where to save");
    expect(homeStage(card({ state: "failed", needs: "details" }))).toBe("Add details");
    expect(homeStage(card({ state: "failed", discarded: true }))).toBe("Discarded");
    expect(homeStage(card({ state: "filed", result: saved }))).toBe("Saved to Spend");
  });

  it("reads the same as the floating card, whatever the step, but for an entry still being saved", () => {
    const cards = [
      card({ state: "sending", kind: "voice" }),
      card({ state: "sending", waiting: "limited" }),
      card({ state: "sending", waiting: "signed-out" }),
      ...CAPTURE_STAGES.map((stage) => card({ stage, stageDetail: { app: "Money", table: "Spend" } })),
      card({ stage: "deciding" }),
      card({ state: "filed", result: saved }),
      card({ state: "failed", error: "Over the limit." }),
      card({ state: "failed", needs: "details" }),
      card({ state: "failed", held: true, needs: "choose" }),
      card({ state: "failed", discarded: true }),
    ];
    for (const c of cards) expect(homeStage(c)).toBe(cardStatus(c));
  });
});
