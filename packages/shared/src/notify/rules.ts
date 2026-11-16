/**
 * A template's notification rules, as data (docs/architecture/notifications.md): `notify` on its spec, checked with the
 * rest of it (../templates/spec.ts) and frozen into `apps.config` at adoption, like `layout`. A new template gets
 * notifications by declaring rules here, never by adding a code path. Two kinds, and only these for now:
 *
 *  - `due`: a timely trigger on something with a day. It reads the app's tables (each row a subject, with its date, its
 *    time and whether it's done) or the money engine's commitments (each leaving on its day), and holds what's overdue,
 *    due today, or due tomorrow. `unless` names earlier rules that must hold nothing, so "tomorrow" waits until today is
 *    clear. A `notice` also stores one line a day from its time of day (08:00 on the app's clock): "4 due today".
 *  - `threshold`: one of the engine's figures for today passing another, or a number, by more than `byPct` percent when
 *    given. It holds once per period (`day`, or the `payMonth`), and its `notice` stores one line when it's crossed.
 *
 * Words are text with holes, filled by ./evaluate.ts: `{item.what}` (the subject: a row's values, a select by its label,
 * and `list`, its table's name), `{now.limit|rm}` (the engine's figures for today, in ringgit) and `{due.today}` (how
 * many a rule holds). Formats are the cards' (../blocks/bind.ts formatValue). A detail is up to four parts joined by
 * " · ", an empty one left out, so a Personal to-do with no type reads "Personal".
 *
 * Home's apps page also shows each app as a card (`layout.home.card`): one figure, its caption, and a pill, the first
 * whose `if` holds. Its holes read `now` and `due` too.
 */
import { Type, type Static, type TSchema } from "@sinclair/typebox";
import { ENGINE_GROUPS, FORMATS } from "../blocks/catalogue";

const closed = <T extends Record<string, TSchema>>(props: T) => Type.Object(props, { additionalProperties: false });
const opt = Type.Optional;
const literals = <T extends string>(values: readonly T[]) => Type.Union(values.map((v) => Type.Literal(v)));
const Key = Type.String({ minLength: 1, maxLength: 64, pattern: "^[a-z][a-z0-9_]*$" });
const Text = (maxLength: number) => Type.String({ minLength: 1, maxLength });

/** When a `due` rule's subjects are due: before today and still to do, today, or tomorrow. */
export const DUE_WHENS = ["overdue", "today", "tomorrow"] as const;
export type DueWhen = (typeof DUE_WHENS)[number];

/** The period a `threshold` holds for, once crossed: the day, or the pay month under way. */
export const THRESHOLD_PERIODS = ["day", "payMonth"] as const;

/** What the engine gives a `due` rule to read: each commitment on the day it leaves. */
export const ENGINE_LISTS = ["commitments"] as const;

/** A time of day on the app's clock, 24-hour: "08:00". */
const ClockTime = Type.String({ pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" });

/** `$now.spentToday`: one of the engine's figures for today. */
const NowRef = Type.String({ pattern: "^\\$now\\.[A-Za-z][A-Za-z0-9_]*$" });
/** `$now.left` or `$due.today`: what a card's figure or a pill's condition reads. */
const CardRef = Type.String({ pattern: "^\\$(now|due)\\.[A-Za-z][A-Za-z0-9_]*$" });

/** Rows of the app's own tables, each a subject: its day, its time of day ("HH:MM" text) and whether it's done. */
const TableSource = closed({
  tables: Type.Array(Key, { minItems: 1, maxItems: 4 }),
  date: Key,
  time: opt(Key),
  done: opt(Key),
});
const EngineSource = closed({ engine: literals(ENGINE_LISTS) });

const DueRuleSchema = closed({
  id: Key,
  kind: Type.Literal("due"),
  from: Type.Union([TableSource, EngineSource]),
  when: literals(DUE_WHENS),
  /** Earlier rules of this app that must hold nothing for this one to hold anything: tomorrow's waits for today's. */
  unless: opt(Type.Array(Key, { minItems: 1, maxItems: 4 })),
  /** The bold line: `{item.what}`. */
  subject: Text(120),
  /** The grey line under it, its parts joined by " · ". */
  detail: opt(Type.Array(Text(80), { minItems: 1, maxItems: 4 })),
  /** One stored line a day, from `at` on, while the rule holds anything: "{due.today} due today". */
  notice: opt(closed({ at: ClockTime, text: Text(120) })),
});

const ThresholdRuleSchema = closed({
  id: Key,
  kind: Type.Literal("threshold"),
  value: NowRef,
  /** The limit `value` passes: another figure, or a number. */
  over: Type.Union([NowRef, Type.Number()]),
  /** Passes only by more than this share of the limit, in percent: 10 is "more than 10% over". */
  byPct: opt(Type.Integer({ minimum: 1, maximum: 100 })),
  per: literals(THRESHOLD_PERIODS),
  subject: Text(120),
  detail: opt(Type.Array(Text(80), { minItems: 1, maxItems: 4 })),
  /** One stored line when it's crossed, once a period. */
  notice: opt(closed({ text: Text(120) })),
});

export const NotifyRuleSchema = Type.Union([DueRuleSchema, ThresholdRuleSchema]);

export const NotifySchema = closed({
  /** What stands for the app on each of its rows in Home's list, on a white tile: 📝, 💸. */
  emoji: Type.String({ minLength: 1, maxLength: 8 }),
  rules: Type.Array(NotifyRuleSchema, { minItems: 1, maxItems: 8 }),
});

/** The formats a card's figure takes: `rmShort` shows sen when there are any, as the app's own figures do. */
const CARD_FORMATS = ["rm", "rmShort", "number"] as const;

/** An app on Home's apps page: one figure and its caption, then the first pill whose `if` holds, or that has none. */
export const HomeCardSchema = closed({
  figure: CardRef,
  format: opt(literals(CARD_FORMATS)),
  /** The least the figure shows: "RM 0 left today", never a negative. */
  min: opt(Type.Number()),
  caption: Text(40),
  pill: Type.Array(closed({ if: opt(CardRef), text: Text(60) }), { minItems: 1, maxItems: 3 }),
});

export type NotifyConfig = Static<typeof NotifySchema>;
export type NotifyRule = Static<typeof NotifyRuleSchema>;
export type DueRule = Extract<NotifyRule, { kind: "due" }>;
export type ThresholdRule = Extract<NotifyRule, { kind: "threshold" }>;
export type HomeCardConfig = Static<typeof HomeCardSchema>;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * An app's rules, as its config keeps them (`apps.config.notify`, frozen at adoption, its spec checked then); null when
 * it has none. The server's evaluator and the phone's Home read them through this.
 */
export function notifyOf(config: unknown): NotifyConfig | null {
  const notify = isObject(config) ? config.notify : undefined;
  return isObject(notify) && Array.isArray(notify.rules) && notify.rules.length > 0 ? (notify as NotifyConfig) : null;
}

/** A field as the checks see it. */
type CheckField = { key: string; type: string };

export type NotifyContext = {
  /** The app's tables by key, with their fields. */
  tables: ReadonlyMap<string, { fields: readonly CheckField[] }>;
  /** Whether the template runs the money engine, which `now`, `threshold` and the engine's lists need. */
  engine: boolean;
};

const HOLE = /\{([a-z]+)\.([A-Za-z][A-Za-z0-9_]*)(?:\|([A-Za-z0-9]+))?\}/g;
const TODAY_FIGURES = ENGINE_GROUPS["money.today"].values;
/** What an engine list's item has: a commitment's name, amount and day. */
const ENGINE_ITEM = ["id", "what", "amount", "date"];

/**
 * What the schema can't say about `notify` (and Home's card, which reads its rules): ids are unique, `unless` names an
 * earlier rule, every table, field, figure and hole points at something, and the engine is there for what needs it.
 */
export function checkNotify(notify: NotifyConfig | undefined, card: HomeCardConfig | undefined, ctx: NotifyContext): string[] {
  const errors: string[] = [];
  const rules = notify?.rules ?? [];
  const ids = new Set<string>();
  const nowProblem = (name: string, where: string): string | null => {
    if (!ctx.engine) return `${where}: now.${name} needs the money engine`;
    const kind = TODAY_FIGURES[name];
    return kind === "money" || kind === "number" ? null : `${where}: now.${name} is not a figure the engine gives for today`;
  };
  const holeProblems = (text: string, where: string, item: ((key: string) => boolean) | null): string[] =>
    [...text.matchAll(HOLE)].flatMap(([raw, scope, name, format]) => {
      if (format && !(FORMATS as readonly string[]).includes(format)) return [`${where}: ${raw} has no format ${format}`];
      if (scope === "now") return [nowProblem(name, where)].filter((p): p is string => p !== null);
      if (scope === "due") return ids.has(name) ? [] : [`${where}: ${raw} is not this rule or one before it`];
      if (scope === "item" && item) return item(name) ? [] : [`${where}: ${raw} is not something its subject has`];
      return [`${where}: ${raw} reads nothing here`];
    });
  const fieldOf = (table: string, key: string) => ctx.tables.get(table)?.fields.find((f) => f.key === key);
  const push = (problem: string | null) => void (problem && errors.push(problem));

  rules.forEach((rule, i) => {
    const where = `notify.rules[${i}] (${rule.id})`;
    if (ids.has(rule.id)) errors.push(`${where}: id ${rule.id} is used twice`);
    let item: ((key: string) => boolean) | null = null;
    if (rule.kind === "due") {
      for (const before of rule.unless ?? []) if (!ids.has(before)) errors.push(`${where}: unless ${before} is not a rule before it`);
      const from = rule.from;
      if ("engine" in from) {
        if (!ctx.engine) errors.push(`${where}: the engine's ${from.engine} need the money engine`);
        if (rule.when === "overdue") errors.push(`${where}: a commitment is never overdue; it leaves on its day`);
        item = (key) => ENGINE_ITEM.includes(key);
      } else {
        if (new Set(from.tables).size !== from.tables.length) errors.push(`${where}: each table once`);
        for (const table of from.tables) {
          if (!ctx.tables.has(table)) {
            errors.push(`${where}: unknown table ${table}`);
            continue;
          }
          if (fieldOf(table, from.date)?.type !== "date") errors.push(`${where}: ${table}'s ${from.date} is not a date field`);
          if (from.time && fieldOf(table, from.time)?.type !== "text") errors.push(`${where}: ${table}'s ${from.time} is not a text field`);
          if (from.done && fieldOf(table, from.done)?.type !== "boolean") errors.push(`${where}: ${table}'s ${from.done} is not a yes or no field`);
        }
        // A part of the detail may name a field only some of the tables have: a Personal to-do has no type. With no
        // table known, the unknown one is the error.
        const known = from.tables.filter((table) => ctx.tables.has(table));
        item = (key) => key === "list" || key === "id" || !known.length || known.some((table) => !!fieldOf(table, key));
      }
    } else {
      if (!ctx.engine) errors.push(`${where}: a threshold reads the money engine's figures`);
      else for (const ref of [rule.value, rule.over]) if (typeof ref === "string") push(nowProblem(ref.slice(5), where));
    }
    // From here the rule counts itself: "{due.today} due today" in today's own notice.
    ids.add(rule.id);
    for (const text of [rule.subject, ...(rule.detail ?? [])]) errors.push(...holeProblems(text, where, item));
    if (rule.notice) errors.push(...holeProblems(rule.notice.text, `${where}.notice`, null));
  });

  if (card) {
    const refProblem = (ref: string, where: string): string | null => {
      const [, scope, name] = /^\$(\w+)\.(\w+)$/.exec(ref) ?? [];
      if (scope === "now") return nowProblem(name, where);
      return ids.has(name) ? null : `${where}: ${ref} is not one of notify's rules`;
    };
    push(refProblem(card.figure, "layout.home.card.figure"));
    card.pill.forEach((pill, i) => {
      if (pill.if) push(refProblem(pill.if, `layout.home.card.pill[${i}].if`));
      errors.push(...holeProblems(pill.text, `layout.home.card.pill[${i}]`, null));
    });
    errors.push(...holeProblems(card.caption, "layout.home.card.caption", null));
  }
  return errors;
}
