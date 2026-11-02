/**
 * What changes an app's money. A command takes the facts and returns what to write, or a refusal in the words a person
 * reads. It writes nothing itself and today comes in the facts, so the phone can run the same code as the server.
 *
 * A row the app added is never edited. The past stays as rows and a source keeps dated steps, so a new amount adds a
 * top-up beside each row it reaches: `row + its top-ups = step`. Commands are idempotent by content: asked again, the
 * facts already say so and there is nothing to write.
 */
import { currentPm, naturalStarts, shownOf, type EngineState } from "./calendar";
import { amountOn, landsOn, type RepeatSource, type Sen } from "./schedule";
import type { MoneyFacts } from "./values";
import { dayMonth, type Ymd } from "./ymd";

/** Who asked. Effects are applied as the app, and this is what the notices remember. */
export type Actor = "person" | "claude";

/** A row of `repeat_postings`: what ties a row in Money in to the source and natural date it came from. */
export type Posting = {
  recordId: string;
  sourceId: string;
  natural: Ymd;
  /** `beside` is a one-off a person added next to a row. It's outside `row + its top-ups = step`, so it isn't carried. */
  kind: "repeat" | "topup" | "beside";
  /** The row a top-up or one-off sits beside. */
  of: string | null;
};

/** The facts, plus what only a command reads. */
export type CommandFacts = MoneyFacts & { postings: readonly Posting[] };

export type MoneyCommand =
  | { kind: "newAmount"; sourceId: string; from: Ymd; amount: Sen }
  /** `last` is the last row that stays, by its natural date or where it shows. */
  | { kind: "stopSource"; sourceId: string; last: Ymd };

/** A row to add to Money in. Its `ref` names it until the store gives it an id. */
export type InsertRow = {
  ref: string;
  table: "moneyIn";
  what: string;
  amount: Sen;
  date: Ymd;
  posting: Omit<Posting, "recordId" | "kind"> & { kind: "repeat" | "topup" };
};

/** A source, new or changed, written whole, with where its next row lands. */
export type SourceEffect = { op: "set"; source: RepeatSource; nextDue: Ymd | null };

export type NoticeEffect =
  | { kind: "row_added" | "top_up_added"; ref: string; actor: Actor }
  | { kind: "claude_changed"; what: string; actor: Actor };

export type MoneyEffects = {
  inserts: readonly InsertRow[];
  patches: readonly never[];
  sources: readonly SourceEffect[];
  /** The whole engine state when it changed, else null. */
  state: EngineState | null;
  notices: readonly NoticeEffect[];
};

export type CommandResult = { ok: true; effects: MoneyEffects } | { ok: false; refusal: string };

/** How far the When wheel reaches, in pay months from the current one. It never goes before the first. */
export const WHEEL_BACK = 4;
export const WHEEL_AHEAD = 6;

const MAX_A_MONTH: Sen = 10_000_000;
const LEAST_SALARY: Sen = 50_000;
const LEAST_SIDE_MONEY: Sen = 100;

const refuse = (refusal: string): CommandResult => ({ ok: false, refusal });

/** What a command is writing, as the facts will read once it has. */
type Draft = {
  state: EngineState;
  sources: readonly RepeatSource[];
};

const draftOf = (facts: CommandFacts): Draft => ({ state: facts.state, sources: facts.sources });

const withSource = (draft: Draft, source: RepeatSource): Draft => ({
  ...draft,
  sources: draft.sources.map((s) => (s.id === source.id ? source : s)),
});

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const dueOf = (source: RepeatSource, state: EngineState) =>
  source.nextNatural ? landsOn(source, state, source.nextNatural) : null;

const amountOfRow = (facts: CommandFacts, id: string): Sen => facts.moneyIn.find((row) => row.id === id)?.amount ?? 0;

/** The rows a source added itself, oldest first, without their top-ups. */
function repeatRows(facts: CommandFacts, sourceId: string) {
  return facts.postings
    .filter((posting) => posting.sourceId === sourceId && posting.kind === "repeat")
    .flatMap((posting) => {
      const row = facts.moneyIn.find((candidate) => candidate.id === posting.recordId);
      return row ? [{ natural: posting.natural, row }] : [];
    })
    .sort((a, b) => (a.natural < b.natural ? -1 : 1));
}

/** The difference on each of a source's rows, against what its steps now say that natural date comes to. */
function topUps(facts: CommandFacts, source: RepeatSource): InsertRow[] {
  return repeatRows(facts, source.id).flatMap(({ natural, row }) => {
    const net = facts.postings
      .filter((posting) => posting.kind === "topup" && posting.of === row.id)
      .reduce((sum, posting) => sum + amountOfRow(facts, posting.recordId), row.amount ?? 0);
    const amount = amountOn(source, natural) - net;
    if (amount === 0) return [];
    const posting = { sourceId: source.id, natural, kind: "topup" as const, of: row.id };
    return [{ ref: `topup:${row.id}`, table: "moneyIn" as const, what: "Top-up", amount, date: row.date, posting }];
  });
}

/** Works out what to write from where the draft ended up, so a change that comes to nothing writes nothing. */
function settle(facts: CommandFacts, draft: Draft, actor: Actor, what: string): CommandResult {
  const inserts: InsertRow[] = [];
  const sources: SourceEffect[] = [];
  for (const source of draft.sources) {
    const before = facts.sources.find((s) => s.id === source.id);
    const nextDue = dueOf(source, draft.state);
    if (before && same(before, source) && dueOf(before, facts.state) === nextDue) continue;
    sources.push({ op: "set", source, nextDue });
    inserts.push(...topUps(facts, source));
  }
  const state = same(facts.state, draft.state) ? null : draft.state;

  const notices: NoticeEffect[] = inserts.map((row) => ({
    kind: row.posting.kind === "topup" ? "top_up_added" : "row_added",
    ref: row.ref,
    actor,
  }));
  const changed = inserts.length > 0 || sources.length > 0 || state !== null;
  if (changed && actor === "claude") notices.push({ kind: "claude_changed", what, actor });
  return { ok: true, effects: { inserts, patches: [], sources, state, notices } };
}

const find = (facts: CommandFacts, id: string): RepeatSource | string =>
  facts.sources.find((source) => source.id === id) ?? "That money isn't here any more.";

function findActive(facts: CommandFacts, id: string): RepeatSource | string {
  const source = find(facts, id);
  if (typeof source === "string") return source;
  return source.until ? `${source.name} has stopped.` : source;
}

function amountProblem(amount: Sen, least: Sen): string | null {
  if (!Number.isSafeInteger(amount)) return "Enter an amount in ringgit.";
  if (amount < least) return `At least RM ${least / 100} a month.`;
  if (amount > MAX_A_MONTH) return "No more than RM 100,000 a month.";
  return null;
}

/**
 * The natural date a new amount counts from: a pay-month start the wheel offers, by its natural date or where it shows,
 * or the source's first date. Anything else was never offered, so it's refused with the next payday.
 */
function stepStart(facts: CommandFacts, source: RepeatSource, from: Ymd): Ymd | { refusal: string } {
  const first = source.steps.map((step) => step.from).sort()[0];
  if (from === first) return first;
  const current = currentPm(facts.state, facts.today);
  let next: Ymd | null = null;
  let natural: Ymd | null = null;
  for (const start of naturalStarts(facts.state)) {
    if (start.pm > current + WHEEL_AHEAD) break;
    const shown = shownOf(facts.state, start.natural);
    if (start.pm === current + 1) next = shown;
    if (start.pm < current - WHEEL_BACK || natural) continue;
    if (start.natural === from || shown === from) natural = start.natural;
  }
  if (!natural) return { refusal: `Pick a payday. The next one is ${next ? dayMonth(next) : ""}.` };
  if (natural < first) return { refusal: `${source.name} starts on ${dayMonth(first)}. Pick that day or later.` };
  return natural;
}

function newAmount(facts: CommandFacts, command: Extract<MoneyCommand, { kind: "newAmount" }>, actor: Actor) {
  const source = findActive(facts, command.sourceId);
  if (typeof source === "string") return refuse(source);
  const problem = amountProblem(command.amount, source.startsPayMonth ? LEAST_SALARY : LEAST_SIDE_MONEY);
  if (problem) return refuse(problem);
  const from = stepStart(facts, source, command.from);
  if (typeof from !== "string") return refuse(from.refusal);
  if (amountOn(source, from) === command.amount) return settle(facts, draftOf(facts), actor, source.name);
  const steps = [...source.steps.filter((step) => step.from !== from), { from, amount: command.amount }].sort((a, b) =>
    a.from < b.from ? -1 : 1,
  );
  return settle(facts, withSource(draftOf(facts), { ...source, steps }), actor, source.name);
}

function stopSource(facts: CommandFacts, command: Extract<MoneyCommand, { kind: "stopSource" }>, actor: Actor) {
  const source = find(facts, command.sourceId);
  if (typeof source === "string") return refuse(source);
  const rows = repeatRows(facts, source.id);
  const last = rows.find(({ natural, row }) => natural === command.last || row.date === command.last)?.natural;
  if (source.until) {
    return last === source.until
      ? settle(facts, draftOf(facts), actor, source.name)
      : refuse(`${source.name} has stopped.`);
  }
  if (rows.length === 0) return refuse(`${source.name} hasn't come in yet.`);
  if (!last) return refuse("Pick a day it came in.");
  return settle(facts, withSource(draftOf(facts), { ...source, until: last, nextNatural: null }), actor, source.name);
}

/** Works out what a command would write. Nothing is written here. */
export function applyCommand(facts: CommandFacts, command: MoneyCommand, actor: Actor): CommandResult {
  switch (command.kind) {
    case "newAmount":
      return newAmount(facts, command, actor);
    case "stopSource":
      return stopSource(facts, command, actor);
  }
}

/**
 * The facts once a command's effects are in, as the store will read them back. An inserted row's id stands in for the
 * one the store gives it.
 */
export function applyEffects(facts: CommandFacts, effects: MoneyEffects): CommandFacts {
  const moneyIn = [...facts.moneyIn];
  const postings = [...facts.postings];
  for (const row of effects.inserts) {
    const id = `${row.ref}#${moneyIn.length}`;
    moneyIn.push({ id, what: row.what, amount: row.amount, date: row.date });
    postings.push({ recordId: id, ...row.posting });
  }
  const written = new Map(effects.sources.map((effect) => [effect.source.id, effect.source]));
  const sources = facts.sources.map((source) => written.get(source.id) ?? source);
  for (const source of written.values()) if (!facts.sources.some((s) => s.id === source.id)) sources.push(source);
  return { ...facts, state: effects.state ?? facts.state, moneyIn, postings, sources };
}
