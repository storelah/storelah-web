// Seeded command sequences over three years on a daily clock (template-foundation.md, section 4): pay months with no
// gaps, one repeat row per natural date, net = step on each, daily ticks equal one catch-up, app-row amounts never
// change, pool never above free. Anything a person, Claude or the record routes can do goes in, including what's refused.
import assert from "node:assert/strict";
import { test } from "node:test";

import { audit } from "../src/money/audit";
import {
  currentPm,
  lastPayday,
  MAX_PM,
  naturalStart,
  naturalStarts,
  pmLength,
  shownEnd,
  shownStart,
} from "../src/money/calendar";
import {
  applyCommand,
  applyEffects,
  moveBounds,
  previewChange,
  type Actor,
  type ChangeDraft,
  type CommandFacts,
  type MoneyCommand,
  type MoneyEffects,
} from "../src/money/commands";
import { amountOn, nameKey, nextDue, type RepeatSource } from "../src/money/schedule";
import { payMonth, today } from "../src/money/values";
import { addDays, type MonthDay } from "../src/money/ymd";
import { rm, tickTo } from "./money-fixtures";

const SEEDS = Number(process.env.MONEY_SEEDS ?? 12);
const FIRST_SEED = Number(process.env.MONEY_FIRST_SEED ?? 1);
const DAYS = 3 * 366;

type Dice = {
  below: (n: number) => number;
  pick: <T>(list: readonly T[]) => T;
  chance: (share: number) => boolean;
};

function dice(seed: number): Dice {
  let state = (seed * 2654435761) % 4294967296;
  const below = (n: number) => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return Math.floor((state / 4294967296) * n);
  };
  return { below, pick: (list) => list[below(list.length)], chance: (share) => below(1000) < share * 1000 };
}

const NOT_SAVED = "That would leave your numbers wrong, so nothing changed.";

const NAMES = ["Salary", "Tutoring", "Job", "Rental", "Grab"];
const COMMITMENTS = ["Rent", "Myvi loan", "PTPTN", "To Mum", "Phone"];

const dayOf = (d: Dice): MonthDay => (d.chance(0.08) ? "last" : 1 + d.below(31));

function setUp(d: Dice): CommandFacts {
  const day = dayOf(d);
  const setupOn = addDays("2026-01-01", d.below(330));
  const firstStart = lastPayday(setupOn, day);
  const state = {
    firstStart,
    setupOn,
    paydays: [{ from: firstStart, day, sourceId: "salary", anchors: [] }],
    moved: {},
  };
  const salary: RepeatSource = {
    id: "salary",
    name: "Salary",
    day,
    startsPayMonth: true,
    steps: [{ from: firstStart, amount: rm(3000 + d.below(2000)) }],
    until: null,
    nextNatural: null,
  };
  return {
    today: setupOn,
    state,
    sources: [{ ...salary, nextNatural: nextDue(salary, state, firstStart)?.natural ?? null }],
    moneyIn: [{ id: "first", what: "Salary", amount: salary.steps[0].amount, date: firstStart }],
    postings: [{ recordId: "first", sourceId: "salary", natural: firstStart, kind: "repeat", of: null }],
    spending: [],
    commitments: COMMITMENTS.slice(0, 1 + d.below(4)).map((what, i) => ({
      id: `c${i}`,
      what,
      amount: rm(100 + d.below(400)),
      day: dayOf(d),
      from: firstStart,
      until: null,
    })),
    plan: [{ id: "p0", from: firstStart, save: rm(100 * (1 + d.below(4))) }],
    trashed: { commitments: [], plan: [] },
  };
}

/** A date on a pay month's start, as the wheel sends it, now and then one the wheel wouldn't offer. */
function startDate(d: Dice, facts: CommandFacts, ahead = 7, back = 5): string {
  const current = currentPm(facts.state, facts.today);
  const pm = Math.max(0, current - back + d.below(back + ahead + 1));
  if (d.chance(0.06)) return addDays(facts.today, d.below(120) - 60);
  return d.chance(0.8) ? shownStart(facts.state, pm) : naturalStart(facts.state, pm);
}

const someDate = (d: Dice, facts: CommandFacts) => addDays(facts.today, d.below(500) - 200);

function someCommand(d: Dice, facts: CommandFacts, nextId: () => string): MoneyCommand | null {
  const source = d.pick(facts.sources) as RepeatSource | undefined;
  const sourceId = source?.id ?? "gone";
  const commitment = d.pick(facts.commitments) as CommandFacts["commitments"][number] | undefined;
  const planRow = d.pick(facts.plan);
  switch (d.below(16)) {
    case 0:
    case 1: {
      const first = source ? [...source.steps.map((step) => step.from)].sort()[0] : facts.today;
      const from = d.chance(0.12) ? first : startDate(d, facts);
      return { kind: "newAmount", sourceId, from, amount: rm(1 + d.below(6000)) };
    }
    case 2:
      return { kind: "newDay", sourceId, day: dayOf(d) };
    case 3: {
      const rows = facts.postings.filter((p) => p.sourceId === sourceId && p.kind === "repeat");
      const row = d.pick(rows) as (typeof rows)[number] | undefined;
      const date = facts.moneyIn.find((other) => other.id === row?.recordId)?.date;
      return { kind: "stopSource", sourceId, last: (d.chance(0.5) ? row?.natural : date) ?? facts.today };
    }
    case 4:
      return { kind: "removeSource", sourceId };
    case 5: {
      const from = addDays(facts.today, d.below(240) - 120);
      return {
        kind: "addSource",
        id: nextId(),
        name: d.pick(NAMES),
        amount: rm(1 + d.below(5000)),
        day: dayOf(d),
        from,
      };
    }
    case 6:
    case 7: {
      const rows = Array.from({ length: d.below(3) }, () => ({
        what: d.pick(COMMITMENTS),
        amount: rm(1 + d.below(800)),
        day: dayOf(d),
      }));
      const unique = rows.filter((row, i) => rows.findIndex((other) => other.what === row.what) === i);
      const left = COMMITMENTS.filter((name) => !unique.some((row) => row.what === name));
      const removed = d.chance(0.3) ? [d.pick(left)] : [];
      const ends = d.chance(0.25)
        ? [{ what: d.pick(left), until: d.chance(0.3) ? null : someDate(d, facts) }].filter(
            (end) => !removed.includes(end.what),
          )
        : [];
      return { kind: "changeCommitments", from: startDate(d, facts), rows: unique, removed, ends };
    }
    case 8:
      return {
        kind: "changeEnds",
        ends: [{ what: d.pick(COMMITMENTS), until: d.chance(0.3) ? null : someDate(d, facts) }],
      };
    case 9:
      return { kind: "changeSave", from: startDate(d, facts), save: rm(d.below(2001)) };
    case 10:
      if (!commitment) return null;
      return {
        kind: "fixCommitment",
        ...commitment,
        amount: rm(1 + d.below(800)),
        day: d.chance(0.5) ? commitment.day : dayOf(d),
        from: d.chance(0.7) ? commitment.from : someDate(d, facts),
        until: d.chance(0.7) ? commitment.until : someDate(d, facts),
      };
    case 11:
      return {
        kind: "fixPlan",
        id: planRow.id,
        save: rm(d.below(2001)),
        ...(d.chance(0.5) ? { from: startDate(d, facts) } : {}),
      };
    case 12: {
      if (d.chance(0.5) && commitment) return { kind: "deleteRow", table: "commitments", id: commitment.id };
      if (d.chance(0.5)) return { kind: "deleteRow", table: "plan", id: planRow.id };
      const bin = [...facts.trashed.commitments.map((row) => ["commitments", row.id] as const)];
      const planBin = facts.trashed.plan.map((row) => ["plan", row.id] as const);
      const out = d.pick([...bin, ...planBin]) as (typeof bin)[number] | (typeof planBin)[number] | undefined;
      return out ? { kind: "restoreRow", table: out[0], id: out[1] } : null;
    }
    case 13:
    case 14: {
      const current = currentPm(facts.state, facts.today);
      const pm = d.below(current + 8);
      const { first, last } = moveBounds(facts, pm);
      const span = Math.max(0, Math.round((Date.parse(last) - Date.parse(first)) / 86_400_000));
      const date = d.chance(0.08) ? addDays(last, 1 + d.below(5)) : addDays(first, d.below(span + 1));
      return { kind: "moveStart", pm, date };
    }
    default: {
      const appRows = facts.postings.filter((p) => p.kind !== "beside").map((p) => p.recordId);
      const rowId = d.pick(appRows);
      return { kind: "differentAmount", rowId, got: rm(d.below(6000)), what: d.chance(0.05) ? " " : "Unpaid leave" };
    }
  }
}

/** What the record routes do, none of which a command sees: a typed row, a spend, an edit, a delete, the purge. */
function recordRoute(d: Dice, facts: CommandFacts, nextId: () => string): (at: CommandFacts) => CommandFacts {
  const back = (n: number) => addDays(facts.today, -d.below(n));
  const typed = facts.moneyIn.filter((row) => {
    const posting = facts.postings.find((p) => p.recordId === row.id);
    return !posting || posting.kind === "beside";
  });
  const row = d.pick(typed) as (typeof typed)[number] | undefined;
  switch (d.below(5)) {
    case 0: {
      const added = {
        id: nextId(),
        what: "Bonus",
        amount: d.chance(0.05) ? null : rm(1 + d.below(900)),
        date: back(60),
      };
      return (at) => ({ ...at, moneyIn: [...at.moneyIn, added] });
    }
    case 1:
    case 2: {
      const spend = { date: back(d.chance(0.8) ? 3 : 60), amount: d.chance(0.05) ? null : rm(1 + d.below(120)) };
      return (at) => ({ ...at, spending: [...at.spending, spend] });
    }
    case 3: {
      if (!row) return (at) => at;
      // Its date edited: the link goes with it.
      const date = back(40);
      return (at) => ({
        ...at,
        moneyIn: at.moneyIn.map((other) => (other.id === row.id ? { ...other, date } : other)),
        postings: at.postings.filter((p) => p.recordId !== row.id),
      });
    }
    default: {
      if (!row) return (at) => at;
      // To the trash: its posting waits there too, until the purge.
      const purged = d.chance(0.5);
      return (at) => ({
        ...at,
        moneyIn: at.moneyIn.filter((other) => other.id !== row.id),
        postings: purged ? at.postings.filter((p) => p.recordId !== row.id) : at.postings,
      });
    }
  }
}

const writesNothing = (effects: MoneyEffects) =>
  effects.inserts.length === 0 &&
  effects.patches.length === 0 &&
  effects.deletes.length === 0 &&
  effects.restores.length === 0 &&
  effects.sources.length === 0 &&
  effects.state === null &&
  effects.notices.length === 0;

/** The figures that have to read the same whichever side of a tick they're read on. */
function figures(facts: CommandFacts) {
  const pm = currentPm(facts.state, facts.today);
  const now = today(facts);
  const month = payMonth(facts, pm);
  const next = payMonth(facts, pm + 1);
  return {
    pm,
    in: month.moneyIn,
    shown: month.moneyInShown,
    kept: month.kept,
    free: now.free,
    limit: now.limit,
    left: now.left,
    next: next.moneyIn,
  };
}

/**
 * Everything in some pay month, from the first to as far as a move can reach. It's what the calendar shows: an expected
 * row a move brings into the month under way doesn't count until it lands, but it's still there.
 */
function counted(facts: CommandFacts) {
  let moneyIn = 0;
  let spent = 0;
  for (let pm = 0; pm <= currentPm(facts.state, facts.today) + 7; pm += 1) {
    const month = payMonth(facts, pm);
    moneyIn += month.moneyInShown;
    spent += month.spent;
  }
  return { moneyIn, spent };
}

function invariants(facts: CommandFacts, paid: Map<string, number>) {
  assert.deepEqual(audit(facts), []);

  const current = currentPm(facts.state, facts.today);
  // Pay months with no gaps.
  for (let pm = 0; pm <= current + 7; pm += 1) {
    assert.equal(addDays(shownEnd(facts.state, pm), 1), shownStart(facts.state, pm + 1), `gap after pay month ${pm}`);
    assert.ok(pmLength(facts.state, pm) >= 1, `pay month ${pm} is empty`);
  }
  const moves = new Set(Object.keys(facts.state.moved));
  let before = "";
  for (const { natural, pm } of naturalStarts(facts.state)) {
    assert.ok(natural > before, `natural start of ${pm} is ${natural}, after ${before}`);
    before = natural;
    moves.delete(natural);
    if (pm > current + 7 && moves.size === 0) break;
    assert.ok(pm <= MAX_PM, `moves on dates no pay month starts on: ${[...moves].join(", ")}`);
  }

  // One repeat row per natural date, net = step on each, and app rows never change.
  const seen = new Set<string>();
  const amountOf = (id: string) => facts.moneyIn.find((row) => row.id === id)?.amount ?? 0;
  for (const posting of facts.postings) {
    if (posting.kind === "beside") continue;
    const row = facts.moneyIn.find(({ id }) => id === posting.recordId);
    assert.ok(row, `${posting.recordId} has gone`);
    const was = paid.get(row.id);
    if (was !== undefined) assert.equal(row.amount, was, `${row.id}'s amount changed`);
    paid.set(row.id, row.amount ?? 0);
    if (posting.kind !== "repeat") continue;
    const key = `${posting.sourceId} ${posting.natural}`;
    assert.ok(!seen.has(key), `two rows for ${key}`);
    seen.add(key);
    const source = facts.sources.find(({ id }) => id === posting.sourceId);
    assert.ok(source);
    const net = facts.postings
      .filter((p) => p.kind === "topup" && p.of === row.id)
      .reduce((sum, p) => sum + amountOf(p.recordId), row.amount ?? 0);
    assert.equal(net, amountOn(source, posting.natural), `net of ${key}`);
  }

  // Pool never above free, and no figure that isn't a number.
  const now = today(facts);
  assert.ok(now.pool <= now.free, `pool ${now.pool} above free ${now.free}`);
  for (const value of Object.values(figures(facts))) assert.ok(Number.isFinite(value));

  // A commitment never ends before it starts, and no two rows of a name or the Plan share a date.
  const dates = new Set<string>();
  for (const row of facts.commitments) {
    assert.ok(!row.until || row.until >= row.from, `${row.what} ends before it starts`);
    const key = `${nameKey(row.what)} ${row.from}`;
    assert.ok(!dates.has(key), `two rows of ${key}`);
    dates.add(key);
  }
  assert.equal(new Set(facts.plan.map((row) => row.from)).size, facts.plan.length);
}

/** A draft the When wheel could be showing, for a command that takes a date. */
function draftOf(command: MoneyCommand): ChangeDraft | null {
  switch (command.kind) {
    case "newAmount": {
      const { from: _, ...draft } = command;
      return draft;
    }
    case "changeCommitments": {
      const { from: _, ...draft } = command;
      return draft;
    }
    case "changeSave": {
      const { from: _, ...draft } = command;
      return draft;
    }
    case "fixPlan": {
      const { from: _, ...draft } = command;
      return draft;
    }
    default:
      return null;
  }
}

function checkPreview(d: Dice, facts: CommandFacts, command: MoneyCommand) {
  const draft = draftOf(command);
  if (!draft) return;
  const current = currentPm(facts.state, facts.today);
  const pm = Math.max(0, current - 4 + d.below(11));
  const before = JSON.stringify(facts);
  const preview = previewChange(facts, draft, pm);
  assert.equal(JSON.stringify(facts), before, "a preview changed the facts");
  assert.ok(Number.isFinite(preview.perDay));
  // Already so on this date writes nothing. Only an end, or removing a name with a row still to start, has more to say.
  if (!preview.same || ("ends" in draft && (draft.ends.length > 0 || draft.removed.length > 0))) return;
  const saved = applyCommand(facts, { ...draft, from: preview.from } as MoneyCommand, "person");
  if (saved.ok) assert.ok(writesNothing(saved.effects), `Save was off, and it would write: ${preview.past}`);
}

const sorted = (facts: CommandFacts) => ({
  moneyIn: [...facts.moneyIn].sort((a, b) => (a.id < b.id ? -1 : 1)),
  postings: [...facts.postings].sort((a, b) => (a.recordId < b.recordId ? -1 : 1)),
  sources: facts.sources,
  commitments: facts.commitments,
  plan: facts.plan,
  state: facts.state,
});

function runSeed(seed: number) {
  const d = dice(seed);
  let counter = 0;
  const nextId = () => `n${(counter += 1)}`;
  // `daily` ticks every day. `caughtUp` only ticks when something needs it, as after downtime.
  let daily = setUp(d);
  let caughtUp = daily;
  const paid = new Map<string, number>();
  const history: string[] = [];
  invariants(daily, paid);

  try {
    for (let day = 1; day <= DAYS; day += 1) {
      const date = addDays(daily.today, 1);
      // Reading on either side of a tick gives the same figures.
      const unticked = { ...daily, today: date };
      const beforeTick = figures(unticked);
      daily = tickTo(daily, date);
      assert.deepEqual(figures(daily), beforeTick, `the tick on ${date} changed a figure`);

      const acting = d.chance(0.14);
      if (acting && d.chance(0.35)) {
        // Both worlds read the same by now, so the same change goes to both.
        caughtUp = tickTo(caughtUp, date);
        const route = recordRoute(d, daily, nextId);
        daily = route(daily);
        caughtUp = route(caughtUp);
        history.push(`${date} record route`);
      } else if (acting) {
        const command = someCommand(d, daily, nextId);
        if (command) {
          const actor: Actor = d.chance(0.2) ? "claude" : "person";
          history.push(`${date} ${actor} ${JSON.stringify(command)}`);
          checkPreview(d, daily, command);
          const result = applyCommand(daily, command, actor);
          // The audit is a backstop. A command that gets as far as writing never leaves a state it would refuse.
          assert.ok(result.ok || result.refusal !== NOT_SAVED, "a command's own result failed the audit");
          caughtUp = tickTo(caughtUp, date);
          assert.deepEqual(sorted(caughtUp), sorted(daily), "a catch-up differs from daily ticks");
          if (result.ok) {
            const after = applyEffects(daily, result.effects);
            if (command.kind === "moveStart") {
              const [was, now] = [counted(daily), counted(after)];
              assert.ok(now.moneyIn >= was.moneyIn && now.spent >= was.spent, "a move lost a row from every pay month");
            }
            // Asked again, the facts already say so.
            const again = applyCommand(after, command, actor);
            assert.ok(again.ok, again.ok ? "" : `asked again: ${again.refusal}`);
            assert.ok(writesNothing(again.effects), `asked again it writes: ${JSON.stringify(again.effects)}`);
            daily = after;
            caughtUp = applyEffects(caughtUp, result.effects);
            invariants(daily, paid);
          }
        }
      }
      if (day % 30 === 0) invariants(daily, paid);
    }
    caughtUp = tickTo(caughtUp, daily.today);
    assert.deepEqual(sorted(caughtUp), sorted(daily), "a catch-up differs from daily ticks");
    invariants(daily, paid);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `seed ${seed}, on ${daily.today}: ${message}\n${history.slice(-12).join("\n")}\n${JSON.stringify(daily.state)}`,
      {
        cause: error,
      },
    );
  }
  return history.length;
}

test(`${SEEDS} seeded three-year runs hold every invariant`, () => {
  let actions = 0;
  for (let seed = FIRST_SEED; seed < FIRST_SEED + SEEDS; seed += 1) actions += runSeed(seed);
  assert.ok(actions > SEEDS * 50, `only ${actions} actions`);
});
