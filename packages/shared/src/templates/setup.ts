/**
 * A template's setup, pure (docs/architecture/template-foundation.md sections 1 and 7): the answers checked against each
 * step's own rules and then `setup.checks`, the values worked out from them, the rows `setup.writes` makes, the cards'
 * `$answers` filled in, and the money engine's first state. The phone runs the same checks as it asks; the setup route
 * (src/lib/templates/setup.ts) runs them again before it writes anything.
 *
 * Amounts are in the app's currency's major units (ringgit unless setup picked another), as the person types them and the
 * tables keep them. The engine's are minor units (sen). The currency only changes the words: nothing is converted.
 */
import { formatValue } from "../blocks/bind";
import type { EngineState } from "../money/calendar";
import { currencyOf, DEFAULT_CURRENCY, isCurrencyCode, moneyText, type CurrencyCode } from "../money/currency";
import type { RepeatSource } from "../money/schedule";
import { payMonth, type MoneyFacts } from "../money/values";
import { monthName, onOrAfter, onOrBefore, type MonthDay, type Ymd } from "../money/ymd";
import { mapAnswerRefs, type SetupStep, type TemplateComponent, type TemplateEngine, type TemplateSetup, type TemplateSpec } from "./spec";

/** One list row, by its step's columns. */
export type ListRow = Record<string, string | number>;
export type Answer = number | "last" | ListRow[];
/** The checked answers, and the app's currency: what setup's money step picked, else Malaysian ringgit. */
export type CheckedAnswers = { ok: true; answers: Record<string, Answer>; values: Record<string, number>; currency?: CurrencyCode };
export type AnswersRefusal = { ok: false; step: string; error: string };

/** Most rows a list step takes. */
export const MAX_LIST_ROWS = 30;
/** A list name's longest, as a row's text keeps it. */
const MAX_NAME = 60;
/** The most a month's savings can be, as the largest salary setup takes. */
const MAX_SAVE = 100_000;

const isDay = (v: unknown): v is MonthDay => v === "last" || (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 31);
const isAmount = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const sameName = (s: string) => s.trim().toLowerCase();
/** A real calendar date as YYYY-MM-DD: "2027-02-30" isn't one. */
const isDate = (v: unknown): v is Ymd => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};

/**
 * One step's answer as it is kept, or its refusal in the prototype's words. A list row's end is a real date or none, and
 * with `firstStart` it can't be before it.
 */
function checkStep(step: SetupStep, value: unknown, firstStart?: Ymd, currency?: CurrencyCode): { ok: true; value?: Answer } | { ok: false; error: string } {
  switch (step.kind) {
    case "money":
      if (isAmount(value) && value > step.max) return { ok: false, error: `No more than ${moneyText(step.max, { currency })} a month.` };
      if (!isAmount(value) || value < step.min) return { ok: false, error: `At least ${moneyText(step.min, { currency })} a month.` };
      return { ok: true, value };
    case "dayWheel":
      return isDay(value) ? { ok: true, value } : { ok: false, error: "Pick a day." };
    case "percent":
      return typeof value === "number" && step.options.includes(value) ? { ok: true, value } : { ok: false, error: "Pick one of the choices." };
    case "save":
      // Whole amounts, as the field takes them; more than is left after commitments is setup's check.
      return isAmount(value) && Number.isInteger(value) && value >= 0 && value <= MAX_SAVE
        ? { ok: true, value }
        : { ok: false, error: `Enter how much to save each month, in ${currencyOf(currency).unit}.` };
    case "list": {
      const noName = step.hint ?? "Give it a name.";
      if (!Array.isArray(value) || value.length > MAX_LIST_ROWS) return { ok: false, error: noName };
      const rows: ListRow[] = [];
      const names = new Set<string>();
      for (const raw of value) {
        const row = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
        const kept: ListRow = {};
        for (const column of step.columns) {
          const v = row[column];
          if (column === "what") {
            const name = typeof v === "string" ? v.trim().slice(0, MAX_NAME) : "";
            if (!name) return { ok: false, error: noName };
            if (names.has(sameName(name))) return { ok: false, error: `${name} is already on the list.` };
            names.add(sameName(name));
            kept[column] = name;
          } else if (column === "amount") {
            if (!isAmount(v) || v < 1) return { ok: false, error: `Enter an amount in ${currencyOf(currency).unit}.` };
            kept[column] = v;
          } else if (column === "day") {
            if (!isDay(v)) return { ok: false, error: "Pick a day." };
            kept[column] = v;
          } else if (column === "until") {
            if (v === undefined || v === null || v === "") continue;
            if (!isDate(v)) return { ok: false, error: "Pick the day it ends, or none." };
            if (firstStart && v < firstStart) return { ok: false, error: "It can't end before it starts." };
            kept[column] = v;
          } else if (typeof v === "string" || isAmount(v)) kept[column] = v;
        }
        rows.push(kept);
      }
      return { ok: true, value: rows };
    }
    case "summary":
      return { ok: true };
  }
}

/** What a ref comes to, given the answers so far, the values so far and the engine's first start. Undefined: nothing. */
function resolve(ref: unknown, answers: Record<string, Answer>, values: Record<string, number>, firstStart?: Ymd): unknown {
  if (typeof ref !== "string" || !ref.startsWith("$")) return ref;
  const [root, name, more] = ref.slice(1).split(".");
  if (root === "answers") {
    const answer = answers[name];
    if (Array.isArray(answer)) return more === "sum" ? answer.reduce((sum, row) => sum + (isAmount(row.amount) ? row.amount : 0), 0) : answer;
    return answer;
  }
  if (root === "values") return values[name];
  if (root === "engine" && name === "firstStart") return firstStart;
  return undefined;
}

const OPS: Record<string, (a: number, b: number) => number> = {
  add: (a, b) => a + b,
  sub: (a, b) => a - b,
  mul: (a, b) => a * b,
  div: (a, b) => (b === 0 ? NaN : a / b),
  min: Math.min,
  max: Math.max,
};
const TESTS: Record<string, (a: number, b: number) => boolean> = {
  gt: (a, b) => a > b,
  gte: (a, b) => a >= b,
  lt: (a, b) => a < b,
  lte: (a, b) => a <= b,
  eq: (a, b) => a === b,
  neq: (a, b) => a !== b,
};

/**
 * Each step's own rules, in step order, then `setup.checks` on the values. The first refusal wins, with its step. With
 * `today`, a list row can't end before the first start: the day wheel's day on or before today, her last payday.
 */
export function checkAnswers(setup: TemplateSetup, given: unknown, today?: Ymd): CheckedAnswers | AnswersRefusal {
  const input = (given && typeof given === "object" && !Array.isArray(given) ? given : {}) as Record<string, unknown>;
  const answers: Record<string, Answer> = {};
  const picked = checkCurrency(setup, input);
  if (!picked.ok) return picked;
  const { currency } = picked;
  const payday = setup.steps.find((s) => s.kind === "dayWheel");
  for (const step of setup.steps) {
    if (!("answer" in step)) continue;
    const day = payday && "answer" in payday ? answers[payday.answer] : undefined;
    const firstStart = today && isDay(day) ? onOrBefore(today, day) : undefined;
    const r = checkStep(step, input[step.answer], firstStart, currency);
    if (!r.ok) return { ok: false, step: step.id, error: r.error };
    if (r.value !== undefined) answers[step.answer] = r.value;
  }
  const values = workOutValues(setup, answers, Number.NaN);
  for (const check of setup.checks ?? []) {
    const value = Number(resolve(check.value, answers, values));
    if (!Number.isFinite(value) || !TESTS[check.op](value, check.than)) return { ok: false, step: check.step, error: check.message ?? "That doesn't add up yet." };
  }
  return { ok: true, answers, values, currency };
}

/**
 * The currency setup's money step offers, as picked: one of its choices, or its default when none is given (an older
 * build sends none), refused in words when it's another. Malaysian ringgit with no step that asks.
 */
function checkCurrency(setup: TemplateSetup, input: Record<string, unknown>): { ok: true; currency: CurrencyCode } | AnswersRefusal {
  const step = setup.steps.find((s) => s.kind === "money" && s.currency);
  const asked = step?.kind === "money" ? step.currency : undefined;
  if (!step || !asked) return { ok: true, currency: DEFAULT_CURRENCY };
  const given = input[asked.answer];
  if (given === undefined || given === null) return { ok: true, currency: asked.default };
  if (isCurrencyCode(given) && asked.choices.includes(given)) return { ok: true, currency: given };
  return { ok: false, step: step.id, error: "Pick one of the currencies." };
}

/** `setup.values` from the answers, with `missing` for an answer that isn't there. */
function workOutValues(setup: Pick<TemplateSetup, "values">, answers: Record<string, Answer>, missing: number): Record<string, number> {
  const values: Record<string, number> = {};
  for (const [name, { op, a, b }] of Object.entries(setup.values ?? {})) {
    values[name] = OPS[op](Number(resolve(a, answers, values) ?? missing), Number(resolve(b, answers, values) ?? missing));
  }
  return values;
}

/** `setup.values` as the phone asks: from the answers so far, one not given yet counting as nothing. */
export const setupValues = (setup: Pick<TemplateSetup, "values">, answers: Record<string, Answer>): Record<string, number> => workOutValues(setup, answers, 0);

/** The cards with their `$answers` filled in, as the new app keeps them. */
export function fillComponents(components: readonly TemplateComponent[], answers: Record<string, Answer>): TemplateComponent[] {
  return components.map((c) => ({ ...c, config: mapAnswerRefs(c.config, (name) => answers[name]) as Record<string, unknown> }));
}

/** A row setup writes: its table's key and its values, as the table keeps them. */
export type SetupRow = { table: string; data: Record<string, unknown> };

/** The rows `setup.writes` makes, in order. A value for a text field is kept as text, as a commitment's day is ("25", "last"). */
export function setupRows(spec: TemplateSpec, checked: CheckedAnswers, firstStart?: Ymd): SetupRow[] {
  const { answers, values } = checked;
  const textFields = (table: string) => new Set(spec.collections.find((c) => c.key === table)?.fields.filter((f) => f.type === "text").map((f) => f.key));
  const rows: SetupRow[] = [];
  for (const write of spec.setup?.writes ?? []) {
    const text = textFields(write.table);
    const kept = (data: Record<string, unknown>) =>
      Object.fromEntries(
        Object.entries(data)
          .map(([k, v]) => [k, resolve(v, answers, values, firstStart)] as const)
          .filter(([, v]) => v !== undefined)
          .map(([k, v]) => [k, text.has(k) && typeof v === "number" ? String(v) : v]),
      );
    if ("rows" in write) {
      const list = resolve(write.rows, answers, values);
      for (const row of Array.isArray(list) ? (list as ListRow[]) : []) rows.push({ table: write.table, data: kept({ ...row, ...(write.with ?? {}) }) });
    } else rows.push({ table: write.table, data: kept(write.row) });
  }
  return rows;
}

/**
 * The engine's first state and its sources, from the answers: pay month 0 starts on her last payday (the starter's day
 * on or before today), `setupOn` is today, and each source starts then with its answer, in sen. Each source's cursor is
 * on its first natural date, so the scheduled job's own step posts the rows due by today.
 */
export function engineStart(engine: TemplateEngine, checked: CheckedAnswers, today: Ymd, newId: () => string): { firstStart: Ymd; state: EngineState; sources: RepeatSource[] } {
  const at = (ref: unknown) => resolve(ref, checked.answers, checked.values);
  const repeats = engine.repeats.map((r) => ({ ...r, id: newId(), day: at(r.day) as MonthDay, amount: Math.round(Number(at(r.amount)) * 100) }));
  const starter = repeats.find((r) => r.startsPayMonth)!;
  const firstStart = onOrBefore(today, starter.day);
  const state: EngineState = {
    firstStart,
    setupOn: today,
    paydays: [{ from: firstStart, day: starter.day, sourceId: starter.id, anchors: [] }],
    moved: {},
    currency: checked.currency ?? DEFAULT_CURRENCY,
  };
  const sources = repeats.map(
    (r): RepeatSource => ({
      id: r.id,
      name: r.name,
      day: r.day,
      startsPayMonth: r.startsPayMonth,
      steps: [{ from: firstStart, amount: r.amount }],
      until: null,
      // A side source's first row lands on its own day from the first start on.
      nextNatural: r.startsPayMonth ? firstStart : onOrAfter(firstStart, r.day),
    }),
  );
  return { firstStart, state, sources };
}

/** What setup's Ready screen reads off the engine, in ringgit, for the pay month she'd start in. */
export type SetupMoney = {
  perDay: number;
  /** What goes out to commitments in that pay month, which a commitment ending before it lands isn't in. */
  commitments: number;
  /** Money in less those commitments: what the savings come out of. */
  left: number;
  keepAmount: number;
  free: number;
  from: Ymd;
  to: Ymd;
  days: number;
  /** The month the pay month ends in, which names it ("November"). */
  month: string;
};

/**
 * The first pay month from the answers, by the same engine the app then runs. The phone asks this for the Ready screen,
 * and the server works it out again from the rows it writes. Null with no engine.
 */
export function setupMoney(spec: TemplateSpec, checked: CheckedAnswers, today: Ymd): SetupMoney | null {
  if (!spec.engine) return null;
  let made = 0;
  const { firstStart, state, sources } = engineStart(spec.engine, checked, today, () => `source-${(made += 1)}`);
  const { commitments, plan } = spec.engine.tables;
  const rows = setupRows(spec, checked, firstStart);
  const rowsOf = (table: string) => rows.filter((r) => r.table === table).map((r) => r.data);
  const facts: MoneyFacts = {
    today,
    state,
    sources,
    moneyIn: [],
    spending: [],
    commitments: rowsOf(commitments).map((d, i) => ({
      id: `commitment-${i}`,
      what: String(d.what),
      amount: Math.round(Number(d.amount) * 100),
      day: d.day === "last" ? "last" : Number(d.day),
      from: String(d.from),
      until: typeof d.until === "string" ? d.until : null,
    })),
    // Revision 10's rows hold an amount (`save`); a spec from before, a share (`keep`).
    plan: rowsOf(plan).map((d, i) =>
      d.save !== undefined
        ? { id: `plan-${i}`, from: String(d.from), save: Math.round(Number(d.save) * 100) }
        : { id: `plan-${i}`, from: String(d.from), keep: Number(d.keep) },
    ),
  };
  const month = payMonth(facts, 0);
  return {
    perDay: month.free / month.length / 100,
    commitments: month.commitments / 100,
    left: Math.max(0, month.moneyIn - month.commitments) / 100,
    keepAmount: month.keepAmount / 100,
    free: month.free / 100,
    from: month.from,
    to: month.to,
    days: month.length,
    month: monthName(month.to),
  };
}

/** A whole amount rounded to its leading digit (board roundTo): 127 is 100, 317 is 300, 762 is 800; under 1 is 0. */
const toLeadingDigit = (x: number): number => {
  if (x < 1) return 0;
  const p = 10 ** Math.floor(Math.log10(x));
  return Math.round(x / p) * p;
};

/**
 * The savings step's ready amounts (board readyAmounts): each share of what is left after commitments, rounded to its
 * leading digit, none twice, none above what is left or at nothing. RM 1,270 with [0.1, 0.25, 0.4, 0.6]: 100, 300, 500,
 * 800.
 */
export const readyAmounts = (left: number, shares: readonly number[]): number[] =>
  [...new Set(shares.map((k) => toLeadingDigit(left * k)))].filter((a) => a > 0 && a <= left);

/** What setup's words can read: the answers and values so far, and what the engine works out. */
export type SetupScope = {
  /** The currency picked so far: how setup's amounts are written. Malaysian ringgit when left out. */
  currency?: string | null;
  answers?: Record<string, Answer>;
  values?: Record<string, number>;
  money?: Record<string, unknown>;
  now?: Record<string, unknown>;
};

/** What a `$ref` in setup's config comes to in a scope. A literal is itself. */
export function setupValue(ref: unknown, scope: SetupScope): unknown {
  if (typeof ref !== "string" || !ref.startsWith("$")) return ref;
  const [root, ...path] = ref.slice(1).split(".");
  if (root === "answers" || root === "values") return resolve(ref, scope.answers ?? {}, scope.values ?? {});
  let at: unknown = root === "money" ? scope.money : root === "now" ? scope.now : undefined;
  for (const key of path) at = at && typeof at === "object" ? (at as Record<string, unknown>)[key] : undefined;
  return at;
}

/** Setup's words with their `{answers.keep}` and `{values.left|rm}` holes filled. */
export const setupText = (text: string, scope: SetupScope): string =>
  text.replace(/\{([a-z]+(?:\.[A-Za-z][A-Za-z0-9_]*)+)(?:\|([A-Za-z0-9]+))?\}/g, (_, path: string, format?: string) =>
    formatValue(setupValue(`$${path}`, scope), format, scope.currency),
  );

/**
 * The tables as an app set up in `currency` keeps them: each amount field holds the currency's code and its description
 * names its unit ("How much was spent, in Singapore dollars"), as the capture model and an AI client read them. Ringgit
 * leaves them as the spec has them.
 */
export function inCurrency<C extends { fields: readonly { type: string; description?: string; options?: Record<string, unknown> }[] }>(collections: readonly C[], currency?: string | null): C[] {
  const c = currencyOf(currency);
  if (c.code === DEFAULT_CURRENCY) return [...collections];
  return collections.map((col) => ({
    ...col,
    fields: col.fields.map((f) =>
      f.type !== "currency" ? f : { ...f, options: { ...(f.options ?? {}), currency: c.code }, ...(f.description ? { description: f.description.replace(/\bin ringgit\b/, `in ${c.unit}`) } : {}) },
    ),
  }));
}
