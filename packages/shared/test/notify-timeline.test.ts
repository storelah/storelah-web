/**
 * Notifications as reminders (packages/shared/src/notify/timeline.ts, the board's v88 `notifications()`): Today is Home's
 * reminders card for card, a to-do under its own date; Coming up is the open to-dos and commitments of the next two
 * weeks; one group per date in order, month rows where the month changes, and words that never say "Today". Over Lim's
 * to-dos and Aina's money as the board has them on Sunday 15 November 2026.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import type { CommitmentRow } from "../src/money/values";
import {
  byApp,
  cardLabel,
  dayLabel,
  heatStep,
  monthLabel,
  orderCards,
  reminderCounts,
  reminderDays,
  TIMELINE_ALL,
  TIMELINE_EMPTY,
  timelineFilters,
  timelineGroups,
  todayCards,
  todoRight,
  upCards,
  type ReminderCard,
  type TimelineDate,
  type TimelineRow,
} from "../src/notify/timeline";
import { upNextItems, type UpNextLine, type UpNextMoney } from "../src/notify/up-next";
import type { TodayValues } from "../src/money/values";

const TODAY = "2026-11-15";
const APPS = [
  { slug: "todo", name: "To-do", templateSlug: "todo" },
  { slug: "finance", name: "Expenses", templateSlug: "expenses" },
];

const line = (id: string, over: Partial<UpNextLine> = {}): UpNextLine => ({
  id: `app-todo:today:${id}`,
  appSlug: "todo",
  appName: "To-do",
  kind: "today",
  when: "8 pm",
  late: false,
  subject: id,
  detail: "Work",
  recordId: id,
  collectionId: "c-work",
  doneField: "done",
  ...over,
});
const tick = (id: string) => ({ recordId: id, collectionId: "c-work", field: "done" });
const row = (id: string, date: string | null, time: string | null = null, note: string | null = null): TimelineRow => ({
  id,
  date,
  time,
  title: id,
  note,
  tick: tick(id),
});
const values = (over: Partial<TodayValues>): TodayValues =>
  ({ limit: 2_100, spentToday: 0, onTrack: true, overPlan: 0, ...over }) as TodayValues;
const money = (now: TodayValues): UpNextMoney => ({ appSlug: "finance", appName: "Expenses", now });

// Lim's Sunday: one overdue from Friday, two at 8 pm and one at 9, one with no time; Aina 108 over plan.
const LINES: UpNextLine[] = [
  line("fix-login", { id: "app-todo:overdue:fix-login", kind: "overdue", when: "13 Nov", late: true }),
  line("plan-week", { when: "9 pm" }),
  line("pricing-deck"),
  line("call-mum"),
  line("groceries", { when: "Today" }),
];
const ROWS: TimelineRow[] = [
  row("fix-login", "2026-11-13", null, "Crashes on Android 14 when signing in with Google"),
  row("groceries", "2026-11-15"),
  row("plan-week", "2026-11-15", "21:00"),
  row("pricing-deck", "2026-11-15", "20:00"),
  row("call-mum", "2026-11-15", "20:00"),
  row("standup", "2026-11-16", "10:00"),
  row("parcel", "2026-11-16"),
  row("design-review", "2026-11-16", "14:00", "Bring the v88 board"),
  row("dentist", "2026-11-19", "15:00"),
  row("edge", "2026-11-29"),
  row("far", "2026-11-30"),
  row("undated", null),
];
const items = () => upNextItems(LINES, [money(values({ onTrack: false, overPlan: 10_800, limit: 1_500 }))]);

const dates = (xs: ReturnType<typeof timelineGroups>) => xs.filter((x): x is TimelineDate => x.kind === "date");

describe("Today", () => {
  test("is Home's reminders card for card: same count, same keys", () => {
    const cards = todayCards(items(), ROWS, TODAY, APPS);
    assert.equal(cards.length, items().length);
    assert.deepEqual(
      cards.map((c) => c.key),
      items().map((x) => x.key),
    );
  });

  test("an overdue to-do stands under its own date, before today's; the rest under today", () => {
    const groups = dates(timelineGroups(todayCards(items(), ROWS, TODAY, APPS), { today: TODAY, tab: "today" }));
    assert.deepEqual(
      groups.map((g) => [g.weekday, g.num, g.focus]),
      [
        ["Fri", 13, false],
        ["Sun", 15, true],
      ],
    );
    assert.deepEqual(
      groups[0].cards.map((c) => c.title),
      ["fix-login"],
    );
    assert.equal(groups[0].cards[0].note, "Crashes on Android 14 when signing in with Google");
  });

  test("in a date: late first, then status items, then timed by time, then untimed", () => {
    const sun = dates(timelineGroups(todayCards(items(), ROWS, TODAY, APPS), { today: TODAY, tab: "today" }))[1];
    assert.deepEqual(
      sun.cards.map((c) => [c.title, c.right]),
      [
        ["Over plan so far", "RM 108"],
        ["pricing-deck", "8 pm"],
        ["call-mum", "8 pm"],
        ["plan-week", "9 pm"],
        ["groceries", ""],
      ],
    );
    const mixed: ReminderCard[] = [
      { ...card("a"), time: "09:00" },
      { ...card("b") },
      { ...card("c"), status: true },
      { ...card("d"), late: true },
    ];
    assert.deepEqual(
      orderCards(mixed, "today").map((c) => c.key),
      ["d", "c", "a", "b"],
    );
  });

  test("a to-do's words: Overdue when late, else its time, else nothing; its note only if it has one", () => {
    const cards = todayCards(items(), ROWS, TODAY, APPS);
    const late = cards.find((c) => c.title === "fix-login");
    assert.equal(late?.right, "Overdue");
    assert.equal(late?.late, true);
    assert.equal(late?.kind, "todo");
    assert.equal(late?.templateSlug, "todo");
    assert.equal(cards.find((c) => c.title === "groceries")?.note, null);
    assert.equal(todoRight({ late: false, time: "20:00" }), "8 pm");
    assert.equal(todoRight({ late: false, time: "10:30" }), "10:30 am");
    assert.equal(todoRight({ late: false, time: null }), "");
    assert.equal(todoRight({ late: true, time: "20:00" }), "Overdue");
  });

  test("a money app's figures are status cards with the row's words; past the limit its right end is late", () => {
    const over = todayCards(
      upNextItems([], [money(values({ limit: 1_800, spentToday: 3_000, onTrack: true }))]),
      [],
      TODAY,
      APPS,
    );
    assert.deepEqual(
      over.map((c) => [c.kind, c.title, c.right, c.late, c.status, c.templateSlug]),
      [["money", "Over today's limit", "RM 12", true, true, "expenses"]],
    );
    const near = todayCards(
      upNextItems([], [money(values({ limit: 2_000, spentToday: 1_600, onTrack: true }))]),
      [],
      TODAY,
    );
    assert.deepEqual(
      near.map((c) => [c.title, c.right, c.late, c.status]),
      [["Close to today's limit", "RM 4 left", false, true]],
    );
  });

  test("a commitment leaving today stands under today with its name and amount, not a status", () => {
    const leaving = line("rent", {
      id: "app-exp:leaving:rent",
      appSlug: "finance",
      appName: "Expenses",
      subject: "Netflix RM 55",
      detail: "Leaves today",
      when: "Today",
      recordId: null,
      collectionId: null,
      doneField: null,
    });
    const [c] = todayCards(upNextItems([leaving]), [], TODAY, APPS);
    assert.deepEqual(
      [c.kind, c.day, c.title, c.right, c.status, c.tick],
      ["commitment", TODAY, "Netflix leaves today", "RM 55", false, null],
    );
  });

  test("tomorrow's to-do, which Home shows when today holds none, stands under its own date", () => {
    const tomorrow = line("standup", { kind: "tomorrow", when: "Tomorrow, 10 am" });
    const [c] = todayCards(upNextItems([tomorrow]), ROWS, TODAY, APPS);
    assert.deepEqual([c.day, c.right], ["2026-11-16", "10 am"]);
    const [g] = timelineGroups([c], { today: TODAY, tab: "today" }).filter((x) => x.kind === "date");
    assert.deepEqual([g.kind === "date" && g.label, g.kind === "date" && g.focus], ["Tomorrow", false]);
  });

  test("a to-do with no row read stands under today", () => {
    const [c] = todayCards(upNextItems([line("lost")]), [], TODAY, APPS);
    assert.equal(c.day, TODAY);
    assert.equal(c.right, "");
  });
});

describe("Coming up", () => {
  const COMMITMENTS: CommitmentRow[] = [
    { id: "netflix", what: "Netflix", amount: 5_500, day: 20, from: "2026-01-01", until: null },
    { id: "rent", what: "Rent", amount: 75_000, day: 1, from: "2026-01-01", until: null },
    { id: "gym", what: "Gym", amount: 12_000, day: 18, from: "2026-01-01", until: "2026-10-31" },
  ];
  const up = () =>
    upCards(
      [{ appSlug: "todo", appName: "To-do", rows: ROWS }],
      [{ appSlug: "finance", appName: "Expenses", commitments: COMMITMENTS }],
      TODAY,
      APPS,
    );

  test("every open to-do after today up to two weeks on, and the commitments leaving in those days", () => {
    const cards = up();
    assert.deepEqual(
      cards.map((c) => [c.day, c.title]).sort(),
      [
        ["2026-11-16", "design-review"],
        ["2026-11-16", "parcel"],
        ["2026-11-16", "standup"],
        ["2026-11-19", "dentist"],
        ["2026-11-20", "Netflix"],
        ["2026-11-29", "edge"],
      ].sort(),
    );
    const netflix = cards.find((c) => c.title === "Netflix");
    assert.deepEqual(
      [netflix?.kind, netflix?.right, netflix?.time, netflix?.note, netflix?.tick],
      ["commitment", "RM 55", null, null, null],
    );
    // Its row, which its preview reads; nothing else carries one.
    assert.equal(netflix?.commitment, "netflix");
    assert.ok(cards.filter((c) => c.kind !== "commitment").every((c) => c.commitment === null));
  });

  test("a commitment's amount is written in its app's currency, ringgit when the app has none", () => {
    const right = (currency?: string) =>
      upCards([], [{ appSlug: "finance", appName: "Expenses", commitments: COMMITMENTS, currency }], TODAY, APPS).find(
        (c) => c.title === "Netflix",
      )?.right;
    assert.equal(right("SGD"), "S$55");
    assert.equal(right("MYR"), "RM 55");
    assert.equal(right(), "RM 55");
  });

  test("dates ascending; in a date, timed first by time, then untimed", () => {
    const groups = dates(timelineGroups(up(), { today: TODAY, tab: "up" }));
    assert.deepEqual(
      groups.map((g) => g.day),
      ["2026-11-16", "2026-11-19", "2026-11-20", "2026-11-29"],
    );
    assert.deepEqual(
      groups[0].cards.map((c) => [c.title, c.right, c.note]),
      [
        ["standup", "10 am", null],
        ["design-review", "2 pm", "Bring the v88 board"],
        ["parcel", "", null],
      ],
    );
    assert.ok(groups.every((g) => !g.focus));
  });

  test("a picked later day with nothing on it gets its group with no cards, in the focus", () => {
    const groups = dates(timelineGroups(up(), { today: TODAY, tab: "up", picked: "2026-11-22" }));
    const picked = groups.find((g) => g.day === "2026-11-22");
    assert.deepEqual([picked?.cards.length, picked?.focus, picked?.weekday], [0, true, "Sun"]);
    assert.deepEqual(
      groups.filter((g) => g.focus).map((g) => g.day),
      ["2026-11-22"],
    );
    // A picked day with cards is the one in focus; today is never picked onto Coming up.
    const on = dates(timelineGroups(up(), { today: TODAY, tab: "up", picked: "2026-11-19" }));
    assert.deepEqual(
      on.filter((g) => g.focus).map((g) => g.day),
      ["2026-11-19"],
    );
    assert.equal(dates(timelineGroups(up(), { today: TODAY, tab: "up", picked: TODAY })).length, 4);
  });
});

describe("a note on a card (round 97)", () => {
  test("is one line of plain words, its marks and bullets gone", () => {
    const rows = [
      row("offsite", "2026-11-17", null, "- Book the venue\n- Lunch for **12 people**\n- Share the *Offsite plan*"),
    ];
    const [card] = upCards([{ appSlug: "todo", appName: "To-do", rows }], [], TODAY);
    assert.equal(card!.note, "Book the venue · Lunch for 12 people · Share the Offsite plan");
    assert.equal(
      cardLabel(card!, TODAY).endsWith("offsite, Book the venue · Lunch for 12 people · Share the Offsite plan"),
      true,
    );
  });

  test("a note of marks alone is none", () => {
    const [card] = upCards(
      [{ appSlug: "todo", appName: "To-do", rows: [row("x", "2026-11-17", null, "- ")] }],
      [],
      TODAY,
    );
    assert.equal(card!.note, null);
  });
});

describe("month rows and words", () => {
  test("a month row where a date's month differs from the date before, the first against today's month", () => {
    const cards = [card("a", "2026-11-30"), card("b", "2026-12-01"), card("c", "2027-01-02")];
    const xs = timelineGroups(cards, { today: "2026-11-29", tab: "up" });
    assert.deepEqual(
      xs.map((x) => (x.kind === "month" ? x.label : x.day)),
      ["2026-11-30", "December", "2026-12-01", "January 2027", "2027-01-02"],
    );
    const first = timelineGroups([card("a", "2026-12-03")], { today: "2026-11-29", tab: "up" });
    assert.equal(first[0].kind, "month");
    // An overdue date from last month: its month, then this month's before today's date.
    const back = timelineGroups([card("x", "2026-10-30"), card("y", "2026-11-02")], {
      today: "2026-11-02",
      tab: "today",
    });
    assert.deepEqual(
      back.map((x) => (x.kind === "month" ? x.label : x.day)),
      ["October", "2026-10-30", "November", "2026-11-02"],
    );
    assert.equal(monthLabel("2027-03-01", TODAY), "March 2027");
  });

  test("day labels say Yesterday, Tomorrow, else the weekday and date; never Today", () => {
    assert.equal(dayLabel("2026-11-14", TODAY), "Yesterday");
    assert.equal(dayLabel("2026-11-16", TODAY), "Tomorrow");
    assert.equal(dayLabel("2026-11-17", TODAY), "Tue 17 Nov");
    assert.equal(dayLabel(TODAY, TODAY), "Sun 15 Nov");
    const all = [
      ...timelineGroups(todayCards(items(), ROWS, TODAY, APPS), { today: TODAY, tab: "today" }),
      ...timelineGroups(upCards([{ appSlug: "todo", appName: "To-do", rows: ROWS }], [], TODAY), {
        today: TODAY,
        tab: "up",
      }),
    ];
    const words = all.flatMap((x) =>
      x.kind === "month" ? [x.label] : [x.label, x.weekday, ...x.cards.flatMap((c) => [c.right, cardLabel(c, TODAY)])],
    );
    assert.ok(
      words.every((w) => !/\btoday\b/i.test(w)),
      words.find((w) => /\btoday\b/i.test(w)),
    );
  });

  test("a card's spoken label: app, day, right, title, note", () => {
    const late = todayCards(items(), ROWS, TODAY, APPS).find((c) => c.title === "fix-login") as ReminderCard;
    assert.equal(
      cardLabel(late, TODAY),
      "To-do, Fri 13 Nov, Overdue, fix-login, Crashes on Android 14 when signing in with Google",
    );
  });

  test("Pick a day's dots: Today's cards on today, Coming up's on their own days", () => {
    const t = todayCards(items(), ROWS, TODAY, APPS);
    const u = upCards([{ appSlug: "todo", appName: "To-do", rows: ROWS }], [], TODAY);
    assert.deepEqual(reminderDays(t, u, TODAY), [TODAY, "2026-11-16", "2026-11-19", "2026-11-29"]);
    assert.deepEqual(reminderDays([], [], TODAY), []);
  });

  // Round 97 (founder: "heatmap or activities. light blue to darker light blue"): Pick a day tints each day by how many.
  test("Pick a day's heatmap: how many reminders each day holds, today's cards all on today", () => {
    const t = todayCards(items(), ROWS, TODAY, APPS);
    const u = upCards([{ appSlug: "todo", appName: "To-do", rows: ROWS }], [], TODAY);
    const counts = reminderCounts(t, u, TODAY);
    // Every Today card, the overdue ones included, is counted on today; Coming up's on their own days.
    assert.equal(counts[TODAY], t.length);
    for (const day of new Set(u.map((c) => c.day)))
      assert.equal(counts[day], u.filter((c) => c.day === day).length, day);
    assert.equal(
      Object.values(counts).reduce((a, b) => a + b, 0),
      t.length + u.length,
    );
    // The same days the dots had, and nothing for a day with none.
    assert.deepEqual(Object.keys(counts).sort(), reminderDays(t, u, TODAY));
    assert.equal(counts["2026-11-17"], undefined);
    assert.deepEqual(reminderCounts([], [], TODAY), {});
  });

  test("a day's count is one of four steps, four or more the deepest; none is no step", () => {
    const card = (day: string) => ({ day }) as ReminderCard;
    const counts = reminderCounts(
      [card("2026-11-13"), card(TODAY)],
      [
        "2026-11-16",
        "2026-11-16",
        "2026-11-16",
        "2026-11-20",
        "2026-11-20",
        "2026-11-20",
        "2026-11-20",
        "2026-11-20",
      ].map(card),
      TODAY,
    );
    assert.deepEqual(counts, { [TODAY]: 2, "2026-11-16": 3, "2026-11-20": 5 });
    assert.deepEqual([undefined, 0, 1, 2, 3, 4, 5, 12].map(heatStep), [0, 0, 1, 2, 3, 4, 4, 4]);
  });
});

// Board v103 (rounds 76, 77, 75b): the app filter under the switch, a view filter only, and the empty states' words.
describe("the app filter and the empty words", () => {
  const apps = [
    { slug: "finance", name: "Expenses", config: { engine: { tables: {} } } },
    { slug: "todo", name: "To-do", config: { notify: { rules: [{ kind: "due" }] } } },
    { slug: "gym", name: "Gym", config: {} },
    { slug: "notes", name: "Notes", config: { notify: { rules: [] } } },
  ];

  test("All, then each app that sends reminders, in the order given; never a fixed list", () => {
    assert.deepEqual(timelineFilters(apps), [
      { value: TIMELINE_ALL, label: "All" },
      { value: "finance", label: "Expenses" },
      { value: "todo", label: "To-do" },
    ]);
    assert.deepEqual(timelineFilters([]), [{ value: TIMELINE_ALL, label: "All" }]);
  });

  test("keeps the picked app's cards; All, or an app no longer offered, keeps every card", () => {
    const offered = timelineFilters(apps);
    const cards = [card("a"), { ...card("b"), appSlug: "finance", appName: "Expenses" }, card("c")];
    assert.deepEqual(
      byApp(cards, "todo", offered).map((c) => c.key),
      ["a", "c"],
    );
    assert.deepEqual(
      byApp(cards, "finance", offered).map((c) => c.key),
      ["b"],
    );
    assert.deepEqual(
      byApp(cards, TIMELINE_ALL, offered).map((c) => c.key),
      ["a", "b", "c"],
    );
    assert.deepEqual(
      byApp(cards, "gone", offered).map((c) => c.key),
      ["a", "b", "c"],
    );
  });

  test("says what's empty in the board's words", () => {
    assert.deepEqual(TIMELINE_EMPTY, { today: "No reminders today", up: "No reminders coming up" });
  });
});

function card(key: string, day = TODAY): ReminderCard {
  return {
    key,
    appSlug: "todo",
    appName: "To-do",
    templateSlug: "todo",
    day,
    time: null,
    title: key,
    right: "",
    late: false,
    status: false,
    note: null,
    tick: null,
    commitment: null,
    kind: "todo",
  };
}
