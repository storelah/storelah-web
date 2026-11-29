/**
 * The one evaluator of notification rules (./rules.ts, docs/architecture/notifications.md): pure, so the server's route
 * and scheduled job, a template preview and the tests run the same code. In two halves, as a card's data is
 * (../blocks/data.ts):
 *
 *  - notifyReads: the reads a moment needs, one rows read per table of each `due` rule that reads tables, over the
 *    rule's days: before today, today, or tomorrow; still to do; soonest first; at most 24 and how many match;
 *  - evaluateApp: the reads' rows (and the money engine's facts, for its lists and figures) at that moment, worked into
 *    what's due now, each a line for Home's list; the stored notices it would write; how many each rule holds; and the
 *    app's card on Home.
 *
 * Words come from the rules; only when something is due is worded here, as Home's list says it (`poc.html` appsNotes):
 * "13 Nov" for an overdue one, its time ("8 pm") or "Today", "Tomorrow, 8 pm" or "Tomorrow". Nothing here decides
 * whether a notice may be written now: ./calm.ts does, with the caps and quiet hours.
 */
import { formatValue, valueOf } from "../blocks/bind";
import type { ReadJob } from "../blocks/data";
import { wireToday } from "../blocks/pages";
import { clockTime } from "../format";
import { isYes } from "../records/filters";
import { DUE_WHEN_WORDS } from "../logs/notification";
import { commitmentEvents, today as todayValues, type MoneyFacts } from "../money/values";
import { addDays, dayMonth, type Ymd } from "../money/ymd";
import type { DueRule, DueWhen, HomeCardConfig, NotifyConfig, NotifyRule, ThresholdRule } from "./rules";

/** A moment on the app's clock: its day and its time, "HH:MM". */
export type NotifyMoment = { date: Ymd; time: string };

/**
 * A table a rule reads: its name ("Work") and its fields, so a select reads by its label; and its id when the caller has
 * it (the server does), which each of its lines names.
 */
export type NotifyTable = { id?: string; label: string; fields: readonly { key: string; type: string; options?: { choices?: readonly { value: string; label: string }[] } }[] };

/** A table as a rule reads it, from a table as the server and the phone have it (its fields' options as stored). */
export function notifyTable(table: { id: string; label: string; fields: readonly { key: string; type: string; options?: unknown }[] }): NotifyTable {
  return { id: table.id, label: table.label, fields: table.fields.map((f) => ({ key: f.key, type: f.type, options: f.options as NotifyTable["fields"][number]["options"] })) };
}
export type NotifyRow = { id: string; data: Record<string, unknown> };
/** What one read found: its rows, and how many match in all when it was cut short. */
export type NotifyRead = { rows: readonly NotifyRow[]; count?: number };

/** How many a list can hold of one rule: a read's most. */
export const MAX_DUE_ROWS = 24;

/**
 * One line of Home's list. `kind` is the rule's `when`, or "crossed" for a threshold; `late` draws its when in red.
 * `recordId` is the row it's about (none for a threshold), `collectionId` the table it's in when the caller gave the
 * tables' ids (none for a commitment or a threshold), and `doneField` the yes or no that, ticked, takes it off.
 */
export type DueEntry = {
  id: string;
  appId: string;
  rule: string;
  kind: DueWhen | "crossed";
  when: string;
  late: boolean;
  subject: string;
  detail: string;
  recordId: string | null;
  collectionId: string | null;
  doneField: string | null;
  /** Its day and time of day, for the order: overdue first, oldest first, then by time. */
  date: Ymd;
  time: string | null;
};

/** A line the rules would store in Notifications, before the caps and quiet hours (./calm.ts). */
export type NoticeDraft = {
  appId: string;
  rule: string;
  kind: "reminder" | "threshold";
  text: string;
  /** Once per (rule, subject, period): the `notices` row's dedupe key. */
  dedupeKey: string;
};

/** An app's card on Home's apps page. */
export type HomeCard = { figure: string; caption: string; pill: string };

export type AppNow = {
  entries: DueEntry[];
  notices: NoticeDraft[];
  /** How many each rule holds now, by its id: `{due.today}`. */
  counts: Record<string, number>;
  card: HomeCard | null;
};

export type EvaluateInput = {
  appId: string;
  notify: NotifyConfig | null;
  card?: HomeCardConfig | null;
  at: NotifyMoment;
  /** The tables the rules read, by key. */
  tables: Readonly<Record<string, NotifyTable>>;
  /** What each read of notifyReads found, by its id. A read left out found nothing. */
  reads: Readonly<Record<string, NotifyRead>>;
  money?: MoneyFacts | null;
  /** The day each of the app's stored notices was written, by its dedupe key: a pay month's threshold shows on Home on that day only. */
  stored?: Readonly<Record<string, Ymd>>;
};

// ---- the days a rule reads ---------------------------------------------------------------------------------------------

/** The days a `due` rule holds, `to` not included: before today, today, or tomorrow. */
export function dueDays(when: DueWhen, today: Ymd): { from: Ymd | null; to: Ymd } {
  if (when === "overdue") return { from: null, to: today };
  const from = when === "today" ? today : addDays(today, 1);
  return { from, to: addDays(from, 1) };
}

const readId = (rule: string, table: string) => `${rule}.${table}`;

/** Every read a moment needs, as blockReads runs them on the server (src/lib/records.ts). */
export function notifyReads(notify: NotifyConfig | null, at: NotifyMoment): ReadJob[] {
  const jobs: ReadJob[] = [];
  for (const rule of notify?.rules ?? []) {
    if (rule.kind !== "due" || !("tables" in rule.from)) continue;
    const { tables, date, time, done } = rule.from;
    for (const table of tables) {
      jobs.push({
        id: readId(rule.id, table),
        name: readId(rule.id, table),
        table,
        read: {
          table,
          kind: "rows",
          period: { by: "calendar", field: date },
          filters: [{ field: date, op: "not_empty" }, ...(done ? [{ field: done, op: "neq", value: true }] : [])],
          sort: { field: date, direction: "asc", ...(time ? { then: time } : {}) },
          limit: MAX_DUE_ROWS,
        },
        range: dueDays(rule.when, at.date),
        page: null,
      });
    }
  }
  return jobs;
}

/**
 * Only the rules the scheduled job needs: those that store a notice, and the ones their `unless` names, in their order.
 * The job reads nothing for a rule that only feeds Home's list.
 */
export function noticeRules(notify: NotifyConfig | null): NotifyConfig | null {
  const rules = notify?.rules ?? [];
  const needed = new Set<string>();
  for (const rule of [...rules].reverse()) {
    if (!rule.notice && !needed.has(rule.id)) continue;
    needed.add(rule.id);
    if (rule.kind === "due") for (const id of rule.unless ?? []) needed.add(id);
  }
  const kept = rules.filter((r) => needed.has(r.id));
  return notify && kept.length ? { ...notify, rules: kept } : null;
}

// ---- words -------------------------------------------------------------------------------------------------------------

/** What words bind with, and the app's currency (money/currency.ts), which its money formats write: ringgit when left out. */
type Scope = { item?: Record<string, unknown>; now?: Record<string, unknown>; due?: Record<string, number>; currency?: string | null };

/** Text with its holes filled: `{item.what}`, `{now.limit|rm}`, `{due.today}`. A hole that reads nothing is empty. */
export function fillWords(text: string, scope: Scope): string {
  return text.replace(/\{([a-z]+)\.([A-Za-z][A-Za-z0-9_]*)(?:\|([A-Za-z0-9]+))?\}/g, (_, at: string, name: string, format?: string) => {
    const from = at === "currency" ? undefined : (scope as Record<string, Record<string, unknown> | undefined>)[at];
    return formatValue(from?.[name], format, scope.currency);
  });
}

/** The detail's parts filled and joined by " · ", an empty one left out. */
const detailOf = (parts: readonly string[] | undefined, scope: Scope) =>
  (parts ?? [])
    .map((p) => fillWords(p, scope).trim())
    .filter(Boolean)
    .join(" · ");

/** When a subject is due, as Home's list says it: "13 Nov", "8 pm", "Today", "Tomorrow, 8 pm". */
export function dueWhen(when: DueWhen, date: Ymd, time: string | null): string {
  if (when === "overdue") return dayMonth(date);
  const at = time ? clockTime(time) : "";
  if (when === "today") return at || DUE_WHEN_WORDS.today;
  return at ? `${DUE_WHEN_WORDS.tomorrow}, ${at}` : DUE_WHEN_WORDS.tomorrow;
}

// ---- one app -----------------------------------------------------------------------------------------------------------

const isDay = (v: unknown): v is Ymd => typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v);
const isTime = (v: unknown): v is string => typeof v === "string" && /^\d{2}:\d{2}$/.test(v);

/** A row as its words read it: its values, a select by its label, and `list`, the table's name. */
export function itemOf(row: NotifyRow, table: NotifyTable): Record<string, unknown> {
  const item: Record<string, unknown> = { ...row.data, id: row.id, list: table.label };
  for (const f of table.fields) {
    if (f.type !== "select") continue;
    const value = row.data[f.key];
    item[f.key] = f.options?.choices?.find((c) => c.value === value)?.label ?? value;
  }
  return item;
}

/** Timed ones first on a day, soonest first; then as they came, so Work's come before Personal's at the same time. */
const byWhen = (a: { date: Ymd; time: string | null }, b: { date: Ymd; time: string | null }) =>
  a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.time && b.time ? a.time.localeCompare(b.time) : a.time ? -1 : b.time ? 1 : 0;

type Subject = { id: string; collectionId: string | null; date: Ymd; time: string | null; item: Record<string, unknown> };

/** What a `due` rule holds, soonest first, and how many in all. */
function dueSubjects(rule: DueRule, input: EvaluateInput): { subjects: Subject[]; count: number } {
  const { from: start, to } = dueDays(rule.when, input.at.date);
  const inDays = (date: Ymd) => (start === null || date >= start) && date < to;
  const from = rule.from;
  if ("engine" in from) {
    const facts = input.money;
    if (!facts) return { subjects: [], count: 0 };
    const events = commitmentEvents(facts.commitments, start ?? to, addDays(to, -1));
    const subjects = events
      .filter((e) => inDays(e.date))
      .map((e) => ({ id: e.row.id, collectionId: null, date: e.date, time: null, item: { id: e.row.id, what: e.row.what, amount: (e.row.amount ?? 0) / 100, date: e.date } }));
    return { subjects, count: subjects.length };
  }
  const subjects: Subject[] = [];
  let count = 0;
  for (const key of from.tables) {
    const table = input.tables[key];
    const read = input.reads[readId(rule.id, key)];
    if (!table || !read) continue;
    const rows = read.rows.filter((r) => isDay(r.data[from.date]) && inDays(String(r.data[from.date]).slice(0, 10)) && !(from.done && isYes(r.data[from.done])));
    count += read.count ?? rows.length;
    for (const r of rows) {
      const time = from.time && isTime(r.data[from.time]) ? (r.data[from.time] as string) : null;
      subjects.push({ id: r.id, collectionId: table.id ?? null, date: String(r.data[from.date]).slice(0, 10), time, item: itemOf(r, table) });
    }
  }
  return { subjects: subjects.sort(byWhen).slice(0, MAX_DUE_ROWS), count };
}

/** Whether a threshold holds: its figure past its limit, by more than `byPct` percent when it says so. */
function crossed(rule: ThresholdRule, now: Record<string, unknown>): boolean {
  const value = valueOf(rule.value, { now });
  const over = typeof rule.over === "number" ? rule.over : valueOf(rule.over, { now });
  if (typeof value !== "number" || typeof over !== "number") return false;
  return value > over * (1 + (rule.byPct ?? 0) / 100);
}

/** The period a threshold holds for: the day, or the pay month under way by its index. */
const periodOf = (rule: ThresholdRule, at: NotifyMoment, now: Record<string, unknown>) => (rule.per === "day" ? at.date : `pm${String(now.key)}`);

/** A notice's dedupe key: once per rule, subject and period. A rule's notice is about all it holds, so its subject is "all". */
export const noticeKey = (rule: string, period: string) => `notify:${rule}:all:${period}`;

/** What's due now in one app, the notices its rules would store, each rule's count, and its card. */
export function evaluateApp(input: EvaluateInput): AppNow {
  const { appId, at } = input;
  const rules: readonly NotifyRule[] = input.notify?.rules ?? [];
  const now = input.money ? wireToday(todayValues({ ...input.money, today: at.date })) : undefined;
  // Words and the card in the app's currency: Home's figure, a line's "Netflix S$55", a stored notice.
  const currency = input.money?.state.currency;
  const counts: Record<string, number> = {};
  const entries: DueEntry[] = [];
  const notices: NoticeDraft[] = [];

  for (const rule of rules) {
    if (rule.kind === "due") {
      const held = rule.unless?.some((id) => (counts[id] ?? 0) > 0) ?? false;
      const { subjects, count } = held ? { subjects: [], count: 0 } : dueSubjects(rule, input);
      counts[rule.id] = count;
      const doneField = "tables" in rule.from ? (rule.from.done ?? null) : null;
      for (const s of subjects) {
        const scope = { item: s.item, now, due: counts, currency };
        entries.push({
          id: `${appId}:${rule.id}:${s.id}`,
          appId,
          rule: rule.id,
          kind: rule.when,
          when: dueWhen(rule.when, s.date, s.time),
          late: rule.when === "overdue",
          subject: fillWords(rule.subject, scope),
          detail: detailOf(rule.detail, scope),
          recordId: s.id,
          collectionId: s.collectionId,
          doneField,
          date: s.date,
          time: s.time,
        });
      }
      if (rule.notice && count > 0 && at.time >= rule.notice.at) {
        notices.push({ appId, rule: rule.id, kind: "reminder", text: fillWords(rule.notice.text, { now, due: counts, currency }), dedupeKey: noticeKey(rule.id, at.date) });
      }
      continue;
    }
    if (!now || !crossed(rule, now)) {
      counts[rule.id] = 0;
      continue;
    }
    counts[rule.id] = 1;
    const key = noticeKey(rule.id, periodOf(rule, at, now));
    const storedOn = input.stored?.[key];
    // Home shows a day's threshold while it holds; a pay month's only on the day it's crossed, when its notice is written.
    if (rule.per === "day" || !storedOn || storedOn === at.date) {
      const scope = { now, due: counts, currency };
      entries.push({
        id: `${appId}:${rule.id}`,
        appId,
        rule: rule.id,
        kind: "crossed",
        when: DUE_WHEN_WORDS.today,
        late: false,
        subject: fillWords(rule.subject, scope),
        detail: detailOf(rule.detail, scope),
        recordId: null,
        collectionId: null,
        doneField: null,
        date: at.date,
        time: null,
      });
    }
    if (rule.notice) notices.push({ appId, rule: rule.id, kind: "threshold", text: fillWords(rule.notice.text, { now, due: counts, currency }), dedupeKey: key });
  }
  return { entries, notices, counts, card: input.card ? cardOf(input.card, { now, due: counts, currency }) : null };
}

/** An app's card: its figure (never under `min`), caption, and the first pill whose `if` holds or that has none. */
export function cardOf(card: HomeCardConfig, scope: { now?: Record<string, unknown>; due: Record<string, number>; currency?: string | null }): HomeCard {
  const read = (ref: string) => {
    const [, at, name] = /^\$(now|due)\.(\w+)$/.exec(ref) ?? [];
    return at === "now" ? scope.now?.[name] : at === "due" ? scope.due[name] : undefined;
  };
  const raw = read(card.figure);
  const value = typeof raw === "number" && card.min !== undefined ? Math.max(card.min, raw) : raw;
  const figure = formatValue(typeof value === "number" ? value : 0, card.format ?? "number", scope.currency);
  const holds = (ref: string | undefined) => {
    if (ref === undefined) return true;
    const v = read(ref);
    return typeof v === "number" ? v !== 0 : Boolean(v);
  };
  const pill = card.pill.find((p) => holds(p.if));
  return { figure, caption: fillWords(card.caption, scope), pill: pill ? fillWords(pill.text, scope) : "" };
}

/**
 * Home's list over every app, in one order: overdue first, oldest first; then by day and time, timed ones first; apps
 * and rules in the order given where nothing else tells them apart.
 */
export function orderEntries(entries: readonly DueEntry[]): DueEntry[] {
  return [...entries].sort((a, b) => Number(b.late) - Number(a.late) || byWhen(a, b));
}
