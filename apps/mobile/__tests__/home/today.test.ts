import type { CaptureCard } from "@storelah/shared/capture/queue-core";
import { CAPTURE_STAGES } from "@storelah/shared/domain/enums";
import { notificationOf } from "@storelah/shared/logs/notification";

import type { UpcomingRow } from "@storelah/shared/records/component-data";

import { cardStatus } from "@/features/capture/JobCardStack";
import {
  addedAgo,
  recentDue,
  glanceComponents,
  dayWord,
  entriesList,
  homeCards,
  homeCollection,
  homeDate,
  homeRecent,
  homeSurface,
  homeStage,
  recentList,
  todayList,
  todoCard,
  todoList,
  todoRule,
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
  it("lists the server's entries for today with their choices and amount", () => {
    const rows = [
      row("r1", { date: "2026-10-16", item: "Teh tarik", amount: 2, category: "food", payment: "cash" }),
      row("r3", { date: "2026-10-16", item: "Nasi lemak", amount: "8.5" }),
    ];
    const list = todayList(expenses, { rows, sum: 121 });
    expect(list.kind).toBe("log");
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
  });

  it("lists the latest entries for a table without a date field", () => {
    const col = { ...expenses, dateFieldKey: null, fields: expenses.fields.slice(1) } as unknown as Collection;
    const list = todayList(col, { rows: [row("r1", { item: "Teh tarik", amount: 2 })], sum: null });
    expect(list.kind).toBe("log");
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

describe("todoRule", () => {
  const card = (config: Record<string, unknown>) =>
    comp("next", "upcoming", { collection: "bills", dateField: "due", titleField: "payee", ...config });
  const bills = {
    ...tasks,
    key: "bills",
    fields: [
      field("payee", "text", 0),
      field("due", "date", 1),
      field("paid", "select", 2, {
        choices: [
          { value: "no", label: "Unpaid" },
          { value: "yes", label: "Paid" },
        ],
      }),
    ],
  } as unknown as Collection;

  it("reads what to write from the card and the table, whatever the field and its choices are called", () => {
    expect(todoRule(bills, card({ statusField: "paid", doneValue: "yes" }))).toEqual({
      field: "paid",
      value: "yes",
      label: "Paid",
    });
  });

  it("is none when the status is not a choice the table offers: the row keeps its plain circle", () => {
    expect(todoRule(bills, card({ statusField: "paid", doneValue: "done" }))).toBeNull();
    // The plain status field of `tasks` has no choices.
    expect(todoRule(tasks, card({ statusField: "status", doneValue: "done" }))).toBeNull();
  });
});

describe("todayList, raised past today", () => {
  const timed = {
    ...expenses,
    fields: [field("at", "datetime", 0), field("item", "text", 1)],
    dateFieldKey: "at",
  } as unknown as Collection;
  const older = { day: "2026-10-16", now: new Date("2026-10-16T02:00:00Z") };

  it("says the day of an entry from another day, and only the time of today's", () => {
    const list = todayList(
      timed,
      {
        rows: [
          row("a", { at: "2026-10-16T01:00:00Z", item: "Kopi" }),
          row("b", { at: "2026-10-15T13:10:00Z", item: "Roti" }),
          row("c", { at: "2026-10-09T04:00:00Z", item: "Mee" }),
        ],
      },
      older,
    );
    expect(list.items.map((i) => i.meta)).toEqual(["9:00 am", "Yesterday, 9:10 pm", "Fri, 9 Oct, 12:00 pm"]);
  });

  it("names a date-only entry's day alone", () => {
    const list = todayList(expenses, { rows: [row("d", { date: "2026-10-14", item: "Nasi lemak" })] }, older);
    expect(list.items[0].meta).toBe("Wed, 14 Oct");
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
  const due = (
    id: string,
    title: unknown,
    date: string,
    total: number,
    overdue = false,
    time: string | null = null,
    status = "todo",
  ): UpcomingRow => ({ id, title, date, time, status, overdue, total });

  it("lists the Upcoming card's rows in its order, each with how long is left or how long ago it was due", () => {
    const rows = [
      due("t3", "Renew road tax", "2026-10-14", 6, true),
      due("t2", "Pay TNB", "2026-10-16", 6, false, "07:00"),
      due("t5", "Water plants", "2026-10-16", 6),
      due("t4", "Call Ali", "2026-10-16", 6, false, "15:00"),
      due("t1", "Book dentist", "2026-10-18", 6),
      due("t6", "", "2026-10-30", 6, false, null, "done"),
    ];
    const list = todoList(tasks, card, rows, "2026-10-16T10:00");
    expect(list.kind).toBe("todo");
    expect(list.items.map((i) => [i.title, i.trailing, i.due, i.trailingLabel])).toEqual([
      ["Renew road tax", "2d ago", "late", "Overdue by 2 days"],
      ["Pay TNB", "3h ago", "late", "Overdue by 3 hours"],
      ["Water plants", "Today", "soon", "Due today"],
      ["Call Ali", "5h left", "soon", "Due in 5 hours"],
      ["Book dentist", "2d left", "later", "Due in 2 days"],
      // Done: no badge.
      ["Untitled", "", undefined, undefined],
    ]);
    expect(list.items.map((i) => !!i.late)).toEqual([true, true, false, false, false, false]);
  });
});

describe("homeDate", () => {
  it("spells the day as the sheet heads it: the weekday in full over the day and month", () => {
    expect(homeDate("2026-10-20")).toEqual({ weekday: "Tuesday", date: "20 October" });
    expect(homeDate("2026-01-05")).toEqual({ weekday: "Monday", date: "5 January" });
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

  it("says it is still saving while a routed entry is filled in, and saved only once it is", () => {
    const routed = card({ stage: "routed", stageDetail: { app: "Money", table: "Spend" } });
    expect(homeStage(routed)).toBe("Saving to Money");
    expect(homeStage({ ...routed, stage: "extracting" })).toBe("Filling in the details");
    expect(notificationOf({ status: "processing", appName: "Money", collectionId: "c1" }).status).toBe("Saving…");
    // Once the save lands the same card is filed with its result, and the row ticks.
    expect(homeStage({ ...routed, state: "filed", result: saved })).toBe("Saved to Spend");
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

describe("the Entries half of an app with layout.home.entries", () => {
  const fields = [
    field("date", "date", 0),
    field("item", "text", 1),
    field("amount", "currency", 2, { currency: "MYR" }),
    field("weight", "number", 3, { unit: "kg" }),
    field("minutes", "number", 4, { unit: "min" }),
    field("due", "date", 5),
  ];
  const col = { ...expenses, fields } as unknown as Collection;
  const list = (entries: Parameters<typeof entriesList>[1], rows: Parameters<typeof entriesList>[2]) =>
    entriesList(col, entries, rows, "2026-11-15").items;
  const row2 = (id: string, data: Record<string, unknown>, createdAt?: string) => ({
    id,
    seq: 1,
    source: "form",
    data,
    createdAt,
  });

  it("shows the title, the day alone and the value, with no category and no time", () => {
    const [today, yesterday, older] = list(
      { table: "expenses", title: "item", value: [{ field: "amount" }], day: "date" },
      [
        row2("a", { item: "Teh ais", amount: 5, date: "2026-11-15" }),
        row2("b", { item: "Chicken rice", amount: 6.7, date: "2026-11-14" }),
        row2("c", { item: "Grab home", amount: 18, date: "2026-11-13" }),
      ],
    );
    expect(today).toMatchObject({ id: "a", title: "Teh ais", meta: "Today", trailing: "RM\u00a05.00" });
    expect(yesterday).toMatchObject({ title: "Chicken rice", meta: "Yesterday", trailing: "RM\u00a06.70" });
    expect(older).toMatchObject({ meta: "Fri 13 Nov", trailing: "RM\u00a018.00" });
  });

  it("takes the first value that isn't empty, in its field's unit, and an empty one draws nothing", () => {
    const value = [{ field: "weight" }, { field: "minutes" }];
    const [bench, tread, none] = list({ table: "lifts", title: "item", value, day: "date" }, [
      row2("a", { item: "Bench press", weight: 80, date: "2026-11-13" }),
      row2("b", { item: "Treadmill", weight: "", minutes: 20, date: "2026-11-09" }),
      row2("c", { item: "Plank", date: "2026-11-09" }),
    ]);
    expect(bench.trailing).toBe("80 kg");
    expect(tread.trailing).toBe("20 min");
    expect(none.trailing).toBe("");
  });

  it("puts a value's words in front, drops the year from a date, and dates a row by when it was added", () => {
    const [road, car] = list(
      { table: "tasks", title: "item", value: [{ field: "due", prefix: "Due" }], day: "added" },
      [
        row2("a", { item: "Renew road tax", due: "2026-11-30" }, "2026-11-14T13:15:00Z"),
        row2("b", { item: "Book car service" }, "2026-11-13T12:02:00Z"),
      ],
    );
    expect(road).toMatchObject({ meta: "Yesterday", trailing: "Due 30 Nov" });
    expect(car).toMatchObject({ meta: "Fri 13 Nov", trailing: "" });
  });

  it("reads the table it names, and old apps go on deriving theirs", () => {
    const tasksTable = { ...expenses, key: "tasks" };
    const app = (config: unknown) => ({ config });
    const named = {
      app: app({ layout: { home: { entries: { table: "tasks", title: "t", value: [], day: "added" } } } }),
    };
    const bundle = { collections: [expenses, tasksTable], components: [] };
    expect(homeCollection({ ...bundle, ...named } as never, [])).toBe(tasksTable);
    expect(homeCollection({ ...bundle, app: app(null) } as never, [])).toBe(expenses);
  });

  it("words a day against the server's today", () => {
    expect(dayWord("2026-11-15", "2026-11-15")).toBe("Today");
    expect(dayWord("2026-11-14", "2026-11-15")).toBe("Yesterday");
    expect(dayWord("2026-10-31", "2026-11-15")).toBe("Sat 31 Oct");
    expect(dayWord(null, "2026-11-15")).toBe("");
  });
});

describe("which cards Home draws", () => {
  const blocks = (id: string, order: number) => comp(id, "blocks", { home: { order } });

  it("takes the ones a template places, of any type, by their order", () => {
    const list = [
      comp("table", "table"),
      blocks("b", 2),
      comp("w", "widget", { home: { order: 1 } }),
      comp("s", "summary_card"),
    ];
    expect(glanceComponents(list).map((c) => c.id)).toEqual(["w", "b"]);
  });

  it("asks for Home's cards alone only when nothing else on Home reads the batch", () => {
    const layout = {
      app: { config: { layout: { home: { entries: { table: "t", title: "a", value: [], day: "added" } } } } },
    };
    const placed = [blocks("b", 1)];
    expect(homeSurface(layout as never, placed)).toBe("home");
    // An old app's list reads the batch too, and one request answers both.
    expect(homeSurface({ app: { config: null } } as never, placed)).toBeUndefined();
    // The route sends only placed cards, so a card with no place needs the whole batch.
    expect(homeSurface(layout as never, [comp("s", "summary_card")])).toBeUndefined();
    expect(homeSurface(layout as never, [])).toBeUndefined();
  });
});

describe("an app's Home page, pushed from its poster (round 46b)", () => {
  const blocks = (id: string, order: number, figure?: string) =>
    comp(id, "blocks", { home: { order }, ...(figure ? { summary: { figure } } : {}) });
  const cards = [
    blocks("pay_month", 1, "$now.daysLeft"),
    blocks("today", 2, "$now.left"),
    blocks("daily", 3, "$now.limit"),
  ];
  const app = (card?: Record<string, unknown>) =>
    ({ app: { config: { layout: { home: { card } } } } }) as unknown as Pick<AppBundle, "app">;

  it("leaves out the card that says what the poster already does: Expenses' Today, RM 12 left today", () => {
    const bundle = { components: cards, ...app({ figure: "$now.left", caption: "left today" }) };
    expect(homeCards(bundle).map((c) => c.id)).toEqual(["pay_month", "daily"]);
    // The app's own Overview still has it: only Home's page drops it.
    expect(glanceComponents(cards).map((c) => c.id)).toEqual(["pay_month", "today", "daily"]);
    // What's left still says where it goes, so Home's read stays Home's alone.
    const entries = {
      app: { config: { layout: { home: { entries: { table: "t", title: "a", value: [], day: "d" } } } } },
    };
    expect(homeSurface(entries as never, homeCards(bundle))).toBe("home");
  });

  it("keeps every card of an app whose poster says something else, or has no figure of its own", () => {
    expect(homeCards({ components: cards, ...app({ figure: "$now.spentToday" }) })).toHaveLength(3);
    expect(homeCards({ components: cards, ...app(undefined) })).toHaveLength(3);
    expect(homeCards({ components: cards })).toHaveLength(3);
  });
});

describe("To-do's Recently added", () => {
  const now = Date.parse("2026-11-15T09:41:00+08:00");
  const list = (key: string) =>
    ({
      id: key,
      key,
      label: key,
      fields: [field("what", "text", 0), field("date", "date", 1), field("done", "boolean", 2)],
    }) as unknown as Collection;
  const row = (id: string, data: Record<string, unknown>, createdAt: string, seq = 1) => ({
    id,
    seq,
    source: "form",
    data,
    createdAt,
  });
  const recent = { heading: "Recently added", title: "what", due: "date", time: "time", done: "done" };

  it("says when a row was added relative to now, as every read-only time does (relativeTime)", () => {
    expect(addedAgo("2026-11-15T09:41:00+08:00", now)).toBe("Just now");
    expect(addedAgo("2026-11-15T09:40:00+08:00", now)).toBe("1 min ago");
    expect(addedAgo("2026-11-15T09:31:00+08:00", now)).toBe("10 min ago");
    expect(addedAgo("2026-11-15T08:40:00+08:00", now)).toBe("1 hour ago");
    expect(addedAgo("2026-11-14T21:15:00+08:00", now)).toBe("Yesterday, 9:15 pm");
    expect(addedAgo("2026-11-13T20:17:00+08:00", now)).toBe("Fri, 8:17 pm");
    expect(addedAgo("2026-11-05T09:30:00+08:00", now)).toBe("5 Nov, 9:30 am");
  });

  it("says when it's due against today, in the one due wording (round 93: no ordinal)", () => {
    expect(recentDue("2026-11-15", "2026-11-15")).toBe("Due today");
    expect(recentDue("2026-11-16", "2026-11-15")).toBe("Due tomorrow");
    expect(recentDue("2026-11-20", "2026-11-15")).toBe("Due 20 Nov");
    expect(recentDue("2026-11-01", "2026-11-15")).toBe("Overdue");
    // A done one is never overdue: its day past reads as its date (coordinator, round 93).
    expect(recentDue("2026-11-13", "2026-11-15", true)).toBe("Due 13 Nov");
    expect(recentDue("2026-11-15", "2026-11-15", true)).toBe("Due today");
  });

  it("lists both lists together, newest added first, each with its due day and time, and done ones marked", () => {
    const items = recentList(
      recent,
      [
        {
          col: list("work"),
          rows: [
            row("w1", { what: "Plan the week", date: "2026-11-15", time: "21:00" }, "2026-11-15T00:55:00.000Z"),
            row("w2", { what: "Swipe to snooze" }, "2026-11-15T01:31:00.000Z"),
          ],
        },
        {
          col: list("personal"),
          rows: [row("p1", { what: "Call Mum", date: "2026-11-16", done: true }, "2026-11-15T01:00:00.000Z")],
        },
      ],
      "2026-11-15",
      now,
    );
    expect(items.map((i) => [i.title, i.table, i.ago, i.due, i.time, i.done])).toEqual([
      ["Swipe to snooze", "work", "10 min ago", "", "", false],
      ["Call Mum", "personal", "41 min ago", "Due tomorrow", "", true],
      ["Plan the week", "work", "46 min ago", "Due today", "9 pm", false],
    ]);
  });

  it("reads an app's layout: its heading and lists, and nothing for an app without them", () => {
    const app = (config: unknown) => ({ app: { config } }) as unknown as Pick<AppBundle, "app">;
    expect(homeRecent(app({ layout: { lists: ["work", "personal"], home: { recent } } }))).toEqual({
      recent,
      lists: ["work", "personal"],
    });
    expect(homeRecent(app({ layout: { home: { recent } } }))).toBeNull();
    expect(homeRecent(app({ layout: { home: { entries: {} } } }))).toBeNull();
  });
});
