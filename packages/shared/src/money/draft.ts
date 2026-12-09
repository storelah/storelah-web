/**
 * The phone's half of "Change your numbers" (docs/architecture/template-foundation.md section 1, `poc.html` draftFor and
 * mountRoute): what a change opens on, what it sends, and what the wheels offer. Pure, over the facts route's facts. The
 * engine says what a date does (previewChange, moveBounds) and refuses on save.
 */
import { currentPm, naturalStart, pmInfo, pmOf, shownOf, shownStart } from "./calendar";
import { senText, senWriters } from "./currency";
import {
  applyCommand,
  moveBounds,
  WHEEL_AHEAD,
  WHEEL_BACK,
  type CommandFacts,
  type CommitmentChange,
  type CommitmentEnd,
  type LockedTable,
} from "./commands";
import { amountOn, nameKey, type RepeatSource, type Sen } from "./schedule";
import { andList, inEffectOn, payMonth, planOn, type CommitmentRow, type PlanRow } from "./values";
import { addDays, dayMonth, dayWord, monthName, monthShort, onOrAfter, yearOf, type MonthDay, type Ymd } from "./ymd";

/** One row of the commitments list while it's being changed. */
export type DraftCommitment = { what: string; amount: Sen; day: MonthDay; until: Ymd | null };

/**
 * What a change opens on: next pay month's money in, the savings planned for it (the Plan row's set amount: revision
 * 10, never the sum a month with less left can put away), and the rows in effect at its start.
 */
export type ChangeOpening = { moneyIn: Sen; save: Sen; commits: DraftCommitment[] };

export function openChange(facts: CommandFacts): ChangeOpening {
  const next = currentPm(facts.state, facts.today) + 1;
  const month = payMonth(facts, next);
  const newestUntil = (what: string): Ymd | null =>
    facts.commitments
      .filter((row) => nameKey(row.what) === nameKey(what))
      .reduce<{ from: Ymd; until: Ymd | null } | null>((newest, row) => (!newest || row.from > newest.from ? row : newest), null)?.until ?? null;
  const commits = [...inEffectOn(facts.commitments, shownStart(facts.state, next)).values()].map((row) => ({
    what: row.what,
    amount: row.amount ?? 0,
    day: row.day,
    until: newestUntil(row.what),
  }));
  // The amount the plan sets, as the person set it: a month with less left saves less (savingsOf caps it), but that is
  // the month's figure, not the plan. A row from before revision 10 holds only a share: what it puts away next month.
  const planned = planOn(facts.plan, pmInfo(facts.state, next).natural)?.save;
  return { moneyIn: month.moneyIn, save: typeof planned === "number" ? planned : month.keepAmount, commits };
}

/** Only what changed from the rows the list opened on (`poc.html` draftCommitsAt, endRows). */
export function commitmentDraft(
  base: readonly DraftCommitment[],
  now: readonly DraftCommitment[],
): { rows: CommitmentChange[]; removed: string[]; ends: CommitmentEnd[] } {
  const was = new Map(base.map((c) => [nameKey(c.what), c]));
  const names = new Set(now.map((c) => nameKey(c.what)));
  const rows: CommitmentChange[] = [];
  const ends: CommitmentEnd[] = [];
  for (const c of now) {
    const before = was.get(nameKey(c.what));
    if (!before || before.amount !== c.amount || before.day !== c.day) rows.push({ what: c.what, amount: c.amount, day: c.day });
    if (before ? before.until !== c.until : c.until) ends.push({ what: c.what, until: c.until });
  }
  return { rows, removed: base.filter((c) => !names.has(nameKey(c.what))).map((c) => c.what), ends };
}

/** Which of the wheel's limits a change has: what happened can be late, what's meant can't. */
export type WheelFor = "money" | "commitments" | "plan";
export type WheelOption = { pm: number; label: string };

/** The When wheel, from `WHEEL_BACK` pay months back (or the first) to `WHEEL_AHEAD` on. A Plan starts at next payday. */
export function whenWheel(facts: CommandFacts, kind: WheelFor): WheelOption[] {
  const current = currentPm(facts.state, facts.today);
  const first = kind === "plan" ? current + 1 : Math.max(0, current - WHEEL_BACK);
  const options: WheelOption[] = [];
  for (let pm = first; pm <= current + WHEEL_AHEAD; pm += 1) {
    const date = shownStart(facts.state, pm);
    const near = pm === current ? "Last payday" : pm === current + 1 ? "Next payday" : null;
    options.push({ pm, label: near ? `${dayMonth(date)} · ${near}` : `${dayMonth(date)} ${yearOf(date)}` });
  }
  return options;
}

/** The pill's sheet: the dates this pay month's start can move to, where it stands, and the sheet's words. */
export function startWheel(facts: CommandFacts, pm: number): { title: string; dates: Ymd[]; start: number; changes: string } {
  const { first, last, changes } = moveBounds(facts, pm);
  const info = pmInfo(facts.state, pm);
  const dates: Ymd[] = [];
  for (let date = first; date <= last; date = addDays(date, 1)) dates.push(date);
  const current = currentPm(facts.state, facts.today);
  return {
    title: `When ${pm <= current ? "did" : "does"} ${monthName(info.to)} start?`,
    dates,
    start: Math.max(0, dates.indexOf(info.from)),
    changes,
  };
}

/** The rows a source added, newest first, each with what stopping there changes. Empty: it hasn't come in yet. */
export function stopWheel(facts: CommandFacts, sourceId: string): { natural: Ymd; label: string; changes: string }[] {
  const dateOf = new Map(facts.moneyIn.map((row) => [row.id, row.date]));
  const rows = facts.postings
    .filter((p) => p.sourceId === sourceId && p.kind === "repeat")
    .map((p) => ({ natural: p.natural, date: dateOf.get(p.recordId) ?? p.natural }))
    .sort((a, b) => (a.natural < b.natural ? 1 : -1));
  return rows.map((row) => {
    const later = rows.filter((r) => r.natural > row.natural);
    const months = [...new Set(later.map((r) => pmOf(facts.state, r.date)))]
      .filter((pm): pm is number => pm !== null)
      .sort((a, b) => a - b)
      .map((pm) => monthShort(pmInfo(facts.state, pm).to));
    return {
      natural: row.natural,
      label: `${dayMonth(row.date)} ${yearOf(row.date)}`,
      changes: months.length ? `Kept in ${andList(months)} changes too.` : "",
    };
  });
}

/** What a source shows as its amount, even before it starts (`poc.html` showAmount). */
export function sourceAmount(facts: CommandFacts, source: RepeatSource): Sen {
  const next = naturalStart(facts.state, currentPm(facts.state, facts.today) + 1);
  return amountOn(source, next) || (source.until ? 0 : (source.steps[0]?.amount ?? 0));
}

/** "Money every month"'s line on What's changed?. */
export function sourcesLine(facts: CommandFacts): string {
  const active = facts.sources.filter((s) => !s.until);
  const say = senWriters(facts.state.currency);
  if (active.length) return active.map((s) => `${s.name} ${say.exact(sourceAmount(facts, s))}`).join(" · ");
  return facts.sources.length ? `${andList(facts.sources.map((s) => s.name))} stopped` : "Nothing yet";
}

/** When a new day's next row lands, with `**` round the date. The main source also says the month it ends (`poc.html` nextPayLine). */
export function nextLandingLine(facts: CommandFacts, source: RepeatSource, day: MonthDay): string {
  const next = onOrAfter(addDays(facts.today, 1), day);
  if (!source.startsPayMonth) return `Next lands on **${dayMonth(next)}**.`;
  const start = shownStart(facts.state, currentPm(facts.state, facts.today));
  return `Next pay lands on **${dayMonth(next)}**. This pay month runs ${dayMonth(start)} → ${dayMonth(addDays(next, -1))}.`;
}

/** "14 Nov 2026". */
export const fullDay = (date: Ymd): string => `${dayMonth(date)} ${yearOf(date)}`;

/** "1,016.00", from sen. */
export const rm2 = (amount: Sen): string =>
  (amount / 100).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** A commitment runs to the day before a newer row of its name starts, else to its own end. */
export function commitmentUntil(list: readonly CommitmentRow[], row: CommitmentRow): Ymd | null {
  const newer = list
    .filter((other) => other !== row && nameKey(other.what) === nameKey(row.what) && other.from > row.from)
    .sort((a, b) => a.from.localeCompare(b.from))[0];
  return newer ? addDays(newer.from, -1) : row.until;
}

/** A Plan row runs to the day before the next starts, where that month shows. */
export function planUntil(facts: Pick<CommandFacts, "plan" | "state">, row: PlanRow): Ymd | null {
  const next = facts.plan.filter((other) => other.from > row.from).sort((a, b) => a.from.localeCompare(b.from))[0];
  return next ? addDays(shownOf(facts.state, next.from), -1) : null;
}

/** What a locked table's row says in its read-only sheet (`poc.html` SHEETS.locked). */
export type LockedRowSheet = { title: string; rows: [string, string][]; canDelete: boolean; note: string };

export function lockedRowSheet(facts: CommandFacts, table: LockedTable, id: string): LockedRowSheet | null {
  if (table === "commitments") {
    const row = facts.commitments.find((c) => c.id === id);
    if (!row) return null;
    const until = commitmentUntil(facts.commitments, row);
    const tried = applyCommand(facts, { kind: "deleteRow", table, id }, "person");
    const recounts = tried.ok ? (tried.recounts ?? []) : [];
    return {
      title: row.what,
      rows: [
        ["Amount", senText(row.amount ?? 0, { currency: facts.state.currency, style: "cents" })],
        ["Due", dayWord(row.day)],
        ["From", fullDay(row.from)],
        ["Until", until ? fullDay(until) : "Ongoing"],
      ],
      canDelete: true,
      note: recounts.length ? `Deleting it recounts Kept in ${andList(recounts)}.` : "",
    };
  }
  const plan = [...facts.plan].sort((a, b) => a.from.localeCompare(b.from));
  const at = plan.findIndex((p) => p.id === id);
  if (at < 0) return null;
  const until = planUntil(facts, plan[at]);
  // A row from before revision 10, not yet converted, says its share as the amount it came to in its first month.
  const savings = (row: PlanRow) => {
    if (typeof row.save === "number") return senText(row.save, { currency: facts.state.currency, style: "whole" });
    const pm = pmOf(facts.state, shownOf(facts.state, row.from));
    return senText(pm === null ? 0 : payMonth(facts, pm).keepAmount, { currency: facts.state.currency, style: "whole" });
  };
  return {
    title: "Plan",
    rows: [
      ["From", fullDay(shownOf(facts.state, plan[at].from))],
      ["Until", until ? fullDay(until) : "Ongoing"],
      ["Savings", `${savings(plan[at])} a month`],
    ],
    canDelete: at > 0,
    note: at > 0 ? `Deleting it puts your savings back to ${savings(plan[at - 1])} a month.` : "",
  };
}

/** What she got on a row the app added, or on the row a top-up sits beside: the row, its top-ups and its one-offs. */
export function rowGot(facts: Pick<CommandFacts, "moneyIn" | "postings">, rowId: string): Sen {
  const posting = facts.postings.find((p) => p.recordId === rowId);
  const baseId = posting?.kind === "topup" && posting.of ? posting.of : rowId;
  const amountOf = (id: string) => facts.moneyIn.find((row) => row.id === id)?.amount ?? 0;
  return facts.postings.filter((p) => p.of === baseId).reduce((sum, p) => sum + amountOf(p.recordId), amountOf(baseId));
}

/** The name of the earlier pay month a date counts in, or null when it's this one's. */
export function countsIn(facts: Pick<CommandFacts, "state" | "today">, date: Ymd): string | null {
  const pm = pmOf(facts.state, date);
  return pm !== null && pm < currentPm(facts.state, facts.today) ? pmInfo(facts.state, pm).name : null;
}
