/**
 * The notification rules (packages/shared/src/notify, docs/architecture/notifications.md): rules as data checked with
 * the spec; the evaluator's `due` kind (overdue, today, tomorrow only when today is clear, the engine's commitments) and
 * `threshold` kind (once a day, once a pay month, by a margin); the stored notices' dedupe, caps and quiet hours; Home's
 * order and each app's card. Over Lim's to-dos and Aina's money, as the prototype has them on Sunday 15 November.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { checkTemplateSpec, type TemplateSpec } from "../src/templates/spec";
import { TO_DO_SPEC, TODO_CARD, TODO_NOTIFY } from "../src/templates/todo";
import { EXPENSES_CARD, EXPENSES_NOTIFY, EXPENSES_V2 } from "../src/templates/expenses";
import { limSample, TO_DO_TODAY } from "../src/templates/todo-sample";
import { aina, rm } from "../src/templates/expenses-sample";
import { noticeText } from "../src/logs/notification";
import { cardOf, dueWhen, evaluateApp, noticeRules, notifyReads, orderEntries, type EvaluateInput, type NoticeDraft, type NotifyRead } from "../src/notify/evaluate";
import { isQuiet, planNotices, storedKey, PER_ACCOUNT_A_DAY, PER_APP_A_DAY } from "../src/notify/calm";
import type { NotifyConfig } from "../src/notify/rules";

const TODAY = TO_DO_TODAY;
const MORNING = { date: TODAY, time: "09:41" };

/** A to-do's priority (revision 9, round 51), on both lists. */
const choices = [
  { value: "low", label: "Low" },
  { value: "normal", label: "Normal" },
  { value: "high", label: "High" },
];
const priority = { key: "priority", type: "select", options: { choices } };
const TABLES = {
  work: { label: "Work", fields: [{ key: "what", type: "text" }, { key: "date", type: "date" }, { key: "time", type: "text" }, { key: "done", type: "boolean" }, priority] },
  personal: { label: "Personal", fields: [{ key: "what", type: "text" }, { key: "date", type: "date" }, { key: "time", type: "text" }, { key: "done", type: "boolean" }, priority] },
};

type Row = { id: string; data: Record<string, unknown> };
/** Lim's to-dos, each with an id that says its list and place: w4 is Work's fourth. */
function limRows(today = TODAY): Record<"work" | "personal", Row[]> {
  const lim = limSample(today);
  return {
    work: lim.work.rows.map((data, i) => ({ id: `w${i + 1}`, data })),
    personal: lim.personal.rows.map((data, i) => ({ id: `p${i + 1}`, data })),
  };
}

/** Every read of the rules answered from the rows as Postgres would: the rule's days, still to do, soonest first. */
function readsOf(notify: NotifyConfig, at: { date: string; time: string }, rows: Record<string, Row[]>): Record<string, NotifyRead> {
  const out: Record<string, NotifyRead> = {};
  for (const job of notifyReads(notify, at)) {
    const found = (rows[job.table] ?? []).filter((r) => {
      const date = r.data.date;
      if (typeof date !== "string" || !date) return false;
      if (r.data.done === true) return false;
      return (job.range!.from === null || date >= job.range!.from) && (job.range!.to === null || date < job.range!.to);
    });
    out[job.id] = { rows: found, count: found.length };
  }
  return out;
}

const todo = (over: Partial<EvaluateInput> & { rows?: Record<string, Row[]> } = {}) => {
  const at = over.at ?? MORNING;
  const rows = over.rows ?? limRows(at.date);
  return evaluateApp({ appId: "todo", notify: TODO_NOTIFY, card: TODO_CARD, at, tables: TABLES, reads: readsOf(TODO_NOTIFY, at, rows), ...over });
};
const expenses = (over: Partial<EvaluateInput> = {}) =>
  evaluateApp({ appId: "exp", notify: EXPENSES_NOTIFY, card: EXPENSES_CARD, at: MORNING, tables: {}, reads: {}, money: aina(), ...over });

const lines = (entries: { when: string; subject: string; detail: string }[]) => entries.map((e) => [e.when, e.subject, e.detail]);

describe("rules as data, checked with the spec", () => {
  test("both templates carry their rules and cards, from revision 4 (now To-do's 10 and Expenses' 11), and pass", () => {
    assert.deepEqual([TO_DO_SPEC.notify, TO_DO_SPEC.layout?.home?.card, TO_DO_SPEC.revision], [TODO_NOTIFY, TODO_CARD, 10]);
    assert.deepEqual([EXPENSES_V2.notify, EXPENSES_V2.layout?.home?.card, EXPENSES_V2.revision], [EXPENSES_NOTIFY, EXPENSES_CARD, 11]);
    for (const spec of [TO_DO_SPEC, EXPENSES_V2] as TemplateSpec[]) {
      const check = checkTemplateSpec(spec);
      assert.ok(check.ok, check.ok ? "" : check.errors.join("\n"));
    }
  });

  // Its own card reads To-do's rules, so a test of other rules brings its card, or none.
  const todoWith = (notify: unknown, card?: unknown) => checkTemplateSpec({ ...TO_DO_SPEC, notify, layout: { ...TO_DO_SPEC.layout, home: { ...TO_DO_SPEC.layout!.home, card } } });
  const errorsOf = (check: ReturnType<typeof checkTemplateSpec>) => (check.ok ? [] : check.errors);
  const due = (over: Record<string, unknown>) => ({ id: "x", kind: "due", from: { tables: ["work"], date: "date", done: "done" }, when: "today", subject: "{item.what}", ...over });

  test("a rule with a shape of its own is refused by the schema", () => {
    assert.match(errorsOf(todoWith({ emoji: "📝", rules: [due({ when: "yesterday" })] })).join(), /spec\/notify/);
    assert.match(errorsOf(todoWith({ emoji: "📝", rules: [due({ colour: "red" })] })).join(), /spec\/notify/);
    assert.match(errorsOf(todoWith({ emoji: "📝", rules: [due({ notice: { at: "8am", text: "x" } })] })).join(), /spec\/notify/);
    assert.match(errorsOf(todoWith({ emoji: "📝", rules: [] })).join(), /spec\/notify/);
  });

  test("every name points at something, in order, and only an engine gives figures", () => {
    const errors = (rules: unknown[], card?: unknown) => errorsOf(todoWith({ emoji: "📝", rules }, card));
    assert.deepEqual(errors([due({}), due({})]), ["notify.rules[1] (x): id x is used twice"]);
    assert.deepEqual(errors([due({ from: { tables: ["chores"], date: "date" } })]), ["notify.rules[0] (x): unknown table chores"]);
    assert.deepEqual(errors([due({ from: { tables: ["work"], date: "what" } })]), ["notify.rules[0] (x): work's what is not a date field"]);
    assert.deepEqual(errors([due({ from: { tables: ["work"], date: "date", done: "type" } })]), ["notify.rules[0] (x): work's type is not a yes or no field"]);
    assert.deepEqual(errors([due({ unless: ["later"] }), due({ id: "later" })]), ["notify.rules[0] (x): unless later is not a rule before it"]);
    assert.deepEqual(errors([due({ subject: "{item.colour}" })]), ["notify.rules[0] (x): {item.colour} is not something its subject has"]);
    assert.deepEqual(errors([due({ subject: "{now.limit|rm}" })]), ["notify.rules[0] (x): now.limit needs the money engine"]);
    assert.deepEqual(errors([due({ subject: "{item.what|loud}" })]), ["notify.rules[0] (x): {item.what|loud} has no format loud"]);
    assert.deepEqual(errors([due({ from: { engine: "commitments" } })]), ["notify.rules[0] (x): the engine's commitments need the money engine"]);
    assert.deepEqual(errors([{ id: "t", kind: "threshold", value: "$now.spentToday", over: 10, per: "day", subject: "Over" }]), ["notify.rules[0] (t): a threshold reads the money engine's figures"]);
    // A rule counts itself in its own notice, never one after it.
    assert.deepEqual(errors([due({ notice: { at: "08:00", text: "{due.x} due today" } })]), []);
    assert.deepEqual(errors([due({ notice: { at: "08:00", text: "{due.y} due today" } })]), ["notify.rules[0] (x).notice: {due.y} is not this rule or one before it"]);
    assert.deepEqual(errors([due({})], { figure: "$due.missing", caption: "due", pill: [{ text: "ok" }] }), ["layout.home.card.figure: $due.missing is not one of notify's rules"]);
  });

  test("on the engine's side: figures for today only, and a commitment is never overdue", () => {
    const errors = (rules: unknown[]) => errorsOf(checkTemplateSpec({ ...EXPENSES_V2, notify: { emoji: "💸", rules }, layout: { ...EXPENSES_V2.layout, home: { ...EXPENSES_V2.layout!.home, card: undefined } } }));
    assert.deepEqual(errors([{ id: "c", kind: "due", from: { engine: "commitments" }, when: "overdue", subject: "{item.what}" }]), [
      "notify.rules[0] (c): a commitment is never overdue; it leaves on its day",
    ]);
    assert.deepEqual(errors([{ id: "t", kind: "threshold", value: "$now.days", over: "$now.limit", per: "day", subject: "x" }]), [
      "notify.rules[0] (t): now.days is not a figure the engine gives for today",
    ]);
    assert.deepEqual(errors([{ id: "t", kind: "threshold", value: "$now.over", over: 0, per: "day", subject: "x" }]), [
      "notify.rules[0] (t): now.over is not a figure the engine gives for today",
    ]);
  });

  test("an app keeps its rules in its config, as it keeps its layout", async () => {
    const { appConfigOf } = await import("../src/templates/spec");
    const config = appConfigOf({ ...TO_DO_SPEC, notify: TODO_NOTIFY }) as { notify?: unknown };
    assert.deepEqual(config.notify, TODO_NOTIFY);
  });
});

describe("due: a timely trigger on a dated row", () => {
  test("reads each table over the rule's days, still to do, soonest first", () => {
    const jobs = notifyReads(TODO_NOTIFY, MORNING);
    assert.deepEqual(
      jobs.map((j) => [j.id, j.range]),
      [
        ["overdue.work", { from: null, to: "2026-11-15" }],
        ["overdue.personal", { from: null, to: "2026-11-15" }],
        ["today.work", { from: "2026-11-15", to: "2026-11-16" }],
        ["today.personal", { from: "2026-11-15", to: "2026-11-16" }],
        ["tomorrow.work", { from: "2026-11-16", to: "2026-11-17" }],
        ["tomorrow.personal", { from: "2026-11-16", to: "2026-11-17" }],
      ],
    );
    assert.deepEqual(jobs[0].read, {
      table: "work",
      kind: "rows",
      period: { by: "calendar", field: "date" },
      filters: [{ field: "date", op: "not_empty" }, { field: "done", op: "neq", value: true }],
      sort: { field: "date", direction: "asc", then: "time" },
      limit: 24,
    });
    assert.deepEqual(notifyReads(EXPENSES_NOTIFY, MORNING), []);
  });

  test("overdue: what's still to do from before today, oldest first, its day in red", () => {
    const { entries, counts } = todo();
    const overdue = entries.filter((e) => e.rule === "overdue");
    assert.deepEqual(lines(overdue), [["13 Nov", "Fix the login bug on Android", "Work"]]);
    assert.deepEqual([overdue[0].late, overdue[0].kind, overdue[0].recordId, overdue[0].doneField], [true, "overdue", "w4", "done"]);
    assert.equal(counts.overdue, 1);
  });

  test("each line names the table its row is in, when the tables come with their ids", () => {
    const tables = Object.fromEntries(Object.entries(TABLES).map(([key, t]) => [key, { ...t, id: `col-${key}` }]));
    const named = new Set(todo({ tables }).entries.map((e) => `${e.recordId?.[0]} ${e.collectionId}`));
    assert.deepEqual([...named].sort(), ["p col-personal", "w col-work"]);
    assert.ok(todo().entries.every((e) => e.collectionId === null));
  });

  test("today: timed ones first by their time, then the rest, Work's before Personal's at the same time", () => {
    const { entries, counts } = todo();
    assert.deepEqual(lines(entries.filter((e) => e.rule === "today")), [
      ["8 pm", "Review the pricing deck", "Work"],
      ["8 pm", "Call Mum", "Personal"],
      ["9 pm", "Plan the week", "Work"],
      ["Today", "Buy groceries", "Personal"],
    ]);
    assert.equal(counts.today, 4);
  });

  test("tomorrow only when today is clear", () => {
    assert.deepEqual(todo().entries.filter((e) => e.rule === "tomorrow"), []);
    assert.equal(todo().counts.tomorrow, 0);
    // Today's all ticked: tomorrow's show instead.
    const rows = limRows();
    for (const list of Object.values(rows)) for (const r of list) if (r.data.date === TODAY) r.data.done = true;
    const { entries, counts } = todo({ rows });
    assert.deepEqual(lines(entries.filter((e) => e.rule === "tomorrow")), [
      ["Tomorrow, 10 am", "Standup", "Work"],
      ["Tomorrow, 2 pm", "Design review with Mei", "Work"],
      ["Tomorrow", "Collect parcel at Pos Laju", "Personal"],
    ]);
    assert.deepEqual([counts.today, counts.tomorrow], [0, 3]);
  });

  test("a ticked or deleted to-do clears its line", () => {
    const rows = limRows();
    rows.work = rows.work.filter((r) => r.id !== "w5"); // Review the pricing deck, deleted
    rows.personal.find((r) => r.data.what === "Call Mum")!.data.done = true;
    const subjects = todo({ rows }).entries.map((e) => e.subject);
    assert.ok(!subjects.includes("Review the pricing deck"));
    assert.ok(!subjects.includes("Call Mum"));
    // A read that still had it (a tick racing the read) never shows a ticked one.
    const reads = readsOf(TODO_NOTIFY, MORNING, limRows());
    reads["today.work"].rows[0].data.done = true;
    assert.ok(!evaluateApp({ appId: "todo", notify: TODO_NOTIFY, at: MORNING, tables: TABLES, reads }).entries.some((e) => e.recordId === reads["today.work"].rows[0].id));
  });

  test("an undated to-do is never due, and a read cut short still counts them all", () => {
    const reads = readsOf(TODO_NOTIFY, MORNING, limRows());
    reads["overdue.work"] = { rows: [...reads["overdue.work"].rows, { id: "x", data: { what: "No day", done: false } }], count: 30 };
    const now = evaluateApp({ appId: "todo", notify: TODO_NOTIFY, card: TODO_CARD, at: MORNING, tables: TABLES, reads });
    assert.deepEqual(now.entries.filter((e) => e.rule === "overdue").map((e) => e.recordId), ["w4"]);
    assert.equal(now.counts.overdue, 30);
    assert.deepEqual(now.card, { figure: "4", caption: "due today", pill: "30 overdue" });
  });

  test("a commitment leaving today, from the money engine", () => {
    assert.deepEqual(expenses().entries.filter((e) => e.rule === "leaving"), []);
    const { entries, counts } = expenses({ at: { date: "2026-11-25", time: "09:00" }, money: aina({ today: "2026-11-25" }) });
    assert.deepEqual(lines(entries.filter((e) => e.rule === "leaving")), [["Today", "To Mum RM 300", "Leaves today"]]);
    assert.deepEqual([entries[0].doneField, entries[0].collectionId], [null, null]);
    assert.equal(counts.leaving, 1);
  });

  test("a detail's parts join with a dot, an empty one left out", () => {
    const kinds = { ...TODO_NOTIFY, rules: TODO_NOTIFY.rules.map((r) => ({ ...r, detail: ["{item.list}", "{item.priority}"] })) };
    const rows = limRows();
    // A to-do from before priority has none: its part is left out.
    delete (rows.personal.find((r) => r.data.what === "Buy groceries")!.data as { priority?: string }).priority;
    const reads = readsOf(kinds, MORNING, rows);
    const now = evaluateApp({ appId: "todo", notify: kinds, at: MORNING, tables: TABLES, reads });
    assert.deepEqual(now.entries.filter((e) => e.rule === "today").map((e) => e.detail), ["Work · High", "Personal · Normal", "Work · Normal", "Personal"]);
  });

  test("when it's due, in Home's words", () => {
    assert.equal(dueWhen("overdue", "2026-11-03", "10:00"), "3 Nov");
    assert.equal(dueWhen("today", TODAY, "08:30"), "8.30 am");
    assert.equal(dueWhen("today", TODAY, null), "Today");
    assert.equal(dueWhen("tomorrow", "2026-11-16", "12:00"), "Tomorrow, 12 pm");
    assert.equal(dueWhen("tomorrow", "2026-11-16", null), "Tomorrow");
  });
});

describe("threshold: a figure past a limit, once a period", () => {
  /** Aina's day with `spent` ringgit spent today (her limit is RM 21). */
  const spentToday = (spent: number) => aina({ spending: [...aina().spending, { date: TODAY, amount: rm(spent) }] });

  test("today's limit: holds once spending passes it, never at it", () => {
    assert.deepEqual(expenses({ money: spentToday(21) }).entries.filter((e) => e.rule === "over_today"), []);
    const { entries, notices, counts } = expenses({ money: spentToday(45) });
    assert.deepEqual(lines(entries.filter((e) => e.rule === "over_today")), [["Today", "Over today's limit", "RM 45 spent of RM 21"]]);
    assert.equal(counts.over_today, 1);
    assert.deepEqual(
      notices.filter((n) => n.rule === "over_today"),
      [{ appId: "exp", rule: "over_today", kind: "threshold", text: "You're RM 24 over today's limit.", dedupeKey: "notify:over_today:all:2026-11-15" }],
    );
    // A few sen past it are said in sen, as the Today card says them: never "RM 0 over".
    assert.deepEqual(expenses({ money: spentToday(21.33) }).notices.filter((n) => n.rule === "over_today").map((n) => n.text), ["You're RM 0.33 over today's limit."]);
  });

  test("once a pay month, past its margin: the period is the pay month under way", () => {
    // RM 806 spent before today where the plan's pace allowed RM 688: 17% past it, over the 10% margin.
    const drafts = expenses().notices.filter((n) => n.rule === "over_plan");
    assert.deepEqual(drafts, [{ appId: "exp", rule: "over_plan", kind: "threshold", text: "You're RM 118 over plan so far.", dedupeKey: "notify:over_plan:all:pm4" }]);
    assert.deepEqual(lines(expenses().entries.filter((e) => e.rule === "over_plan")), [["Today", "Over plan so far", "RM 118 more than planned by now"]]);
    // A margin of 20% isn't passed by 17%.
    const wider = { ...EXPENSES_NOTIFY, rules: EXPENSES_NOTIFY.rules.map((r) => (r.id === "over_plan" ? { ...r, over: 0.2 } : r)) };
    assert.deepEqual(expenses({ notify: wider }).notices.filter((n) => n.rule === "over_plan"), []);
    // Spending to the plan's pace: on track, nothing.
    const onPace = aina({ spending: aina().spending.filter((r) => r.date < "2026-11-01") });
    assert.deepEqual(expenses({ money: onPace }).notices.filter((n) => n.rule === "over_plan"), []);
    // The next day of the same pay month gives the same key, so it's stored once.
    assert.deepEqual(expenses({ at: { date: "2026-11-16", time: "09:00" }, money: aina({ today: "2026-11-16" }) }).notices.filter((n) => n.rule === "over_plan").map((n) => n.dedupeKey), ["notify:over_plan:all:pm4"]);
  });

  test("Home shows a pay month's threshold on the day it's crossed, a day's while it holds", () => {
    const key = "notify:over_plan:all:pm4";
    const onHome = (stored: Record<string, string>) => expenses({ stored }).entries.some((e) => e.rule === "over_plan");
    assert.equal(onHome({}), true); // crossing now: not stored yet
    assert.equal(onHome({ [key]: TODAY }), true); // stored today
    assert.equal(onHome({ [key]: "2026-11-14" }), false); // crossed yesterday
    const day = expenses({ money: spentToday(45), stored: { "notify:over_today:all:2026-11-15": TODAY } });
    assert.equal(day.entries.filter((e) => e.rule === "over_today").length, 1);
  });
});

describe("stored notices: once, few, and quiet", () => {
  const draft = (appId: string, rule: string, period = TODAY): NoticeDraft => ({ appId, rule, kind: "reminder", text: rule, dedupeKey: `notify:${rule}:all:${period}` });
  const none = { keys: new Set<string>(), byApp: {}, account: 0 };

  test("today's reminder, from 08:00, while something is due, counting it", () => {
    assert.deepEqual(todo({ at: { date: TODAY, time: "07:59" } }).notices, []);
    assert.deepEqual(todo({ at: { date: TODAY, time: "08:00" } }).notices, [{ appId: "todo", rule: "today", kind: "reminder", text: "4 due today", dedupeKey: "notify:today:all:2026-11-15" }]);
    const rows = limRows();
    for (const list of Object.values(rows)) for (const r of list) if (r.data.date === TODAY) r.data.done = true;
    assert.deepEqual(todo({ rows, at: { date: TODAY, time: "08:00" } }).notices, []);
  });

  test("dedupe on rule, subject and period: never one already stored, never twice in a run", () => {
    const a = draft("todo", "today");
    assert.deepEqual(planNotices([a, a], MORNING, none), [a]);
    assert.deepEqual(planNotices([a], MORNING, { ...none, keys: new Set([storedKey("todo", a.dedupeKey)]) }), []);
    // Another app's same key is its own.
    assert.deepEqual(planNotices([a], MORNING, { ...none, keys: new Set([storedKey("exp", a.dedupeKey)]) }), [a]);
    // The next day is another period.
    assert.deepEqual(planNotices([draft("todo", "today", "2026-11-16")], MORNING, { ...none, keys: new Set([storedKey("todo", a.dedupeKey)]) }).length, 1);
  });

  test(`caps: ${PER_APP_A_DAY} a day from one app, ${PER_ACCOUNT_A_DAY} a day in all`, () => {
    const many = ["a", "b", "c", "d"].map((r) => draft("todo", r));
    assert.deepEqual(planNotices(many, MORNING, none).map((n) => n.rule), ["a", "b", "c"]);
    assert.deepEqual(planNotices(many, MORNING, { ...none, byApp: { todo: 2 }, account: 2 }).map((n) => n.rule), ["a"]);
    const apps = ["x", "y", "z"].flatMap((app) => [draft(app, "a"), draft(app, "b")]);
    assert.deepEqual(planNotices(apps, MORNING, none).map((n) => `${n.appId}.${n.rule}`), ["x.a", "x.b", "y.a", "y.b", "z.a"]);
    assert.deepEqual(planNotices(apps, MORNING, { ...none, account: 5 }), []);
  });

  test("quiet hours, 22:00 to 08:00: nothing is written, and the rules decide again after", () => {
    assert.deepEqual([isQuiet("21:59"), isQuiet("22:00"), isQuiet("03:00"), isQuiet("07:59"), isQuiet("08:00")], [false, true, true, true, false]);
    assert.equal(isQuiet("13:00", { from: "12:00", to: "14:00" }), true);
    const a = draft("todo", "today");
    assert.deepEqual(planNotices([a], { date: TODAY, time: "23:30" }, none), []);
    assert.deepEqual(planNotices([a], { date: TODAY, time: "08:00" }, none), [a]);
    // Crossed at 23:30 and still over the next morning: stored then, under the pay month's one key.
    const late = expenses({ at: { date: TODAY, time: "23:30" } }).notices.filter((n) => n.rule === "over_plan");
    assert.deepEqual(planNotices(late, { date: TODAY, time: "23:30" }, none), []);
    const morning = expenses({ at: { date: "2026-11-16", time: "08:00" }, money: aina({ today: "2026-11-16" }) }).notices.filter((n) => n.rule === "over_plan");
    assert.deepEqual(planNotices(morning, { date: "2026-11-16", time: "08:00" }, none).map((n) => n.dedupeKey), ["notify:over_plan:all:pm4"]);
    // A day's limit passed at 23:30 is yesterday's by the morning: it no longer applies, so nothing is stored.
    const yesterday = aina({ spending: [...aina().spending, { date: TODAY, amount: rm(45) }], today: "2026-11-16" });
    assert.deepEqual(expenses({ at: { date: "2026-11-16", time: "08:00" }, money: yesterday }).notices.filter((n) => n.rule === "over_today"), []);
  });

  test("a stored line reads as its rule worded it", () => {
    assert.equal(noticeText({ kind: "reminder", what: null, text: "4 due today" }), "4 due today");
    assert.equal(noticeText({ kind: "threshold", what: null, text: "You're RM 24 over today's limit." }), "You're RM 24 over today's limit.");
  });
});

describe("Home's list and cards", () => {
  test("overdue first, oldest first, then by day and time, across apps", () => {
    const rows = limRows();
    rows.personal.push({ id: "old", data: { what: "Renew passport", date: "2026-11-01", done: false } });
    const all = orderEntries([...expenses({ at: { date: TODAY, time: "09:41" } }).entries, ...todo({ rows }).entries]);
    assert.deepEqual(
      all.map((e) => [e.when, e.subject]),
      [
        ["1 Nov", "Renew passport"],
        ["13 Nov", "Fix the login bug on Android"],
        ["8 pm", "Review the pricing deck"],
        ["8 pm", "Call Mum"],
        ["9 pm", "Plan the week"],
        ["Today", "Over plan so far"],
        ["Today", "Buy groceries"],
      ],
    );
  });

  test("each app's card: its figure, caption and pill", () => {
    assert.deepEqual(todo().card, { figure: "4", caption: "due today", pill: "1 overdue" });
    const rows = limRows();
    rows.work = rows.work.filter((r) => r.id !== "w4");
    assert.deepEqual(todo({ rows }).card, { figure: "4", caption: "due today", pill: "Nothing overdue" });
    // Revision 11 (board round 84): what was spent today, nothing yet in Aina's sample.
    assert.deepEqual(expenses().card, { figure: "RM 0", caption: "spent today", pill: "9 days to payday" });
    // Past today's limit, still what was spent.
    const over = aina({ spending: [...aina().spending, { date: TODAY, amount: rm(45) }] });
    assert.equal(expenses({ money: over }).card?.figure, "RM 45");
    // With sen, the sen, as the board's poster shows them ("RM 9.50 spent today").
    const someSpent = aina({ spending: [...aina().spending, { date: TODAY, amount: rm(2.8) }, { date: TODAY, amount: rm(6.7) }] });
    assert.equal(expenses({ money: someSpent }).card?.figure, "RM 9.50");
    assert.deepEqual(cardOf({ figure: "$due.x", caption: "c", pill: [{ if: "$due.x", text: "{due.x} left" }, { text: "None" }] }, { due: { x: 0 } }), { figure: "0", caption: "c", pill: "None" });
  });

  test("the scheduled job reads only the rules that store a notice, and what their unless names", () => {
    assert.deepEqual(noticeRules(TODO_NOTIFY)?.rules.map((r) => r.id), ["today"]);
    assert.deepEqual(noticeRules(EXPENSES_NOTIFY)?.rules.map((r) => r.id), ["over_today", "over_plan"]);
    const chained: NotifyConfig = { ...TODO_NOTIFY, rules: TODO_NOTIFY.rules.map((r) => (r.id === "tomorrow" ? { ...r, notice: { at: "18:00", text: "{due.tomorrow} tomorrow" } } : r.id === "today" ? { ...r, notice: undefined } : r)) };
    assert.deepEqual(noticeRules(chained)?.rules.map((r) => r.id), ["today", "tomorrow"]);
    assert.equal(noticeRules({ ...TODO_NOTIFY, rules: [TODO_NOTIFY.rules[0]] }), null);
    assert.equal(noticeRules(null), null);
  });

  test("an app with no rules holds nothing", () => {
    assert.deepEqual(evaluateApp({ appId: "a", notify: null, at: MORNING, tables: {}, reads: {} }), { entries: [], notices: [], counts: {}, card: null });
  });
});
