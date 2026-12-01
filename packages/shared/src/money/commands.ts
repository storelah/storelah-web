/**
 * What changes an app's money. A command takes the facts and returns what to write, or a refusal in the words a person
 * reads. It writes nothing itself and today comes in the facts, so the phone can run the same code as the server.
 *
 * A row the app added is never edited, and only moving its pay month's start moves its date. The past stays as rows and
 * a source keeps dated steps, so a new amount adds a top-up beside each row it reaches: `row + its top-ups = step`.
 * Commitments and the Plan are rows only commands write: a change adds a row from its date, and a fix corrects one where
 * it stands. Commands are idempotent by content: asked again, the facts already say so and there is nothing to write.
 */
import { isDay, LAST_DAY } from "../records/period-preset";
import { audit } from "./audit";
import {
  currentPm,
  MAX_PM,
  naturalStart,
  naturalStarts,
  paydayInForce,
  pmInfo,
  shownOf,
  shownStart,
  type EngineState,
  type Payday,
} from "./calendar";
import { currencyOf, senText, senWriters } from "./currency";
import { amountOn, expectedRows, landsOn, nameKey, nextDue, type RepeatSource, type Sen } from "./schedule";
import {
  andList,
  commitmentEvents,
  inEffectOn,
  planOn,
  keptTouched,
  payMonth,
  type CommitmentRow,
  type MoneyFacts,
  type PayMonthValues,
  type PlanRow,
} from "./values";
import {
  addDays,
  dayMonth,
  daysBetween,
  dayWord,
  monthShort,
  nextMonth,
  onOrAfter,
  onOrBefore,
  type MonthDay,
  type Ymd,
} from "./ymd";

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

/** The tables only commands write. */
export type LockedTable = "commitments" | "plan";

/** The facts, plus what only a command reads. `trashed` is what's waiting for Undo in the locked tables. */
export type CommandFacts = MoneyFacts & {
  postings: readonly Posting[];
  trashed: { commitments: readonly CommitmentRow[]; plan: readonly PlanRow[] };
};

/** A commitment that's new, or has a new amount or day, from the change's date. */
export type CommitmentChange = { what: string; amount: Sen; day: MonthDay };

/** A name's end: a date, or null for ongoing. */
export type CommitmentEnd = { what: string; until: Ymd | null };

export type MoneyCommand =
  | { kind: "newAmount"; sourceId: string; from: Ymd; amount: Sen }
  | { kind: "newDay"; sourceId: string; day: MonthDay }
  /** `last` is the last row that stays, by its natural date or where it shows. */
  | { kind: "stopSource"; sourceId: string; last: Ymd }
  | { kind: "removeSource"; sourceId: string }
  /** `id` is the new source's, minted by the caller so that this stays pure. */
  | { kind: "addSource"; id: string; name: string; amount: Sen; day: MonthDay; from: Ymd }
  /**
   * Only what changed goes in. A name left out stays as it is, so another device's edit, or Claude changing one row,
   * can't end the rest. `from` is a pay-month start the wheel offers.
   */
  | {
      kind: "changeCommitments";
      from: Ymd;
      rows: readonly CommitmentChange[];
      removed: readonly string[];
      ends: readonly CommitmentEnd[];
    }
  /** Ends set or moved with nothing else changed, which apply at once, with no date to ask for. */
  | { kind: "changeEnds"; ends: readonly CommitmentEnd[] }
  /**
   * The savings set aside each pay month, an amount in sen (revision 10: never a share). `from` is a pay-month start from
   * the next payday on: a Plan can't be backdated.
   */
  | { kind: "changeSave"; from: Ymd; save: Sen }
  /** A row corrected where it stands. Every value comes, as the screen shows them all. */
  | ({ kind: "fixCommitment" } & CommitmentRow)
  /** `from` moves a row that hasn't started. A row that has can only have its amount corrected. */
  | { kind: "fixPlan"; id: string; save: Sen; from?: Ymd }
  | { kind: "deleteRow"; table: LockedTable; id: string }
  /** Undo: the row comes back from the trash as it was. */
  | { kind: "restoreRow"; table: LockedTable; id: string }
  /** That pay month only: its row goes to `date`, and its natural date stays what steps and the Plan read. */
  | { kind: "moveStart"; pm: number; date: Ymd }
  /** She got `got` on a row the app added, or on the row a top-up sits beside. */
  | { kind: "differentAmount"; rowId: string; got: Sen; what: string };

/**
 * A row to add to Money in. Its `ref` names it until the store gives it an id. A `beside` row is a person's: it's stored
 * as typed, and edited and deleted like any typed row.
 */
export type MoneyInInsert = {
  ref: string;
  table: "moneyIn";
  what: string;
  amount: Sen;
  date: Ymd;
  posting: Omit<Posting, "recordId">;
};

/** A row to add to a locked table, named by its `ref` in the same way. */
export type LockedInsert =
  | ({ ref: string; table: "commitments" } & Omit<CommitmentRow, "id">)
  | ({ ref: string; table: "plan" } & Omit<PlanRow, "id">);

export type InsertRow = MoneyInInsert | LockedInsert;

/** A row of Money in that goes with a moved start. Only its date changes, and its natural date doesn't. */
export type MoneyInPatch = { table: "moneyIn"; id: string; date: Ymd };

/** The values that changed on a commitment or Plan row, or a Money in row's new date. */
export type PatchRow =
  | ({ table: "commitments"; id: string } & Partial<Omit<CommitmentRow, "id">>)
  | ({ table: "plan"; id: string } & Partial<Omit<PlanRow, "id">>)
  | MoneyInPatch;

/** A row of a locked table that goes to the trash, or comes back from it as it was. */
export type RowRef = { table: LockedTable; id: string };

/** A source, new or changed, written whole, with where its next row lands. */
export type SourceEffect = { op: "set"; source: RepeatSource; nextDue: Ymd | null } | { op: "delete"; id: string };

export type NoticeEffect =
  | { kind: "row_added" | "top_up_added"; ref: string; actor: Actor }
  | { kind: "claude_changed"; what: string; actor: Actor };

export type MoneyEffects = {
  inserts: readonly InsertRow[];
  patches: readonly PatchRow[];
  deletes: readonly RowRef[];
  restores: readonly RowRef[];
  sources: readonly SourceEffect[];
  /** The whole engine state when it changed, else null. */
  state: EngineState | null;
  notices: readonly NoticeEffect[];
};

export type CommandResult =
  | {
      ok: true;
      effects: MoneyEffects;
      /** `deleteRow`: the months whose Kept recounts once the row has gone, as the screen says them. */
      recounts?: readonly string[];
    }
  | { ok: false; refusal: string };

/** How far the When wheel reaches, in pay months from the current one. It never goes before the first. */
export const WHEEL_BACK = 4;
export const WHEEL_AHEAD = 6;

const MAX_A_MONTH: Sen = 10_000_000;
const LEAST_SALARY: Sen = 50_000;
const LEAST_SIDE_MONEY: Sen = 100;
const LEAST_COMMITMENT: Sen = 100;
/** "What did you get?" takes six figures. */
const MOST_GOT: Sen = 99_999_900;
/** Half a month: a source's new day doesn't first land any sooner than this after its last row. */
const LEAST_DAYS_AFTER_LAST_ROW = 15;

const refuse = (refusal: string): CommandResult => ({ ok: false, refusal });

/** What a command is writing, as the facts will read once it has. */
type Draft = {
  state: EngineState;
  sources: readonly RepeatSource[];
  commitments: readonly CommitmentRow[];
  plan: readonly PlanRow[];
  /** Rows a source owes now, added on top of any top-ups. */
  rows: readonly MoneyInInsert[];
  /** Money in rows going to a new date, with a moved start. */
  dates: readonly MoneyInPatch[];
};

const draftOf = ({ state, sources, commitments, plan }: CommandFacts): Draft => ({
  state,
  sources,
  commitments,
  plan,
  rows: [],
  dates: [],
});

const withSource = (draft: Draft, source: RepeatSource): Draft => ({
  ...draft,
  sources: draft.sources.map((s) => (s.id === source.id ? source : s)),
});

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const firstFrom = (source: RepeatSource): Ymd => source.steps.map((step) => step.from).sort()[0];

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
function topUps(facts: CommandFacts, source: RepeatSource): MoneyInInsert[] {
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

function addedRow(source: RepeatSource, natural: Ymd, date: Ymd, amount: Sen): MoneyInInsert {
  const posting = { sourceId: source.id, natural, kind: "repeat" as const, of: null };
  return { ref: `repeat:${source.id}:${natural}`, table: "moneyIn", what: source.name, amount, date, posting };
}

/** How a locked table got from `before` to `after`. A row with an id it has never had is new, and that id is its `ref`. */
function rowChanges<Table extends LockedTable, Row extends { id: string }>(
  table: Table,
  before: readonly Row[],
  after: readonly Row[],
  trashed: readonly Row[],
) {
  const has = (rows: readonly Row[], id: string) => rows.some((row) => row.id === id);
  const arrived = after.filter((row) => !has(before, row.id));
  const patches = after.flatMap((row) => {
    const old = before.find((candidate) => candidate.id === row.id);
    if (!old) return [];
    const keys = (Object.keys(row) as (keyof Row)[]).filter((key) => row[key] !== old[key]);
    return keys.length ? [{ table, id: row.id, ...Object.fromEntries(keys.map((key) => [key, row[key]])) }] : [];
  });
  return {
    added: arrived.filter((row) => !has(trashed, row.id)),
    patches,
    deletes: before.filter((row) => !has(after, row.id)).map(({ id }): RowRef => ({ table, id })),
    restores: arrived.filter((row) => has(trashed, row.id)).map(({ id }): RowRef => ({ table, id })),
  };
}

/** Works out what to write from where the draft ended up, so a change that comes to nothing writes nothing. */
function settle(facts: CommandFacts, draft: Draft, actor: Actor, what: string): Extract<CommandResult, { ok: true }> {
  const moneyIn: MoneyInInsert[] = [...draft.rows];
  const sources: SourceEffect[] = [];
  for (const source of draft.sources) {
    const before = facts.sources.find((s) => s.id === source.id);
    const nextDue = dueOf(source, draft.state);
    if (before && same(before, source) && dueOf(before, facts.state) === nextDue) continue;
    sources.push({ op: "set", source, nextDue });
    moneyIn.push(...topUps(facts, source));
  }
  for (const { id } of facts.sources) {
    if (!draft.sources.some((source) => source.id === id)) sources.push({ op: "delete", id });
  }
  const commitments = rowChanges("commitments", facts.commitments, draft.commitments, facts.trashed.commitments);
  const plan = rowChanges("plan", facts.plan, draft.plan, facts.trashed.plan);
  const inserts: InsertRow[] = [
    ...moneyIn,
    ...commitments.added.map(({ id, ...row }): InsertRow => ({ ref: id, table: "commitments", ...row })),
    ...plan.added.map(({ id, ...row }): InsertRow => ({ ref: id, table: "plan", ...row })),
  ];
  const patches = [...draft.dates, ...commitments.patches, ...plan.patches] as PatchRow[];
  const deletes = [...commitments.deletes, ...plan.deletes];
  const restores = [...commitments.restores, ...plan.restores];
  const state = same(facts.state, draft.state) ? null : draft.state;

  // A one-off beside a row is a person's own, so only the app's rows post a line.
  const notices: NoticeEffect[] = moneyIn.flatMap((row): NoticeEffect[] =>
    row.posting.kind === "beside"
      ? []
      : [{ kind: row.posting.kind === "topup" ? "top_up_added" : "row_added", ref: row.ref, actor }],
  );
  const changed =
    inserts.length > 0 ||
    patches.length > 0 ||
    deletes.length > 0 ||
    restores.length > 0 ||
    sources.length > 0 ||
    state !== null;
  if (changed && actor === "claude") notices.push({ kind: "claude_changed", what, actor });
  return { ok: true, effects: { inserts, patches, deletes, restores, sources, state, notices } };
}

// ---- re-anchoring ---------------------------------------------------------------------------------------------------
// A future Change, commitment or Plan row whose From is a pay-month start means "from that pay month". When the starts
// ahead move, it moves to the same pay month's new start, so the third start ahead stays the third. Every other date
// was typed and stays, and so does a source's first date, which Add another asks for. A payday entry keeps what it
// moved, so removing it can put that back. It also keeps any row it left where it was, with `was` the row's own date:
// one already on one of its new starts, whose date was typed and doesn't mean that pay month, or one it couldn't move.

type Anchor = Payday["anchors"][number];

const stepRef = (sourceId: string, from: Ymd) => `step:${sourceId}:${from}`;
const commitmentRef = (id: string) => `commitment:${id}`;
const planRef = (id: string) => `plan:${id}`;

/**
 * Each date in `before` that starts a pay month after `pm`, by its natural date or where it shows, to its new start. A
 * month moved later can show ahead with its natural date gone. What's on that date has happened, so it stays.
 */
function startMoves(before: EngineState, after: EngineState, pm: number, upTo: Ymd, today: Ymd): Map<Ymd, Ymd> {
  const moves = new Map<Ymd, Ymd>();
  const shownAt = new Map<Ymd, Ymd>();
  const ahead = naturalStarts(after);
  for (const { natural, pm: at } of naturalStarts(before)) {
    const to = ahead.next();
    if (to.done) break;
    const shown = shownOf(before, natural);
    if ((natural > upTo && shown > upTo) || at > MAX_PM) break;
    if (at <= pm) continue;
    if (natural > today || shown <= today) moves.set(natural, to.value.natural);
    shownAt.set(shown, to.value.natural);
  }
  for (const [shown, to] of shownAt) if (!moves.has(shown)) moves.set(shown, to);
  return moves;
}

/** The natural starts past `pm`, as far as `upTo`. */
function startsAhead(state: EngineState, pm: number, upTo: Ymd): Set<Ymd> {
  const starts = new Set<Ymd>();
  for (const { natural, pm: at } of naturalStarts(state)) {
    if (natural > upTo || at > MAX_PM) break;
    if (at > pm) starts.add(natural);
  }
  return starts;
}

/** The payday entry that left a row where it is, if any: its newest anchor gives the date the row is on now. */
function leftBy(state: EngineState): (ref: string, from: Ymd) => Payday | null {
  const newest = new Map<string, { was: Ymd; payday: Payday }>();
  for (const payday of state.paydays) for (const { ref, was } of payday.anchors) newest.set(ref, { was, payday });
  return (ref, from) => {
    const anchor = newest.get(ref);
    return anchor?.was === from ? anchor.payday : null;
  };
}

/**
 * Where a date goes. `to` is the new start it would go to, if any. If there's none, or going there would take it past
 * its Until, or onto or past a date of its own name that's staying and so change which of them counts, it goes back to
 * `was`, its date before any change being replaced. That's the date itself when nothing is being replaced. An Until set
 * since can stop it going back too, and then it stays where it is. `rivals` are the rows of its name going to the same
 * date: two can't share one, so the nearer takes it, or else the later, and they stay in order.
 */
function placed(
  to: Ymd | undefined,
  from: Ymd,
  was: Ymd,
  until: Ymd | null,
  staying: readonly Ymd[],
  rivals: readonly Ymd[],
): Ymd {
  const back = until && was > until ? from : was;
  if (!to || (until && to > until)) return back;
  const inTheWay = (other: Ymd) => (from < to ? other > from && other <= to : other >= to && other < from);
  const nearer = (other: Ymd) => (from < to ? other > from : inTheWay(other));
  return staying.some(inTheWay) || rivals.some(nearer) ? back : to;
}

const fromsOf = (draft: Draft) => [
  ...draft.sources.flatMap((source) => source.steps.map((step) => step.from)),
  ...draft.commitments.map((row) => row.from),
  ...draft.plan.map((row) => row.from),
];

/** One row being re-anchored. `refAt` names it on a date, and `to` is the new start it would go to. */
type Placing = { refAt: (date: Ymd) => string; from: Ymd; was: Ymd; until: Ymd | null; to: Ymd | undefined };

/**
 * Where each row of a family goes. Placed one by one, two can still meet on a date: one going back to where another is
 * staying or going, or two going back to one. Then a row already on it keeps it, or else the nearer, or else the later,
 * as with rivals, and the other keeps the date it's on. That doesn't depend on the order they're read in. No two are on
 * one date now, so even with every row keeping its date there would still be none.
 */
function settled(family: readonly Placing[]): Ymd[] {
  const dates = family.map((row) => {
    const staying = family.filter((other) => !other.to).map((other) => other.was);
    const rivals = family.filter((other) => other !== row && other.to === row.to).map((other) => other.from);
    return placed(row.to, row.from, row.was, row.until, staying, rivals);
  });
  const away = (i: number) => Math.abs(daysBetween(family[i].from, dates[i]));
  for (;;) {
    const meeting = family.flatMap((row, i) => {
      const met = dates[i] !== row.from && dates.some((date, k) => k !== i && date === dates[i]);
      return met ? [i] : [];
    });
    if (meeting.length === 0) return dates;
    const giving = meeting.reduce((a, b) => {
      const farther = away(b) > away(a) || (away(b) === away(a) && family[b].from < family[a].from);
      return farther ? b : a;
    });
    dates[giving] = family[giving].from;
  }
}

/**
 * Moves what counts from a pay month as the starts go from `before` to `after`, for pay months past `pm`. `undone` is
 * the same rows with the replaced changes taken back, so each row's anchor keeps its first date, and `base` is the
 * starts with those changes taken off. A row one of them left where it was goes as if that change had never been.
 */
function reanchor(
  draft: Draft,
  undone: Draft,
  before: EngineState,
  base: EngineState,
  after: EngineState,
  pm: number,
  today: Ymd,
): { draft: Draft; anchors: Anchor[] } {
  const upTo = [...fromsOf(draft), ...fromsOf(undone)].reduce((latest, from) => (from > latest ? from : latest), "");
  const moves = startMoves(before, after, pm, upTo, today);
  const movesFromBase = startMoves(base, after, pm, upTo, today);
  const newStarts = startsAhead(after, pm, upTo);
  const left = leftBy(before);
  const anchors: Anchor[] = [];

  const newStart = (ref: string, from: Ymd, was: Ymd) => {
    const by = left(ref, from);
    if (!by) return moves.get(from);
    return base.paydays.includes(by) ? undefined : movesFromBase.get(was);
  };
  const placing = (refAt: Placing["refAt"], from: Ymd, was: Ymd, until: Ymd | null): Placing => ({
    refAt,
    from,
    was,
    until,
    to: newStart(refAt(from), from, was),
  });
  const place = (row: Placing, family: readonly Placing[]) => {
    const at = settled(family)[family.indexOf(row)];
    // Left there: it couldn't go to its new start, or it was already on one of the new starts.
    const leftThere = at !== row.to && (row.to !== undefined || newStarts.has(at));
    if (at !== row.was || leftThere) anchors.push({ ref: row.refAt(at), was: row.was });
    return at;
  };

  const sources = draft.sources.map((source, s) => {
    const first = firstFrom(source);
    const refAt = (date: Ymd) => stepRef(source.id, date);
    const family = source.steps.map((step, i) => {
      const row = placing(refAt, step.from, undone.sources[s].steps[i].from, source.until);
      return step.from === first ? { ...row, to: undefined } : row;
    });
    return {
      ...source,
      steps: source.steps.map((step, i) => (step.from === first ? step : { ...step, from: place(family[i], family) })),
    };
  });
  const commitmentRows = draft.commitments.map((row, i) =>
    placing(() => commitmentRef(row.id), row.from, undone.commitments[i].from, row.until),
  );
  const commitments = draft.commitments.map((row, i) => {
    const family = commitmentRows.filter((_, k) => nameKey(draft.commitments[k].what) === nameKey(row.what));
    return { ...row, from: place(commitmentRows[i], family) };
  });
  const planRows = draft.plan.map((row, i) => placing(() => planRef(row.id), row.from, undone.plan[i].from, null));
  const plan = draft.plan.map((row, i) => ({ ...row, from: place(planRows[i], planRows) }));
  return { draft: { ...draft, sources, commitments, plan }, anchors };
}

function putBack(draft: Draft, anchors: readonly Anchor[], gone: Ymd): Draft {
  const was = new Map(anchors.map((anchor) => [anchor.ref, anchor.was]));
  const back = <Row extends { from: Ymd }>(row: Row, ref: string): Row => {
    const from = was.get(ref);
    return from && row.from > gone ? { ...row, from } : row;
  };
  return {
    ...draft,
    sources: draft.sources.map((source) => ({
      ...source,
      steps: source.steps.map((step) => back(step, stepRef(source.id, step.from))),
    })),
    commitments: draft.commitments.map((row) => back(row, commitmentRef(row.id))),
    plan: draft.plan.map((row) => back(row, planRef(row.id))),
  };
}

/**
 * Undoes payday changes, newest first, since a later one moved what an earlier one had already moved. A From on a date up
 * to `gone` stays where it is.
 */
const undoPaydays = (draft: Draft, paydays: readonly Payday[], gone: Ymd = ""): Draft =>
  [...paydays].reverse().reduce((undone, payday) => putBack(undone, payday.anchors, gone), draft);

/**
 * When a source's new day first lands: this calendar month only if it hasn't landed this month and the date is still
 * ahead, else next month. A row due but not added yet has landed, since the figures already count it. A date under half
 * a month after a row, in whichever month that fell, waits a month too, so a salary on 30 Nov doesn't come again on
 * 1 Dec.
 */
function firstLanding(facts: CommandFacts, source: RepeatSource, day: MonthDay): Ymd {
  const month = facts.today.slice(0, 8);
  const here = onOrAfter(`${month}01`, day);
  const landed = [
    ...repeatRows(facts, source.id).map(({ row }) => row.date),
    ...expectedRows([source], facts.state, "", facts.today).map((row) => row.date),
  ];
  const first = here > facts.today && !landed.some((date) => date.startsWith(month)) ? here : nextMonth(here, day);
  return landed.some((date) => daysBetween(date, first) < LEAST_DAYS_AFTER_LAST_ROW) ? nextMonth(first, day) : first;
}

/** The pay month with that natural start, or the one under way when there's none. */
function pmAt(state: EngineState, natural: Ymd | undefined, today: Ymd): number {
  if (natural) {
    for (const start of naturalStarts(state)) {
      if (start.natural === natural) return start.pm;
      if (start.natural > natural) break;
    }
  }
  return currentPm(state, today);
}

const startAfter = (state: EngineState, natural: Ymd): Ymd | null => {
  for (const start of naturalStarts(state)) if (start.natural > natural) return start.natural;
  return null;
};

/**
 * The pay months' day changes. Only what's ahead moves: the pay month under way runs on to the new day's first date, and
 * moves ahead are dropped. A new day of this source that hasn't landed is replaced, not followed.
 */
function changePayday(facts: CommandFacts, source: RepeatSource, day: MonthDay): Draft {
  const { state: now, today } = facts;
  const pm = currentPm(now, today);
  const after = naturalStart(now, pm);
  const replaced = now.paydays.filter(
    (payday, i) => i > 0 && payday.sourceId === source.id && shownOf(now, payday.from) > today,
  );
  const before: EngineState = { ...now, paydays: now.paydays.filter((payday) => !replaced.includes(payday)) };

  const landing = firstLanding(facts, source, day);
  const from = landing > after ? landing : nextMonth(landing, day);
  const moved = Object.fromEntries(Object.entries(now.moved).filter(([natural]) => natural <= after));
  const entry: Payday = { from, day, sourceId: source.id, after, anchors: [] };
  // No entry when the old chain already says this: going back to the day it was on.
  const needed = paydayInForce(before) !== day || startAfter(before, after) !== from;
  const next: EngineState = { ...before, moved, paydays: needed ? [...before.paydays, entry] : before.paydays };

  const draft = draftOf(facts);
  // What the replaced change put on a date now gone has happened, so that stays too.
  const anchored = reanchor(draft, undoPaydays(draft, replaced, today), now, before, next, pm, today);
  const state: EngineState = needed
    ? { ...next, paydays: [...before.paydays, { ...entry, anchors: anchored.anchors }] }
    : next;
  return { ...anchored.draft, state };
}

const find = (facts: CommandFacts, id: string): RepeatSource | string =>
  facts.sources.find((source) => source.id === id) ?? "That money isn't here any more.";

function findActive(facts: CommandFacts, id: string): RepeatSource | string {
  const source = find(facts, id);
  if (typeof source === "string") return source;
  return source.until ? `${source.name} has stopped.` : source;
}

function amountProblem(amount: Sen, least: Sen, currency?: string | null): string | null {
  if (!Number.isSafeInteger(amount)) return `Enter an amount in ${currencyOf(currency).unit}.`;
  if (amount < least) return `At least ${senText(least, { currency })} a month.`;
  if (amount > MAX_A_MONTH) return `No more than ${senText(MAX_A_MONTH, { currency })} a month.`;
  return null;
}

/** A pay-month start the When wheel offers, by its natural date or where it shows. It never goes before the first. */
function wheelStart(facts: CommandFacts, from: Ymd): { pm: number; natural: Ymd; shown: Ymd } | null {
  const current = currentPm(facts.state, facts.today);
  for (const { natural, pm } of naturalStarts(facts.state)) {
    if (pm > current + WHEEL_AHEAD) break;
    if (pm < current - WHEEL_BACK) continue;
    const shown = shownOf(facts.state, natural);
    if (natural === from || shown === from) return { pm, natural, shown };
  }
  return null;
}

const nextPayday = (facts: CommandFacts) => dayMonth(shownStart(facts.state, currentPm(facts.state, facts.today) + 1));

const pickAPayday = (facts: CommandFacts) => `Pick a payday. The next one is ${nextPayday(facts)}.`;

/**
 * The natural date a new amount counts from: a pay-month start the wheel offers or the source's first date. Anything
 * else was never offered, so it's refused with the next payday.
 */
function stepStart(facts: CommandFacts, source: RepeatSource, from: Ymd): Ymd | { refusal: string } {
  const first = firstFrom(source);
  if (from === first) return first;
  const natural = wheelStart(facts, from)?.natural;
  if (!natural) return { refusal: pickAPayday(facts) };
  if (natural < first) return { refusal: `${source.name} starts on ${dayMonth(first)}. Pick that day or later.` };
  return natural;
}

function newAmount(facts: CommandFacts, command: Extract<MoneyCommand, { kind: "newAmount" }>, actor: Actor) {
  const source = findActive(facts, command.sourceId);
  if (typeof source === "string") return refuse(source);
  const problem = amountProblem(command.amount, source.startsPayMonth ? LEAST_SALARY : LEAST_SIDE_MONEY, facts.state.currency);
  if (problem) return refuse(problem);
  const from = stepStart(facts, source, command.from);
  if (typeof from !== "string") return refuse(from.refusal);
  if (amountOn(source, from) === command.amount) return settle(facts, draftOf(facts), actor, source.name);
  const steps = [...source.steps.filter((step) => step.from !== from), { from, amount: command.amount }].sort((a, b) =>
    a.from < b.from ? -1 : 1,
  );
  return settle(facts, withSource(draftOf(facts), { ...source, steps }), actor, source.name);
}

const isMonthDay = (day: MonthDay) => day === "last" || (Number.isInteger(day) && day >= 1 && day <= 31);

function newDay(facts: CommandFacts, command: Extract<MoneyCommand, { kind: "newDay" }>, actor: Actor) {
  const source = findActive(facts, command.sourceId);
  if (typeof source === "string") return refuse(source);
  if (!isMonthDay(command.day)) return refuse("Pick a day of the month.");
  if (command.day === source.day) return settle(facts, draftOf(facts), actor, source.name);

  if (source.startsPayMonth) {
    const draft = changePayday(facts, source, command.day);
    const moved = { ...(draft.sources.find((s) => s.id === source.id) ?? source), day: command.day };
    // Its next row is the next start ahead, or one still owed from before: the starts behind don't change.
    const under = naturalStart(facts.state, currentPm(facts.state, facts.today));
    const owed = source.nextNatural && source.nextNatural <= under ? addDays(source.nextNatural, -1) : under;
    const next = nextDue(moved, draft.state, owed)?.natural ?? null;
    return settle(facts, withSource(draft, { ...moved, nextNatural: next }), actor, source.name);
  }

  // A side source's dates are its own. What's due goes in on the old day, since the new one no longer falls on it.
  const owed = source.nextNatural ? expectedRows([source], facts.state, source.nextNatural, facts.today) : [];
  const moved = { ...source, day: command.day };
  const next = nextDue(moved, facts.state, addDays(firstLanding(facts, source, command.day), -1))?.natural ?? null;
  const draft = {
    ...withSource(draftOf(facts), { ...moved, nextNatural: next }),
    rows: owed.map((row) => addedRow(source, row.natural, row.date, row.amount)),
  };
  return settle(facts, draft, actor, source.name);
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

/** The moves still on a start. A date the starts have left has no pay month to move. */
function movesOnStarts(state: EngineState): EngineState["moved"] {
  const dates = Object.keys(state.moved);
  if (dates.length === 0) return state.moved;
  const last = dates.reduce((latest, date) => (date > latest ? date : latest));
  const starts = new Set<Ymd>();
  for (const { natural, pm } of naturalStarts(state)) {
    if (natural > last || pm > MAX_PM) break;
    starts.add(natural);
  }
  return Object.fromEntries(Object.entries(state.moved).filter(([natural]) => starts.has(natural)));
}

/** Only a source that has never come in can go. The payday it set goes with it, and what that moved goes back. */
function removeSource(facts: CommandFacts, command: Extract<MoneyCommand, { kind: "removeSource" }>, actor: Actor) {
  const source = facts.sources.find((s) => s.id === command.sourceId);
  if (!source) return settle(facts, draftOf(facts), actor, "");
  if (repeatRows(facts, source.id).length > 0) {
    return refuse(`${source.name} has come in already. Say when it stopped instead.`);
  }
  const { state: now } = facts;
  const set = now.paydays.filter((payday, i) => i > 0 && payday.sourceId === source.id);
  const left: EngineState = { ...now, paydays: now.paydays.filter((payday) => !set.includes(payday)) };
  const state: EngineState = set.length ? { ...left, moved: movesOnStarts(left) } : left;
  // The starts differ from the pay month the first of them followed, even if that has since passed. A source that set
  // no payday changes no start, so nothing moves.
  const draft = draftOf(facts);
  const followed = pmAt(now, set[0]?.after, facts.today);
  const back = set.length
    ? reanchor(draft, undoPaydays(draft, set), now, state, state, followed, facts.today).draft
    : draft;
  const kept = back.sources.filter((s) => s.id !== source.id);
  return settle(facts, { ...back, state, sources: kept }, actor, source.name);
}

function addSource(facts: CommandFacts, command: Extract<MoneyCommand, { kind: "addSource" }>, actor: Actor) {
  const { amount, day, from } = command;
  const name = command.name.trim();
  if (!name) return refuse("Say what it is.");
  const clash = facts.sources.find((s) => !s.until && nameKey(s.name) === nameKey(name));
  if (clash) {
    const [step, ...rest] = clash.steps;
    const again = clash.day === day && rest.length === 0 && step?.from === from && step.amount === amount;
    if (again) return settle(facts, draftOf(facts), actor, clash.name);
    return refuse(`You already have ${clash.name}. Tap it to change the amount.`);
  }
  if (facts.sources.some((s) => s.id === command.id)) return refuse("That money is already here.");
  if (amount < LEAST_SIDE_MONEY) return refuse(`Enter an amount in ${currencyOf(facts.state.currency).unit}.`);
  const problem = amountProblem(amount, LEAST_SIDE_MONEY, facts.state.currency);
  if (problem) return refuse(problem);
  // Past the last day the dates can't run on in four digits, so a walk to it would never arrive.
  if (!isDay(from) || from > LAST_DAY) return refuse("Pick the day it starts.");
  const floor = shownStart(facts.state, 0);
  if (from < floor) return refuse(`Pick ${dayMonth(floor)} or later.`);
  if (!isMonthDay(day)) return refuse("Pick a day of the month.");

  const source: RepeatSource = {
    id: command.id,
    name,
    day,
    startsPayMonth: !facts.sources.some((s) => s.startsPayMonth && !s.until),
    steps: [{ from, amount }],
    until: null,
    nextNatural: null,
  };
  const draft = source.startsPayMonth ? changePayday(facts, source, day) : draftOf(facts);
  // Facts can be late: each date already passed gets its row now, on the source's own day.
  const rows: MoneyInInsert[] = [];
  for (let natural = onOrAfter(from, day); natural <= facts.today; natural = nextMonth(natural, day)) {
    rows.push(addedRow(source, natural, landsOn(source, draft.state, natural), amount));
  }
  // A starter lands on a start ahead. If the month under way was moved earlier, its natural start is after today and
  // isn't one.
  const under = naturalStart(draft.state, currentPm(draft.state, facts.today));
  const passed = source.startsPayMonth && under > facts.today ? under : facts.today;
  const nextNatural = nextDue(source, draft.state, passed)?.natural ?? null;
  const sources = [...draft.sources, { ...source, nextNatural }];
  return settle(facts, { ...draft, sources, rows }, actor, name);
}

// ---- commitments ----------------------------------------------------------------------------------------------------
// Rows are never overwritten by a change. A new amount or day is a new row from its date, and the rows before it keep
// what they were. Each name has one end, its newest row's.

const isRealDay = (day: Ymd) => isDay(day) && day <= LAST_DAY;

const isCommitmentAmount = (amount: Sen | null) =>
  amount !== null && Number.isSafeInteger(amount) && amount >= LEAST_COMMITMENT;

const sameName = (what: string) => (row: CommitmentRow) => nameKey(row.what) === nameKey(what);

const newestOf = (rows: readonly CommitmentRow[], what: string): CommitmentRow | null =>
  rows.filter(sameName(what)).reduce<CommitmentRow | null>((newest, row) => {
    return !newest || row.from > newest.from ? row : newest;
  }, null);

const withRow = (rows: readonly CommitmentRow[], id: string, values: Partial<CommitmentRow>) =>
  rows.map((row) => (row.id === id ? { ...row, ...values } : row));

const endsBeforeItStarts = (rows: readonly CommitmentRow[]) => rows.some((row) => row.until && row.until < row.from);

function endProblem({ until }: CommitmentEnd): string | null {
  return until && !isRealDay(until) ? "Pick the day it ends." : null;
}

/** A name stops from `from`: what starts then or later goes, and the row running up to it ends the day before. */
function removedFrom(rows: readonly CommitmentRow[], what: string, from: Ymd): CommitmentRow[] {
  const kept = rows.filter((row) => !(sameName(what)(row) && row.from >= from));
  const running = newestOf(kept, what);
  if (!running || (running.until && running.until < from)) return kept;
  return withRow(kept, running.id, { until: addDays(from, -1) });
}

function changeCommitments(
  facts: CommandFacts,
  command: Extract<MoneyCommand, { kind: "changeCommitments" }>,
  actor: Actor,
) {
  const start = wheelStart(facts, command.from);
  if (!start) return refuse(pickAPayday(facts));

  const seen = new Set<string>();
  for (const row of command.rows) {
    const what = row.what.trim();
    if (!what) return refuse("Give it a name, like Insurance.");
    if (seen.has(nameKey(what))) return refuse(`${what} is already on the list.`);
    seen.add(nameKey(what));
    if (!isCommitmentAmount(row.amount)) return refuse(`Enter an amount in ${currencyOf(facts.state.currency).unit}.`);
    if (!isMonthDay(row.day)) return refuse("Pick a day of the month.");
  }
  const gone = new Set(command.removed.map(nameKey));
  for (const { what } of [...command.rows, ...command.ends]) {
    if (gone.has(nameKey(what))) return refuse(`${what.trim()} can't be changed and removed at once.`);
  }

  // What the person was looking at: the rows in effect at the next pay month's start. A name that had ended by then
  // wasn't on the list, so bringing it back starts a new run.
  const next = shownStart(facts.state, currentPm(facts.state, facts.today) + 1);
  const listed = inEffectOn(facts.commitments, next);
  const newEnds = new Map(command.ends.map((end) => [nameKey(end.what), end.until]));

  let rows: readonly CommitmentRow[] = facts.commitments;
  const onTheDate = (what: string) => rows.find((row) => sameName(what)(row) && row.from === start.shown);

  for (const end of command.ends) {
    const problem = endProblem(end);
    if (problem) return refuse(problem);
    const key = nameKey(end.what);
    const change = command.rows.find((row) => nameKey(row.what) === key);
    const newest = newestOf(rows, end.what);
    if (!newest && !change) return refuse(`${end.what.trim()} isn't in your commitments.`);
    if (!newest || (change && !listed.has(key))) continue;
    // Asked again, the row on this date already says all of it.
    const here = onTheDate(end.what);
    const again = here?.until === end.until && here?.amount === change?.amount && here?.day === change?.day;
    if (!again) rows = withRow(rows, newest.id, { until: end.until });
  }

  const before = inEffectOn(rows, start.shown);
  for (const change of command.rows) {
    const key = nameKey(change.what);
    const prev = before.get(key);
    const here = onTheDate(change.what);
    const newest = newestOf(rows, change.what);
    // A name that wasn't on the list is a new run: its newest row doesn't have this end yet, and this row takes it.
    const runEnd = newEnds.has(key) && newest?.until !== newEnds.get(key) ? { until: newEnds.get(key) ?? null } : {};
    if (prev && prev.amount === change.amount && prev.day === change.day) {
      rows = withRow(rows, prev.id, runEnd);
    } else if (here) {
      rows = withRow(rows, here.id, { amount: change.amount, day: change.day, ...runEnd });
    } else {
      const kept = (listed.has(key) ? newest?.until : null) ?? prev?.until ?? null;
      const until = newEnds.has(key) ? (newEnds.get(key) ?? null) : kept;
      const what = newest?.what ?? change.what.trim();
      const { amount, day } = change;
      rows = [...rows, { id: `commitment:${key}:${start.shown}`, what, amount, day, from: start.shown, until }];
    }
  }
  for (const what of command.removed) rows = removedFrom(rows, what, start.shown);

  if (endsBeforeItStarts(rows)) return refuse("It can't end before it starts.");
  const names = [...command.rows.map((row) => row.what), ...command.removed, ...command.ends.map((end) => end.what)];
  const said = names.map((name) => newestOf(facts.commitments, name)?.what ?? name.trim());
  return settle(facts, { ...draftOf(facts), commitments: rows }, actor, andList([...new Set(said)]));
}

function changeEnds(facts: CommandFacts, command: Extract<MoneyCommand, { kind: "changeEnds" }>, actor: Actor) {
  let rows: readonly CommitmentRow[] = facts.commitments;
  for (const end of command.ends) {
    const problem = endProblem(end);
    if (problem) return refuse(problem);
    const newest = newestOf(rows, end.what);
    if (!newest) return refuse(`${end.what.trim()} isn't in your commitments.`);
    rows = withRow(rows, newest.id, { until: end.until });
  }
  if (endsBeforeItStarts(rows)) return refuse("It can't end before it starts.");
  const what = andList(command.ends.map((end) => newestOf(rows, end.what)?.what ?? ""));
  return settle(facts, { ...draftOf(facts), commitments: rows }, actor, what);
}

const ROW_GONE = "That row isn't here any more.";
const DATE_TAKEN = "That date already has a row.";
const CANT_COME_BACK = "That row can't come back now.";

/** A date a person has now typed isn't the one a payday change moved, so undoing that change leaves it where it is. */
const forgetAnchor = (state: EngineState, ref: string): EngineState => ({
  ...state,
  paydays: state.paydays.map((payday) => ({
    ...payday,
    anchors: payday.anchors.filter((anchor) => anchor.ref !== ref),
  })),
});

function fixCommitment(facts: CommandFacts, command: Extract<MoneyCommand, { kind: "fixCommitment" }>, actor: Actor) {
  const row = facts.commitments.find((candidate) => candidate.id === command.id);
  if (!row) return refuse(ROW_GONE);
  const what = command.what.trim();
  const { amount, day, from, until } = command;
  if (!what) return refuse("Give it a name.");
  if (!isCommitmentAmount(amount)) return refuse(`Enter an amount in ${currencyOf(facts.state.currency).unit}.`);
  if (!isMonthDay(day)) return refuse("Pick a day of the month.");
  if (!isRealDay(from)) return refuse("Pick the day it starts.");
  if (until && !isRealDay(until)) return refuse("Pick the day it ends.");
  // A row that stays where it is, by name and date, takes no date from another. So it can always be corrected.
  const movesInto = from !== row.from || !sameName(what)(row);
  const clash = facts.commitments.some((other) => other !== row && sameName(what)(other) && other.from === from);
  if (movesInto && clash) return refuse(DATE_TAKEN);

  const commitments = withRow(facts.commitments, row.id, { what, amount, day, from, until });
  if (endsBeforeItStarts(commitments)) return refuse("It can't end before it starts.");
  const state = from === row.from ? facts.state : forgetAnchor(facts.state, commitmentRef(row.id));
  return settle(facts, { ...draftOf(facts), state, commitments }, actor, what);
}

// ---- the Plan -------------------------------------------------------------------------------------------------------
// What a person means to save each pay month, by its natural date. Facts can be late; intentions can't.

const PLAN = "Plan";
/** The most a pay month's savings can be, in sen: setup's largest salary. */
const MAX_SAVE = 100_000 * 100;

const saveProblem = (save: number) =>
  Number.isInteger(save) && save >= 0 && save <= MAX_SAVE ? null : "Enter how much to save each month.";

function planStart(facts: CommandFacts, from: Ymd): Ymd | { refusal: string } {
  const start = wheelStart(facts, from);
  if (!start) return { refusal: pickAPayday(facts) };
  if (start.pm <= currentPm(facts.state, facts.today)) {
    return { refusal: `Your savings can only change from your next payday, ${nextPayday(facts)}.` };
  }
  return start.natural;
}

/** A Plan row with this amount: a row from before revision 10 drops its share as it takes one. */
const withSave = (row: PlanRow, save: Sen): PlanRow => ({ id: row.id, from: row.from, save });

function changeSave(facts: CommandFacts, command: Extract<MoneyCommand, { kind: "changeSave" }>, actor: Actor) {
  const { save } = command;
  const problem = saveProblem(save);
  if (problem) return refuse(problem);
  const from = planStart(facts, command.from);
  if (typeof from !== "string") return refuse(from.refusal);
  if (planOn(facts.plan, from)?.save === save) return settle(facts, draftOf(facts), actor, PLAN);
  const here = facts.plan.some((row) => row.from === from);
  const plan = here
    ? facts.plan.map((row) => (row.from === from ? withSave(row, save) : row))
    : [...facts.plan, { id: `plan:${from}`, from, save }];
  return settle(facts, { ...draftOf(facts), plan }, actor, PLAN);
}

function fixPlan(facts: CommandFacts, command: Extract<MoneyCommand, { kind: "fixPlan" }>, actor: Actor) {
  const { id, save } = command;
  const row = facts.plan.find((candidate) => candidate.id === id);
  if (!row) return refuse(ROW_GONE);
  const problem = saveProblem(save);
  if (problem) return refuse(problem);

  const shown = shownOf(facts.state, row.from);
  if (!command.from || command.from === row.from || command.from === shown) {
    const plan = facts.plan.map((other) => (other === row ? withSave(other, save) : other));
    return settle(facts, { ...draftOf(facts), plan }, actor, PLAN);
  }
  if (shown <= facts.today) return refuse("That row has started, so only its amount can change.");
  const from = planStart(facts, command.from);
  if (typeof from !== "string") return refuse(from.refusal);
  if (facts.plan.some((other) => other !== row && other.from === from)) return refuse(DATE_TAKEN);
  const plan = facts.plan.map((other) => (other === row ? { ...withSave(other, save), from } : other));
  return settle(facts, { ...draftOf(facts), state: forgetAnchor(facts.state, planRef(id)), plan }, actor, PLAN);
}

// ---- deleting a row, with Undo --------------------------------------------------------------------------------------

/** The pay months so far that a commitment row left in, by name. Two can share a name after a new day. */
function monthsPaidIn(facts: CommandFacts, id: string): string[] {
  const months = new Set<string>();
  for (let pm = 0; pm <= currentPm(facts.state, facts.today); pm += 1) {
    const { from, to } = pmInfo(facts.state, pm);
    if (commitmentEvents(facts.commitments, from, to).some((event) => event.row.id === id)) months.add(monthShort(to));
  }
  return [...months];
}

function deleteRow(facts: CommandFacts, { table, id }: Extract<MoneyCommand, { kind: "deleteRow" }>, actor: Actor) {
  const draft = draftOf(facts);
  if (table === "plan") {
    const row = facts.plan.find((candidate) => candidate.id === id);
    if (!row) return { ...settle(facts, draft, actor, PLAN), recounts: [] };
    if (!facts.plan.some((other) => other.from < row.from))
      return refuse("The first row of your Plan can't be deleted.");
    const plan = facts.plan.filter((other) => other !== row);
    // A Plan row sets the aim, and Kept doesn't read that.
    return { ...settle(facts, { ...draft, plan }, actor, PLAN), recounts: [] };
  }
  const row = facts.commitments.find((candidate) => candidate.id === id);
  if (!row) return { ...settle(facts, draft, actor, ""), recounts: [] };
  const commitments = facts.commitments.filter((other) => other !== row);
  return { ...settle(facts, { ...draft, commitments }, actor, row.what), recounts: monthsPaidIn(facts, id) };
}

function restoreRow(facts: CommandFacts, { table, id }: Extract<MoneyCommand, { kind: "restoreRow" }>, actor: Actor) {
  const draft = draftOf(facts);
  if (table === "plan") {
    if (facts.plan.some((row) => row.id === id)) return settle(facts, draft, actor, PLAN);
    const row = facts.trashed.plan.find((candidate) => candidate.id === id);
    if (!row) return refuse(CANT_COME_BACK);
    if (facts.plan.some((other) => other.from === row.from)) return refuse(DATE_TAKEN);
    return settle(facts, { ...draft, plan: [...facts.plan, row] }, actor, PLAN);
  }
  if (facts.commitments.some((row) => row.id === id)) return settle(facts, draft, actor, "");
  const row = facts.trashed.commitments.find((candidate) => candidate.id === id);
  if (!row) return refuse(CANT_COME_BACK);
  if (facts.commitments.some((other) => sameName(row.what)(other) && other.from === row.from))
    return refuse(DATE_TAKEN);
  return settle(facts, { ...draft, commitments: [...facts.commitments, row] }, actor, row.what);
}

// ---- moving a pay month's start --------------------------------------------------------------------------------------
// That month only. Its row goes with it and keeps its amount, the next payday stays as set, and steps and the Plan still
// read its natural date.

const isStarter = (facts: CommandFacts, sourceId: string) =>
  facts.sources.some((source) => source.id === sourceId && source.startsPayMonth);

/** The rows that go with a pay month's start: its starter row, the row's top-ups, and any one-off still on its date. */
function rowsOnStart(facts: CommandFacts, natural: Ymd, shown: Ymd): string[] {
  const dateOf = (id: string) => facts.moneyIn.find((row) => row.id === id)?.date;
  return facts.postings
    .filter((p) => p.kind === "repeat" && p.natural === natural && isStarter(facts, p.sourceId))
    .flatMap(({ recordId }) => [
      recordId,
      ...facts.postings
        .filter((p) => p.of === recordId && (p.kind === "topup" || dateOf(p.recordId) === shown))
        .map((p) => p.recordId),
    ])
    .filter((id) => dateOf(id) !== undefined);
}

/**
 * The first row of the first pay month that wouldn't move with its start: a row past it would count in no pay month, as
 * none comes before. A row already before the start has nothing to lose, and one due but not added yet counts as added.
 */
function firstRowStaying(facts: CommandFacts, natural: Ymd, shown: Ymd): Ymd | null {
  const moving = rowsOnStart(facts, natural, shown);
  const due = expectedRows(facts.sources, facts.state, shown, facts.today);
  const dates = [
    ...facts.moneyIn.filter((row) => !moving.includes(row.id)).map((row) => row.date),
    ...facts.spending.map((row) => row.date),
    ...due.filter((row) => row.natural !== natural || !isStarter(facts, row.sourceId)).map((row) => row.date),
  ].filter((date) => date >= shown);
  return dates.length ? dates.reduce((soonest, date) => (date < soonest ? date : soonest)) : null;
}

/**
 * The dates a pay month's start can move to, which are the wheel's, and what its line says will change. It stays between
 * its neighbours, the month under way can't start after today, and the next one can't start by today. The month before
 * the first is only a floor, a month back from her last payday.
 */
export function moveBounds(facts: CommandFacts, pm: number): { first: Ymd; last: Ymd; changes: string } {
  const { state, today } = facts;
  const current = currentPm(state, today);
  const natural = naturalStart(state, pm);
  const before = pm > 0 ? shownStart(state, pm - 1) : onOrBefore(addDays(natural, -1), state.paydays[0].day);
  let first = addDays(before, 1);
  let last = addDays(shownStart(state, pm + 1), -1);
  if (pm === current && last > today) last = today;
  if (pm === current + 1 && first <= today) first = addDays(today, 1);
  const staying = pm === 0 ? firstRowStaying(facts, natural, shownOf(state, natural)) : null;
  if (staying && staying < last) last = staying;
  const kept = keptTouched(facts, pm);
  return { first, last, changes: kept && `${kept} changes too.` };
}

function moveStart(facts: CommandFacts, { pm, date }: Extract<MoneyCommand, { kind: "moveStart" }>, actor: Actor) {
  const { state } = facts;
  if (!Number.isInteger(pm) || pm < 0 || pm > MAX_PM) return refuse("That pay month isn't here.");
  const natural = naturalStart(state, pm);
  const shown = shownOf(state, natural);
  const rows = rowsOnStart(facts, natural, shown);
  const starter = facts.sources.find((source) => source.startsPayMonth && !source.until);
  const named = facts.moneyIn.find((row) => row.id === rows[0])?.what ?? starter?.name ?? "Your pay month";
  if (date === shown) return settle(facts, draftOf(facts), actor, named);
  if (pm > currentPm(state, facts.today) + WHEEL_AHEAD) {
    return refuse(`You can move a pay month up to ${WHEEL_AHEAD} ahead.`);
  }
  if (!isRealDay(date)) return refuse("Pick a date.");
  const { first, last } = moveBounds(facts, pm);
  if (date < first || date > last) return refuse(`Pick a date from ${dayMonth(first)} to ${dayMonth(last)}.`);

  const others = Object.fromEntries(Object.entries(state.moved).filter(([from]) => from !== natural));
  const moved = date === natural ? others : { ...others, [natural]: date };
  const dates = facts.moneyIn
    .filter((row) => rows.includes(row.id) && row.date !== date)
    .map(({ id }): MoneyInPatch => ({ table: "moneyIn", id, date }));
  return settle(facts, { ...draftOf(facts), state: { ...state, moved }, dates }, actor, named);
}

// ---- it was a different amount ---------------------------------------------------------------------------------------
// A row the app added is never edited. What she really got goes beside it as a one-off of her own, which isn't carried:
// the next row is still what the step says.

function differentAmount(
  facts: CommandFacts,
  { rowId, got, what: said }: Extract<MoneyCommand, { kind: "differentAmount" }>,
  actor: Actor,
) {
  const posting = facts.postings.find((p) => p.recordId === rowId);
  if (!facts.moneyIn.some((row) => row.id === rowId)) return refuse(ROW_GONE);
  if (!posting || posting.kind === "beside") return refuse("You added this row, so you can just correct it.");
  const row = facts.moneyIn.find(({ id }) => id === (posting.kind === "topup" ? posting.of : rowId));
  if (!row) return refuse(ROW_GONE);
  if (!Number.isSafeInteger(got) || got < 0 || got > MOST_GOT) return refuse("Enter what you got.");
  const what = said.trim();
  if (!what) return refuse("Say what it was for.");

  // Live rows only: once a one-off is deleted, saying the same again adds it again.
  const net = facts.postings
    .filter((p) => p.of === row.id)
    .reduce((sum, p) => sum + amountOfRow(facts, p.recordId), row.amount ?? 0);
  const amount = got - net;
  if (amount === 0) return settle(facts, draftOf(facts), actor, row.what);
  const beside: MoneyInInsert = {
    ref: `beside:${row.id}`,
    table: "moneyIn",
    what,
    amount,
    date: row.date,
    posting: { sourceId: posting.sourceId, natural: posting.natural, kind: "beside", of: row.id },
  };
  return settle(facts, { ...draftOf(facts), rows: [beside] }, actor, row.what);
}

function commandResult(facts: CommandFacts, command: MoneyCommand, actor: Actor): CommandResult {
  switch (command.kind) {
    case "newAmount":
      return newAmount(facts, command, actor);
    case "newDay":
      return newDay(facts, command, actor);
    case "stopSource":
      return stopSource(facts, command, actor);
    case "removeSource":
      return removeSource(facts, command, actor);
    case "addSource":
      return addSource(facts, command, actor);
    case "changeCommitments":
      return changeCommitments(facts, command, actor);
    case "changeEnds":
      return changeEnds(facts, command, actor);
    case "changeSave":
      return changeSave(facts, command, actor);
    case "fixCommitment":
      return fixCommitment(facts, command, actor);
    case "fixPlan":
      return fixPlan(facts, command, actor);
    case "deleteRow":
      return deleteRow(facts, command, actor);
    case "restoreRow":
      return restoreRow(facts, command, actor);
    case "moveStart":
      return moveStart(facts, command, actor);
    case "differentAmount":
      return differentAmount(facts, command, actor);
  }
}

const NOT_SAVED = "That would leave your numbers wrong, so nothing changed.";

const writesNothing = ({ inserts, patches, deletes, restores, sources, state, notices }: MoneyEffects) =>
  inserts.length + patches.length + deletes.length + restores.length + sources.length + notices.length === 0 && !state;

/**
 * Works out what a command would write. Nothing is written here. A result the tick would reject is refused, so a state
 * that's already wrong can only be left by a command that puts it right.
 */
export function applyCommand(facts: CommandFacts, command: MoneyCommand, actor: Actor): CommandResult {
  const result = commandResult(facts, command, actor);
  if (!result.ok || writesNothing(result.effects)) return result;
  return audit(applyEffects(facts, result.effects)).length ? refuse(NOT_SAVED) : result;
}

/**
 * The facts once a command's effects are in, as the store will read them back. An inserted row's id stands in for the
 * one the store gives it.
 */
export function applyEffects(facts: CommandFacts, effects: MoneyEffects): CommandFacts {
  const newDates = new Map(
    effects.patches.flatMap((patch) => (patch.table === "moneyIn" ? [[patch.id, patch.date]] : [])),
  );
  const moneyIn = facts.moneyIn.map((row) => {
    const date = newDates.get(row.id);
    return date ? { ...row, date } : row;
  });
  const postings = [...facts.postings];
  const commitments = [...facts.commitments];
  const plan = [...facts.plan];
  // A deleted one-off's posting waits in the trash, so its id isn't free again.
  const taken = new Set([...moneyIn.map((row) => row.id), ...postings.map((posting) => posting.recordId)]);
  for (const row of effects.inserts) {
    if (row.table === "moneyIn") {
      let at = moneyIn.length;
      while (taken.has(`${row.ref}#${at}`)) at += 1;
      const id = `${row.ref}#${at}`;
      taken.add(id);
      moneyIn.push({ id, what: row.what, amount: row.amount, date: row.date });
      postings.push({ recordId: id, ...row.posting });
    } else if (row.table === "commitments") {
      const { ref, table: _, ...values } = row;
      commitments.push({ id: `${ref}#${commitments.length + facts.trashed.commitments.length}`, ...values });
    } else {
      const { ref, table: _, ...values } = row;
      plan.push({ id: `${ref}#${plan.length + facts.trashed.plan.length}`, ...values });
    }
  }
  let sources = [...facts.sources];
  for (const effect of effects.sources) {
    if (effect.op === "delete") sources = sources.filter((source) => source.id !== effect.id);
    else if (sources.some((source) => source.id === effect.source.id)) {
      sources = sources.map((source) => (source.id === effect.source.id ? effect.source : source));
    } else sources.push(effect.source);
  }

  const table = <Row extends { id: string }>(name: LockedTable, rows: readonly Row[], bin: readonly Row[]) => {
    const refs = (list: readonly RowRef[]) => new Set(list.filter((ref) => ref.table === name).map((ref) => ref.id));
    const deleted = refs(effects.deletes);
    const restored = refs(effects.restores);
    const live = rows.map((row) => {
      const patch = effects.patches.find((candidate) => candidate.table === name && candidate.id === row.id);
      if (!patch) return row;
      const { table: _, ...values } = patch;
      return { ...row, ...values };
    });
    return {
      live: [...live.filter((row) => !deleted.has(row.id)), ...bin.filter((row) => restored.has(row.id))],
      bin: [...bin.filter((row) => !restored.has(row.id)), ...live.filter((row) => deleted.has(row.id))],
    };
  };
  const nextCommitments = table("commitments", commitments, facts.trashed.commitments);
  const nextPlan = table("plan", plan, facts.trashed.plan);
  return {
    ...facts,
    state: effects.state ?? facts.state,
    moneyIn,
    postings,
    sources,
    commitments: nextCommitments.live,
    plan: nextPlan.live,
    trashed: { commitments: nextCommitments.bin, plan: nextPlan.bin },
  };
}

/**
 * The scheduled job's one step: the source's next row, once it has landed by today. Exactly one row, for the cursor's
 * natural date, dated where it shows, with its posting, and the cursor on to the next. A natural date that comes to
 * nothing (a stopped source) only moves the cursor. Null when the source has nothing due. The caller posts the notice.
 */
export function postDue(facts: CommandFacts, sourceId: string): MoneyEffects | null {
  const source = facts.sources.find(({ id }) => id === sourceId);
  const natural = source?.nextNatural;
  if (!source || !natural) return null;
  const date = landsOn(source, facts.state, natural);
  if (date > facts.today) return null;
  const amount = amountOn(source, natural);
  const next = nextDue(source, facts.state, natural);
  const inserts: InsertRow[] =
    amount === 0
      ? []
      : [{ ref: "payday", table: "moneyIn", what: source.name, amount, date, posting: { sourceId, natural, kind: "repeat", of: null } }];
  return {
    inserts,
    patches: [],
    deletes: [],
    restores: [],
    sources: [{ op: "set", source: { ...source, nextNatural: next?.natural ?? null }, nextDue: next?.due ?? null }],
    state: null,
    notices: [],
  };
}

// ---- what the When wheel shows ---------------------------------------------------------------------------------------

/** A command with no date yet: the wheel is asking for it. */
export type ChangeDraft =
  | Omit<Extract<MoneyCommand, { kind: "newAmount" }>, "from">
  | Omit<Extract<MoneyCommand, { kind: "changeCommitments" }>, "from">
  | Omit<Extract<MoneyCommand, { kind: "changeSave" }>, "from">
  | Omit<Extract<MoneyCommand, { kind: "fixPlan" }>, "from">;

export type ChangePreview = {
  /** The date to save with: where this pay month shows, or a source's own first date. */
  from: Ymd;
  /** What changes against what stands on that date: "Salary", "RM 3,300 → RM 3,800". */
  tally: readonly { label: string; value: string }[];
  /** A day, in whole ringgit, in the pay month it reads from: the one under way for a date already passed. */
  perDay: Sen;
  /** The same before the change, when that reads differently. */
  perDayWas: Sen | null;
  /** "a day now", "a day from 25 Nov" */
  perDayLabel: string;
  /** The tip on that label. */
  tip: string;
  /** "Until 25 Sep, when RM 3,800 starts." */
  until: string;
  /** "Kept in Sep and Oct changes too.", or why Save is off: "Already RM 3,800 on this date". */
  past: string;
  /** Save is off: it's already like this on this date, or the save would be refused. */
  same: boolean;
};

const byFrom = <Row extends { from: Ymd }>(a: Row, b: Row) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0);

/** What differs between the drafts. `after` is the figures to show if the save's own result won't do. */
type PreviewParts = Pick<ChangePreview, "from" | "tally" | "until"> & {
  already: string | null;
  money: boolean;
  after?: CommandFacts;
};

/** The old figure is the step in effect on the date, or the first step before a source starts. That date replaces it. */
function amountParts(
  facts: CommandFacts,
  { sourceId, amount }: Extract<ChangeDraft, { kind: "newAmount" }>,
  natural: Ymd,
  shown: Ymd,
): PreviewParts {
  const say = senWriters(facts.state.currency);
  const source = facts.sources.find((s) => s.id === sourceId);
  if (!source) return { from: shown, tally: [], until: "", already: null, money: true };
  const first = firstFrom(source);
  const date = natural < first ? first : natural;
  const at = amountOn(source, date);
  const later = [...source.steps].sort(byFrom).find((step) => step.from > date);
  return {
    from: natural < first ? first : shown,
    tally: [{ label: source.name, value: `${say.exact(at)} → ${say.exact(amount)}` }],
    until: later ? `Until ${dayMonth(shownOf(facts.state, later.from))}, when ${say.whole(later.amount)} starts.` : "",
    already: at === amount ? `Already ${say.exact(at)} on this date` : null,
    money: true,
  };
}

function commitmentParts(
  facts: CommandFacts,
  { rows, removed }: Extract<ChangeDraft, { kind: "changeCommitments" }>,
  shown: Ymd,
): PreviewParts {
  const say = senWriters(facts.state.currency);
  // What the list opened on, as the command reads it, and what stands on the date.
  const listed = inEffectOn(facts.commitments, shownStart(facts.state, currentPm(facts.state, facts.today) + 1));
  const at = inEffectOn(facts.commitments, shown);

  const tally: { label: string; value: string }[] = [];
  for (const { what, amount, day } of rows) {
    const base = listed.get(nameKey(what));
    const was = at.get(nameKey(what)) ?? base;
    const label = base?.what ?? what.trim();
    if (!base || !was) tally.push({ label, value: `New, ${say.exact(amount ?? 0)}` });
    else if (base.amount !== amount) tally.push({ label, value: `${say.exact(was.amount ?? 0)} → ${say.exact(amount ?? 0)}` });
    else if (base.day !== day) tally.push({ label, value: `${dayWord(was.day)} → ${dayWord(day)}` });
  }
  for (const what of removed) {
    tally.push({ label: newestOf(facts.commitments, what)?.what ?? what.trim(), value: "Removed" });
  }

  const until = rows.flatMap(({ what }) => {
    const later = facts.commitments
      .filter(sameName(what))
      .sort(byFrom)
      .find((row) => row.from > shown);
    if (!later) return [];
    const lead = rows.length > 1 ? `${what.trim()}: until` : "Until";
    return [`${lead} ${dayMonth(later.from)}, when ${say.whole(later.amount ?? 0)} starts.`];
  });

  const isChange = rows.length + removed.length > 0;
  const standing = rows.every(({ what, amount, day }) => {
    const was = at.get(nameKey(what));
    return was && was.amount === amount && was.day === day;
  });
  const gone = removed.every((what) => !at.has(nameKey(what)));
  const already =
    !isChange || !standing || !gone
      ? null
      : rows.length === 1
        ? `Already ${say.whole(rows[0].amount ?? 0)} on this date`
        : "Already like this on this date";
  return { from: shown, tally, until: until.join(" "), already, money: false };
}

/** The Plan as it would read with this amount on the date, shown even when that date already has a row. */
function saveParts(
  facts: CommandFacts,
  draft: Extract<ChangeDraft, { kind: "changeSave" | "fixPlan" }>,
  natural: Ymd,
  shown: Ymd,
  pm: number,
): PreviewParts {
  const { save } = draft;
  const say = senWriters(facts.state.currency);
  const id = draft.kind === "fixPlan" ? draft.id : planRef(natural);
  const fixing = draft.kind === "fixPlan" ? facts.plan.find((row) => row.id === draft.id) : null;
  const others = facts.plan.filter((row) => row !== fixing);
  const later = [...others].sort(byFrom).find((row) => row.from > natural);
  // What is planned there now, as that pay month counts it: a row from before revision 10 by its share.
  const planned = payMonth(facts, pm).keepAmount;
  const laterWords = later ? (typeof later.save === "number" ? say.whole(later.save) : "the next plan") : "";
  return {
    from: shown,
    tally: fixing?.save === save ? [] : [{ label: "Savings", value: `${say.whole(planned)} → ${say.whole(save)}` }],
    until: later ? `Until ${dayMonth(shownOf(facts.state, later.from))}, when ${laterWords} starts.` : "",
    already: draft.kind === "changeSave" && planOn(facts.plan, natural)?.save === save ? `Already ${say.whole(save)} on this date` : null,
    money: false,
    after: { ...facts, plan: [...others.filter((row) => row.from !== natural), { id, from: natural, save }] },
  };
}

const wholePerDay = ({ free, length }: PayMonthValues): Sen => Math.round(free / length / 100) * 100;

/**
 * What the When wheel shows at a pay month, as it turns: the phone runs this with no network, and the server works it all
 * out again on save. It runs the save's own engine and writes nothing.
 */
export function previewChange(facts: CommandFacts, draft: ChangeDraft, pm: number): ChangePreview {
  const { state, today } = facts;
  const say = senWriters(state.currency);
  const natural = naturalStart(state, pm);
  const shown = shownOf(state, natural);
  const parts =
    draft.kind === "newAmount"
      ? amountParts(facts, draft, natural, shown)
      : draft.kind === "changeCommitments"
        ? commitmentParts(facts, draft, shown)
        : saveParts(facts, draft, natural, shown, pm);
  const result = applyCommand(facts, { ...draft, from: parts.from } as MoneyCommand, "person");
  // Already so on this date, Save is off, so the figures don't move.
  const saved = result.ok && !parts.already ? applyEffects(facts, result.effects) : facts;
  const after = parts.after ?? saved;

  const current = currentPm(state, today);
  const readIn = Math.max(pm, current);
  const was = payMonth(facts, readIn);
  const now = payMonth(after, readIn);
  const gone: string[] = [];
  for (let at = pm; at < current; at += 1) {
    const month = payMonth(facts, at);
    if (payMonth(saved, at).kept !== month.kept) gone.push(monthShort(month.to));
  }
  const figure = parts.money ? `Money in ${say.whole(now.moneyIn)}` : `Commitments ${say.whole(now.commitments)}`;
  const refusal = result.ok ? null : result.refusal;
  return {
    from: parts.from,
    tally: parts.tally,
    perDay: wholePerDay(now),
    perDayWas: wholePerDay(now) === wholePerDay(was) ? null : wholePerDay(was),
    perDayLabel: pm <= current ? "a day now" : `a day from ${dayMonth(parts.from)}`,
    tip: `${dayMonth(now.from)} – ${dayMonth(now.to)}, ${now.length} days\n${figure}, savings ${say.whole(now.keepAmount)}`,
    until: parts.until,
    past: refusal ?? parts.already ?? (gone.length ? `Kept in ${andList(gone)} changes too.` : ""),
    same: refusal !== null || parts.already !== null,
  };
}
