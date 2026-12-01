/**
 * Home's Up next (packages/shared/src/notify/up-next.ts, `poc.html` v70 dfItems): its order over Home's lines and the
 * money engine's figures, its words, what a reminder hides, and To-do's nearest day. Over Lim's to-dos and Aina's money
 * as the prototype has them on Sunday 15 November.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { aina, rm, TODAY } from "../src/templates/expenses-sample";
import { today, type TodayValues } from "../src/money/values";
import {
  ALL_CAUGHT_UP,
  dayWords,
  doneAction,
  groupByApp,
  lineBadge,
  lineCounts,
  lineMeta,
  messagesTitle,
  REMINDERS_NONE,
  remindersWords,
  unclearedItems,
  upNextCounts,
  inAppOrder,
  lineRow,
  liveHidden,
  moneyItems,
  nearestDay,
  nextReturn,
  remindWords,
  REMIND_CHOICES,
  shownItems,
  upNextItems,
  type UpNextLine,
} from "../src/notify/up-next";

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
const overdue = (id: string, when = "13 Nov") =>
  line(id, { id: `app-todo:overdue:${id}`, kind: "overdue", when, late: true });
const leaving = line("rent", {
  id: "app-exp:leaving:rent",
  appSlug: "finance",
  appName: "Expenses",
  subject: "Rent RM 750",
  detail: "Leaves today",
  when: "Today",
  collectionId: null,
  doneField: null,
});
const crossed = line("over", {
  id: "app-exp:over_today",
  appSlug: "finance",
  appName: "Expenses",
  kind: "crossed",
  when: "Today",
  subject: "Over today's limit",
  recordId: null,
  collectionId: null,
  doneField: null,
});
const money = (now: TodayValues) => ({ appSlug: "finance", appName: "Expenses", now });
const values = (over: Partial<TodayValues> = {}): TodayValues => ({ ...today(aina()), ...over });

describe("Up next's order", () => {
  test("overdue first, then the money app's day and plan, then today's to-dos, then a commitment leaving today", () => {
    const items = upNextItems(
      [overdue("Fix the login bug on Android"), line("Review the pricing deck"), leaving, crossed],
      [money(values())],
    );
    assert.deepEqual(
      items.map((x) => [x.appName, x.title, x.badge, x.late]),
      [
        ["To-do", "Fix the login bug on Android", "Overdue since 13 Nov", true],
        ["Expenses", "RM 108 over plan so far", "Now RM 21.95 a day", false],
        ["To-do", "Review the pricing deck", "Today, 8 pm", false],
        ["Expenses", "Rent RM 750", "Leaves today", false],
      ],
    );
  });

  test("tomorrow's to-dos only once today holds nothing: no to-do due today and no commitment leaving today", () => {
    const tomorrow = line("Plan the week", { id: "app-todo:tomorrow:plan", kind: "tomorrow", when: "Tomorrow" });
    assert.deepEqual(
      upNextItems([tomorrow, leaving]).map((x) => x.title),
      ["Rent RM 750"],
    );
    assert.deepEqual(
      upNextItems([overdue("Fix the login bug on Android"), tomorrow]).map((x) => [x.title, x.badge]),
      [
        ["Fix the login bug on Android", "Overdue since 13 Nov"],
        ["Plan the week", "Due tomorrow"],
      ],
    );
  });

  test("a threshold's line is left out: the money app's figures say it", () => {
    const items = upNextItems([crossed], []);
    assert.deepEqual(items, []);
  });

  test("only a line with its row, its table and its yes or no is something to tick", () => {
    const [todo, rent] = upNextItems([line("Call Mum"), leaving]);
    assert.deepEqual(todo.tick, { recordId: "Call Mum", collectionId: "c-work", field: "done" });
    assert.equal(rent.tick, null);
  });

  test("keys stay the same from read to read, whichever rule holds a to-do", () => {
    const [a] = upNextItems([line("Call Mum")]);
    const [b] = upNextItems([overdue("Call Mum")]);
    assert.equal(a.key, "todo:Call Mum");
    assert.equal(b.key, a.key);
  });

  test("each item once", () => {
    const items = upNextItems([line("Call Mum"), line("Call Mum", { id: "dupe" })]);
    assert.equal(items.length, 1);
  });
});

describe("Up next's words", () => {
  test("a to-do says when it's due", () => {
    assert.equal(
      lineBadge({ kind: "overdue", when: "13 Nov", detail: "Work", doneField: "done" }),
      "Overdue since 13 Nov",
    );
    assert.equal(lineBadge({ kind: "today", when: "8 pm", detail: "Work", doneField: "done" }), "Today, 8 pm");
    assert.equal(lineBadge({ kind: "today", when: "Today", detail: "Work", doneField: "done" }), "Due today");
    assert.equal(
      lineBadge({ kind: "tomorrow", when: "Tomorrow, 8 pm", detail: "Work", doneField: "done" }),
      "Tomorrow, 8 pm",
    );
    assert.equal(lineBadge({ kind: "tomorrow", when: "Tomorrow", detail: "Work", doneField: "done" }), "Due tomorrow");
  });

  test("today's spending past its limit is late, by how much; a few sen past is hit", () => {
    const over = moneyItems(money(values({ limit: rm(21), spentToday: rm(25), onTrack: true })));
    assert.deepEqual(
      over.map((x) => [x.key, x.title, x.badge, x.late]),
      [["finance:limit", "You're over today's limit", "RM 4 over today", true]],
    );
    const hit = moneyItems(money(values({ limit: rm(21), spentToday: rm(21.3), onTrack: true })));
    assert.deepEqual(
      hit.map((x) => [x.title, x.badge, x.late]),
      [["You've hit today's limit", "RM 0 left today", true]],
    );
  });

  test("three quarters of the way is close, with what's left", () => {
    const near = moneyItems(money(values({ limit: rm(21), spentToday: rm(16), onTrack: true })));
    assert.deepEqual(
      near.map((x) => [x.key, x.title, x.badge, x.late]),
      [["finance:near", "Close to today's limit", "RM 5 left today", false]],
    );
    assert.deepEqual(moneyItems(money(values({ limit: rm(21), spentToday: rm(15), onTrack: true }))), []);
    // Nothing spent today says nothing, even with no limit left.
    assert.deepEqual(moneyItems(money(values({ limit: 0, spentToday: 0, onTrack: true }))), []);
  });

  test("a pay month over plan says by how much and today's rate", () => {
    const n = today(aina());
    assert.equal(n.onTrack, false);
    const [plan] = moneyItems(money(n));
    assert.deepEqual(
      [plan.key, plan.title, plan.badge, plan.late],
      ["finance:plan", "RM 108 over plan so far", "Now RM 21.95 a day", false],
    );
    assert.deepEqual(moneyItems(money(values({ onTrack: true, spentToday: 0 }))), []);
  });
});

describe("the messages sheet's rows, one line each (round 46)", () => {
  test("a to-do: its title, and when it's due on the right, with the founder's colon and ordinal", () => {
    assert.deepEqual(lineRow(overdue("Fix the login bug")), { title: "Fix the login bug", right: "Overdue, 13th Nov" });
    assert.deepEqual(lineRow(overdue("Fix", "1 Dec")), { title: "Fix", right: "Overdue, 1st Dec" });
    assert.deepEqual(lineRow(line("Call Mum")), { title: "Call Mum", right: "Due today, 8 pm" });
    assert.deepEqual(lineRow(line("Stand-up", { when: "3.30 pm" })), {
      title: "Stand-up",
      right: "Due today, 3:30 pm",
    });
    assert.deepEqual(lineRow(line("Buy groceries", { when: "Today" })), { title: "Buy groceries", right: "Due today" });
    assert.deepEqual(lineRow(line("Plan", { kind: "tomorrow", when: "Tomorrow, 8 pm" })), {
      title: "Plan",
      right: "Due tomorrow, 8 pm",
    });
    assert.deepEqual(lineRow(line("Plan", { kind: "tomorrow", when: "Tomorrow" })), {
      title: "Plan",
      right: "Due tomorrow",
    });
  });

  test("a commitment leaving today: its name and what happens, its amount on the right", () => {
    assert.deepEqual(lineRow(leaving), { title: "Rent leaves today", right: "RM 750" });
    // A line with no amount at its end keeps its subject, its detail on the right.
    assert.deepEqual(lineRow({ ...leaving, subject: "Road tax" }), { title: "Road tax", right: "Leaves today" });
  });

  test("Expenses' day and plan: a short title, and how much or the day on the right", () => {
    const row = (now: TodayValues) => moneyItems(money(now)).map((x) => [x.key, x.row.title, x.row.right]);
    assert.deepEqual(row(values({ limit: rm(21), spentToday: rm(33), onTrack: true })), [
      ["finance:limit", "Over today's limit", "RM 12"],
    ]);
    assert.deepEqual(row(values({ limit: rm(21), spentToday: rm(21), onTrack: true })), [
      ["finance:limit", "Today's limit reached", "Today"],
    ]);
    assert.deepEqual(row(values({ limit: rm(21), spentToday: rm(16), onTrack: true })), [
      ["finance:near", "Close to today's limit", "RM 5 left"],
    ]);
    assert.deepEqual(row(values({ spentToday: 0, onTrack: false, overPlan: rm(108) })), [
      ["finance:plan", "Over plan so far", "RM 108"],
    ]);
  });

  test("one flat list: by app in the person's order, each app's in Up next's own order", () => {
    const items = upNextItems([overdue("Fix"), line("Call Mum"), leaving]);
    assert.deepEqual(
      items.map((x) => x.key),
      ["todo:Fix", "todo:Call Mum", "finance:rent"],
    );
    assert.deepEqual(
      inAppOrder(items, ["finance", "todo"]).map((x) => x.key),
      ["finance:rent", "todo:Fix", "todo:Call Mum"],
    );
    // An app not among them goes last.
    assert.deepEqual(
      inAppOrder(items, ["finance"]).map((x) => x.key),
      ["finance:rent", "todo:Fix", "todo:Call Mum"],
    );
  });
});

describe("Remind me", () => {
  const items = upNextItems([line("Call Mum"), line("Plan the week")]);
  const now = Date.parse(`${TODAY}T09:41:00+08:00`);

  test("hides an item until its time, then it's back", () => {
    const hidden = { "todo:Call Mum": now + 30 * 60_000 };
    assert.deepEqual(
      shownItems(items, hidden, now).map((x) => x.title),
      ["Plan the week"],
    );
    assert.deepEqual(
      shownItems(items, hidden, now + 30 * 60_000).map((x) => x.title),
      ["Call Mum", "Plan the week"],
    );
  });

  test("drops what has run out and says when the next comes back", () => {
    const hidden = { a: now - 1, b: now + 10 * 60_000, c: now + 60 * 60_000 };
    assert.deepEqual(liveHidden(hidden, now), { b: now + 10 * 60_000, c: now + 60 * 60_000 });
    assert.equal(nextReturn(hidden, now), now + 10 * 60_000);
    assert.equal(nextReturn({}, now), null);
  });

  test("offers 10 minutes, 30 minutes and 1 hour, and says which", () => {
    assert.deepEqual(
      REMIND_CHOICES.map((c) => [c.label, c.minutes]),
      [
        ["10 minutes", 10],
        ["30 minutes", 30],
        ["1 hour", 60],
      ],
    );
    assert.equal(remindWords("30 minutes"), "Reminder in 30 minutes");
  });
});

describe("To-do's nearest day", () => {
  const row = (id: string, date: string | null, time: string | null = null, done = false) => ({ id, date, time, done });

  test("today first, timed ones first; never an overdue one", () => {
    const rows = [
      row("old", "2026-11-13"),
      row("buy", "2026-11-15"),
      row("deck", "2026-11-15", "20:00"),
      row("dentist", "2026-11-17", "15:00"),
    ];
    const day = nearestDay(rows, TODAY);
    assert.equal(day?.day, TODAY);
    assert.deepEqual(
      day?.rows.map((r) => r.id),
      ["deck", "buy"],
    );
  });

  test("else tomorrow, else the next date with one still to do", () => {
    assert.equal(nearestDay([row("a", "2026-11-16"), row("b", "2026-11-20")], TODAY)?.day, "2026-11-16");
    const later = nearestDay(
      [row("done", "2026-11-16", null, true), row("dentist", "2026-11-17", "15:00"), row("none", null)],
      TODAY,
    );
    assert.deepEqual([later?.day, later?.rows.map((r) => r.id)], ["2026-11-17", ["dentist"]]);
    assert.equal(nearestDay([row("old", "2026-11-14"), row("none", null)], TODAY), null);
  });

  test("says the day as the card does", () => {
    assert.equal(dayWords(TODAY, TODAY), "today");
    assert.equal(dayWords("2026-11-16", TODAY), "tomorrow");
    assert.equal(dayWords("2026-11-17", TODAY), "Tue 17");
  });
});

describe("Home's messages (round 44)", () => {
  test("each item's meta is its status and time, never its app's name", () => {
    const items = upNextItems(
      [
        overdue("Fix the login bug on Android"),
        line("Review the pricing deck"),
        line("Buy milk", { when: "Today" }),
        leaving,
      ],
      [money(values())],
    );
    assert.deepEqual(
      items.map((x) => [x.appSlug, x.title, x.meta]),
      [
        ["todo", "Fix the login bug on Android", "Overdue since 13 Nov"],
        ["finance", "RM 108 over plan so far", "Plan"],
        ["todo", "Review the pricing deck", "Due today, 8 pm"],
        ["todo", "Buy milk", "Due today"],
        ["finance", "Rent RM 750", "Leaves today"],
      ],
    );
    for (const x of items) assert.ok(!x.meta.includes(x.appName), x.meta);
  });

  test("lineMeta says tomorrow's as the board does", () => {
    assert.equal(
      lineMeta({ kind: "tomorrow", when: "Tomorrow, 8 pm", detail: "Work", doneField: "done" }),
      "Tomorrow, 8 pm",
    );
    assert.equal(lineMeta({ kind: "tomorrow", when: "Tomorrow", detail: "Work", doneField: "done" }), "Due tomorrow");
  });

  test("the money app's over-limit row says by how much", () => {
    const [over] = moneyItems(money(values({ spentToday: 3_000, limit: 1_800 })));
    assert.equal(over.meta, "By RM 12");
  });

  test("grouped by app, the most urgent app first, each app's rows in order", () => {
    const items = upNextItems(
      [overdue("Fix the login bug on Android"), line("Review the pricing deck"), leaving],
      [money(values())],
    );
    const groups = groupByApp(items);
    assert.deepEqual(
      groups.map((g) => [g.appName, g.items.map((x) => x.title)]),
      [
        ["To-do", ["Fix the login bug on Android", "Review the pricing deck"]],
        ["Expenses", ["RM 108 over plan so far", "Rent RM 750"]],
      ],
    );
  });

  test("the tile's words", () => {
    assert.equal(remindersWords(6), "6 new reminders");
    assert.equal(remindersWords(1), "1 new reminder");
    assert.equal(REMINDERS_NONE, "All caught up");
    assert.equal(messagesTitle(6), "6 new messages");
    assert.equal(messagesTitle(1), "1 new message");
    assert.equal(messagesTitle(0), "All caught up");
    assert.equal(ALL_CAUGHT_UP, "You're all caught up.");
  });

  test("Done ticks a to-do off as well as clearing it; an alert only clears", () => {
    const [todo, plan] = upNextItems([line("Review the pricing deck")], [money(values())]).sort((a) =>
      a.tick ? -1 : 1,
    );
    assert.deepEqual(doneAction(todo), {
      key: "todo:Review the pricing deck",
      tick: { recordId: "Review the pricing deck", collectionId: "c-work", field: "done" },
    });
    assert.deepEqual(doneAction(plan), { key: "finance:plan", tick: null });
    const items = [todo, plan];
    assert.deepEqual(
      unclearedItems(items, new Set([todo.key])).map((x) => x.key),
      [plan.key],
    );
    assert.deepEqual(unclearedItems(items, []).length, 2);
  });

  test("the figures count the data: overdue, due today with commitments leaving today, done today", () => {
    const todos = [
      { date: "2026-11-13", done: false },
      { date: "2026-11-14", done: false },
      { date: "2026-11-15", done: false },
      { date: "2026-11-15T20:00", done: false },
      { date: "2026-11-16", done: false },
      { date: null, done: false },
      { date: "2026-11-15", done: true, doneAt: "2026-11-15T09:30:00+08:00" },
      { date: "2026-11-12", done: true, doneAt: "2026-11-15T01:00:00+08:00" },
      { date: "2026-11-14", done: true, doneAt: "2026-11-14T22:00:00+08:00" },
      { date: "2026-11-15", done: true },
    ];
    assert.deepEqual(upNextCounts({ todos, commitmentsToday: 1, today: TODAY }), {
      overdue: 2,
      dueToday: 3,
      doneToday: 2,
    });
  });

  test("a reminder hides a row but not its count", () => {
    const lines = [overdue("Fix the login bug on Android"), line("Review the pricing deck"), leaving, crossed];
    const items = upNextItems(lines);
    const hidden = { [items[0].key]: Date.now() + 60_000 };
    assert.equal(shownItems(items, hidden, Date.now()).length, items.length - 1);
    assert.deepEqual(lineCounts(lines, 2), { overdue: 1, dueToday: 2, doneToday: 2 });
  });
});
