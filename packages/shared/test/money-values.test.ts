import assert from "node:assert/strict";
import { test } from "node:test";

import type { EngineState } from "../src/money/calendar";
import type { RepeatSource } from "../src/money/schedule";
import { limitOn, payMonth, today, type MoneyFacts, type TodayValues } from "../src/money/values";
import { addDays } from "../src/money/ymd";
import { aina, AINA_STATE, firstMonth, payday, rm, SALARY, TODAY } from "./money-fixtures";

const TUTORING: RepeatSource = {
  id: "tutoring",
  name: "Tutoring",
  day: 20,
  startsPayMonth: false,
  steps: [{ from: "2026-11-01", amount: rm(300) }],
  until: null,
  nextNatural: "2026-11-20",
};

const SALARY_AFTER: RepeatSource = { ...SALARY, nextNatural: "2026-12-25" };

/** The reasoning under Daily spending, by the conditions on its stored lines. */
function reasoning(n: TodayValues): string[] {
  const lines = ["planned", "so"];
  if (!n.firstMonth) {
    lines.push(n.hasSpentToday ? "before today" : "so far");
    if (n.pastIt) lines.push("past it");
    if (n.cutDown) lines.push("cut down");
    if (n.onTrack) lines.push("on track");
  }
  if (n.hasSpentToday) lines.push(n.over ? "over" : "leaves");
  return lines;
}

test("free to spend, the sample's figures", () => {
  const n = today(aina());
  assert.equal(n.moneyIn, rm(3300));
  assert.equal(n.commitments, rm(2030));
  assert.equal(n.keepPct, 20);
  assert.equal(n.keepAmount, rm(254));
  assert.equal(n.afterCommitments, rm(1270));
  assert.equal(n.free, rm(1016));
  assert.equal(n.perDay, rm(32.77));
  assert.equal(n.length, 31);
});

test("the daily limit, the sample's figures", () => {
  const n = today(aina());
  assert.equal(n.key, 4);
  assert.equal(n.firstMonth, false);
  // The board's sample: RM 806 this pay month, RM 9.50 of it today (Teh tarik and Chicken rice): "You've spent RM 796.50
  // before today, so cut down to RM 22 a day to stay on track, and today's RM 9.50 leaves RM 12.45."
  assert.equal(n.spentBefore, rm(796.5));
  assert.equal(n.spentToday, rm(9.5));
  assert.equal(n.daysLeft, 10);
  assert.equal(n.limit, rm(21.95));
  assert.equal(n.left, rm(12.45));
  assert.equal(n.over, false);
  assert.equal(n.overBy, 0);
  assert.equal(n.leftShare, rm(12.45) / rm(21.95));
  assert.equal(n.cutDown, true);
  assert.equal(n.pastIt, false);
  assert.equal(n.onTrack, false);
  assert.deepEqual(reasoning(n), ["planned", "so", "before today", "cut down", "leaves"]);
});

test("every pay month's figures match the running prototype", () => {
  const golden = [
    ["2026-06-25", "2026-07-24", 30, "July", 3300, 1850, 1120, 330, 1160, 38.67, []],
    ["2026-07-25", "2026-08-24", 31, "August", 3300, 1850, 1240, 210, 1160, 37.42, []],
    ["2026-08-25", "2026-09-24", 31, "September", 3700, 1850, 1220, 630, 1480, 47.74, []],
    ["2026-09-25", "2026-10-24", 30, "October", 3300, 1850, 1150, 300, 1160, 38.67, []],
    ["2026-10-25", "2026-11-24", 31, "November", 3300, 2030, 806, 464, 1016, 32.77, []],
    ["2026-11-25", "2026-12-24", 30, "December", 3300, 2030, 0, 1270, 1016, 33.87, []],
    ["2026-12-25", "2027-01-24", 31, "January", 3300, 2030, 0, 1270, 1016, 32.77, []],
    ["2027-01-25", "2027-02-24", 31, "February", 3300, 1850, 0, 1450, 1160, 37.42, ["SPayLater ended 31 Jan"]],
    ["2027-02-25", "2027-03-24", 28, "March", 3300, 1850, 0, 1450, 1160, 41.43, []],
    ["2027-03-25", "2027-04-24", 31, "April", 3300, 1300, 0, 2000, 1600, 51.61, ["Myvi loan ended 31 Mar"]],
    ["2027-04-25", "2027-05-24", 30, "May", 3300, 1300, 0, 2000, 1600, 53.33, []],
  ] as const;
  const facts = aina();
  golden.forEach(([from, to, length, name, moneyIn, commitments, spent, kept, free, perDay, ended], pm) => {
    const v = payMonth(facts, pm);
    assert.deepEqual(
      [v.key, v.from, v.to, v.length, v.name, v.moneyIn, v.commitments, v.spent, v.kept, v.free, v.perDay, v.ended],
      [pm, from, to, length, name, rm(moneyIn), rm(commitments), rm(spent), rm(kept), rm(free), rm(perDay), [...ended]],
      name,
    );
    assert.equal(v.keepPct, 20);
    assert.equal(v.keepAmount, Math.round((rm(moneyIn) - rm(commitments)) * 0.2));
  });
});

test("a pay month's title, its forecast and what was spent a day, as its sheet and chart say them", () => {
  const facts = aina();
  const at = (pm: number) => payMonth(facts, pm);
  assert.deepEqual([0, 3, 4, 5, 6].map((pm) => at(pm).title), ["July", "October", "This November", "December", "January 2027"]);
  // The year shows when it isn't the pay month under way's: on 26 Dec that is January 2027's.
  const boxing = { ...facts, today: "2026-12-26" };
  assert.deepEqual([5, 6, 7].map((pm) => payMonth(boxing, pm).title), ["December 2026", "This January", "February"]);
  // Round 93: its short name, the month it ends in ("This Jan pay month").
  assert.deepEqual([5, 6, 7].map((pm) => payMonth(boxing, pm).short), ["Dec", "Jan", "Feb"]);
  // Passed: no forecast. Under way: today's Daily limit, RM 21.95. Later: what's planned a day.
  assert.equal(at(3).forecast, null);
  assert.equal(at(4).forecast, rm(21.95));
  assert.equal(at(4).forecast, today(facts).limit);
  assert.equal(at(5).forecast, rm(33.87));
  assert.equal(at(5).forecast, at(5).perDay);
  // On average: October's RM 1,150 over 30 days, November's RM 806 over 31, nothing yet in December.
  assert.equal(at(3).spentPerDay, rm(38.33));
  assert.equal(at(4).spentPerDay, rm(26));
  assert.equal(at(5).spentPerDay, 0);
});

test("a day still to come carries last pay month's spend on its same day, counted from payday (revision 10)", () => {
  const facts = aina();
  const nov = payMonth(facts, 4);
  // Days so far carry none; 15 Nov is today.
  assert.ok(nov.days.filter((d) => d.when !== "later").every((d) => d.last === null && d.lastDate === null));
  // 16 Nov is November's day 22 (from 25 Oct): October's day 22 (from 25 Sep) is 17 Oct.
  const day = nov.days.find((d) => d.date === "2026-11-16")!;
  const october = payMonth(facts, 3);
  const then = october.days[22];
  assert.equal(then.date, "2026-10-17");
  assert.deepEqual([day.last, day.lastDate], then.spent > 0 ? [then.spent, then.date] : [null, null]);
  // Every day to come says October's same day, or nothing where October spent nothing.
  nov.days.forEach((d, i) => {
    if (d.when !== "later") return;
    const was = october.days[i];
    assert.deepEqual([d.last, d.lastDate], was && was.spent > 0 ? [was.spent, was.date] : [null, null], d.date);
  });
  // December's days compare with November's, which only knows its days up to today.
  const dec = payMonth(facts, 5);
  dec.days.forEach((d, i) => {
    const was = nov.days[i];
    const known = was && was.date <= facts.today && was.spent > 0;
    assert.deepEqual([d.last, d.lastDate], known ? [was.spent, was.date] : [null, null], d.date);
  });
  // A month passed has no day to come; the first pay month has no month before.
  assert.ok(payMonth(facts, 3).days.every((d) => d.last === null));
  assert.ok(payMonth({ ...facts, today: "2026-06-26" }, 0).days.every((d) => d.last === null));
});

test("a first month's days before setup count as nothing for the month after (revision 10)", () => {
  const facts = firstMonth("2026-11-15");
  const next = payMonth({ ...facts, today: "2026-11-25" }, 1);
  // Setup was 15 Nov: the next month's days whose same day in the first month came before it carry none.
  const first = payMonth({ ...facts, today: "2026-11-25" }, 0);
  next.days.forEach((d, i) => {
    const was = first.days[i];
    if (!was || was.date < facts.state.setupOn) assert.equal(d.last, null, d.date);
  });
});

test("Salary breakdown's split: still free to spend and savings in the running month, eaten when spending passes free", () => {
  const facts = aina();
  // November: RM 3,300 in, RM 2,030 out, RM 806 spent, RM 254 planned: RM 210 still free, savings whole.
  const nov = payMonth(facts, 4);
  assert.deepEqual([nov.stillFree, nov.savings, nov.savingsEaten], [rm(210), rm(254), false]);
  // A later month: nothing spent, all of free to spend still free.
  const dec = payMonth(facts, 5);
  assert.deepEqual([dec.stillFree, dec.savings, dec.savingsEaten], [rm(1016), rm(254), false]);
  // A finished month splits nothing: its Kept says it.
  const oct = payMonth(facts, 3);
  assert.deepEqual([oct.stillFree, oct.savings, oct.savingsEaten], [0, 0, false]);
  // Spending RM 1,200 in November eats RM 184 of the savings: nothing still free, RM 70 of 254 left.
  const big = { ...facts, spending: [...facts.spending, { date: facts.today, amount: rm(1200 - 806) }] };
  const eaten = payMonth(big, 4);
  assert.deepEqual([eaten.spent, eaten.stillFree, eaten.savings, eaten.savingsEaten], [rm(1200), 0, rm(70), true]);
});

test("a first month's forecast is that morning's limit, in whole ringgit", () => {
  const facts = firstMonth("2026-11-15");
  assert.equal(payMonth(facts, 0).title, "This November");
  assert.equal(payMonth(facts, 0).forecast, rm(33));
  assert.equal(payMonth(facts, 0).forecast, today(facts).limit);
});

test("the daily limit each morning matches the running prototype", () => {
  // Spent that day, and the limit as it stood that morning, from poc.html's limitOn, 25 Oct to today.
  const golden = [
    [42, 32.77],
    [41, 32.47],
    [28, 32.17],
    [35, 32.32],
    [22, 32.22],
    [37, 32.62],
    [31, 32.44],
    [45, 32.5],
    [38, 31.96],
    [24, 31.68],
    [29, 32.05],
    [33, 32.2],
    [26, 32.16],
    [44, 32.5],
    [38, 31.82],
    [36, 31.44],
    [21, 31.13],
    [112, 31.86],
    [30, 25.69],
    [62, 25.33],
    [22.5, 22],
    [9.5, 21.95],
  ];
  const facts = aina();
  const month = payMonth(facts, 4);
  golden.forEach(([spent, limit], i) => {
    const date = addDays("2026-10-25", i);
    assert.equal(limitOn(facts, date), rm(limit), date);
    assert.equal(month.days[i].date, date);
    assert.equal(month.days[i].spent, rm(spent), date);
    assert.equal(month.days[i].limit, rm(limit), date);
  });
  // Today's matches the poster's sheet: RM 9.50 spent today leaves RM 12.45 of RM 21.95.
  assert.equal(limitOn(facts, TODAY), today(facts).limit);
});

test("the limit on a past pay month's day counts that month's spending", () => {
  const facts = aina();
  assert.equal(limitOn(facts, "2026-09-25"), rm(38.67));
  assert.equal(limitOn(facts, "2026-09-26"), rm(37.8));
  assert.equal(limitOn(facts, "2026-10-24"), rm(48.31));
});

test("limitOn has no answer for a day that hasn't come, or falls in no pay month", () => {
  const facts = aina();
  assert.equal(limitOn(facts, "2026-11-16"), null);
  assert.equal(limitOn(facts, "2026-12-01"), null);
  assert.equal(limitOn(facts, "2026-06-24"), null);
});

test("kept can go below zero, and the bar draws none of it", () => {
  const facts = aina({ spending: [{ date: "2026-10-01", amount: rm(2000) }] });
  const october = payMonth(facts, 3);
  assert.equal(october.kept, rm(3300 - 1850 - 2000));
  assert.equal(october.keptShown, 0);
  assert.equal(payMonth(aina(), 3).keptShown, rm(300));
});

test("the reasoning's last line follows her situation", () => {
  const spentSoFar = (ringgit: number, onToday = 0): TodayValues =>
    today(
      aina({
        spending: [
          { date: "2026-11-01", amount: rm(ringgit) },
          { date: TODAY, amount: rm(onToday) },
        ],
      }),
    );
  // "You can spend RM 61 a day and stay on track"
  const ahead = spentSoFar(406);
  assert.equal(ahead.limit, rm(61));
  assert.equal(ahead.onTrack, true);
  assert.equal(ahead.cutDown, false);
  assert.deepEqual(reasoning(ahead), ["planned", "so", "so far", "on track"]);
  // "That's past it, so nothing is left until payday"
  const past = spentSoFar(1016);
  assert.equal(past.limit, 0);
  assert.equal(past.left, 0);
  assert.equal(past.over, false);
  assert.equal(past.pastIt, true);
  assert.equal(past.leftShare, 0);
  assert.deepEqual(reasoning(past), ["planned", "so", "so far", "past it"]);
  assert.equal(spentSoFar(5000).limit, 0);
  // "Today's RM 5 leaves RM 16"
  const leaves = spentSoFar(806, 5);
  assert.equal(leaves.hasSpentToday, true);
  assert.equal(leaves.spentBefore, rm(806));
  assert.equal(leaves.left, rm(16));
  assert.equal(leaves.over, false);
  assert.equal(leaves.leftShare, 16 / 21);
  assert.deepEqual(reasoning(leaves), ["planned", "so", "before today", "cut down", "leaves"]);
  // "Today's RM 45 puts you RM 24 over"
  const over = spentSoFar(806, 45);
  assert.equal(over.left, -rm(24));
  assert.equal(over.over, true);
  assert.equal(over.overBy, rm(24));
  assert.equal(over.leftShare, 0);
  assert.deepEqual(reasoning(over), ["planned", "so", "before today", "cut down", "over"]);
  // Spending to plan is on track: RM 33 against RM 33, whatever the sen.
  const toPlan = spentSoFar(1016 - 32.77 * 10);
  assert.equal(toPlan.limit, rm(32.77));
  assert.equal(toPlan.onTrack, true);
});

test("first month: only the share of free for the days left counts", () => {
  // Setup 15 Nov, RM 32.77 spent each day: RM 33 every morning.
  const spending = Array.from({ length: 10 }, (_, i) => ({ date: addDays("2026-11-15", i), amount: rm(32.77) }));
  for (let i = 0; i < 10; i++) {
    const day = addDays("2026-11-15", i);
    const n = today(firstMonth("2026-11-15", { today: day, spending: spending.slice(0, i + 1) }));
    assert.equal(n.free, rm(1016), day);
    assert.equal(n.firstMonth, true, day);
    assert.equal(n.limit, rm(33), day);
    assert.equal(n.left, rm(33 - 32.77), day);
    assert.ok(Math.abs(n.pool - rm(1016 * (10 / 31))) < 1, day);
  }
});

test("first month: the start moved after setup", () => {
  // Setup 15 Nov, start moved to 17 Nov, today 18 Nov: pool 1,016, RM 145.
  const moved = firstMonth(
    "2026-11-15",
    { today: "2026-11-18", moneyIn: [{ id: "salary-0", what: "Salary", amount: rm(3300), date: "2026-11-17" }] },
    { moved: { "2026-10-25": "2026-11-17" } },
  );
  const n = today(moved);
  assert.equal(n.pool, rm(1016));
  assert.equal(n.length, 8);
  assert.equal(n.limit, rm(145));
  // Setup 1 Nov, start moved to 5 Nov, today 6 Nov: pool 1,016, RM 53.
  const early = firstMonth(
    "2026-11-01",
    { today: "2026-11-06", moneyIn: [{ id: "salary-0", what: "Salary", amount: rm(3300), date: "2026-11-05" }] },
    { moved: { "2026-10-25": "2026-11-05" } },
  );
  assert.equal(today(early).pool, rm(1016));
  assert.equal(today(early).limit, rm(53));
});

test("first month: a new day changes its length and its share", () => {
  // Setup 15 Nov, new day 10, today 18 Nov: L 46, 25 days, RM 25.
  const later = firstMonth(
    "2026-11-15",
    { today: "2026-11-18" },
    { paydays: [payday("2026-10-25", 25), payday("2026-12-10", 10, "2026-10-25")] },
  );
  const n = today(later);
  assert.equal(n.length, 46);
  assert.ok(Math.abs(n.pool - (rm(1016) * 25) / 46) < 1);
  assert.equal(n.limit, rm(25));
});

test("first month: the pool is never above free", () => {
  // A start moved earlier than setup gives no more than the whole month.
  const n = today(firstMonth("2026-11-15", {}, { moved: { "2026-10-25": "2026-10-22" } }));
  assert.equal(n.free, rm(1016));
  assert.ok(Math.abs(n.pool - (rm(1016) * 10) / 34) < 1);
  assert.ok(n.pool <= n.free);
  // Setup on the first day: the whole of it.
  const whole = today(firstMonth("2026-10-25"));
  assert.equal(whole.pool, whole.free);
  assert.equal(whole.limit, rm(33));
});

test("first month's limit each morning is that morning's, not today's", () => {
  const facts = firstMonth("2026-11-15", {
    today: "2026-11-17",
    spending: [{ date: "2026-11-15", amount: rm(100) }],
  });
  // The prototype answers today's for any day. Here, 15 Nov's morning had nothing spent.
  assert.equal(limitOn(facts, "2026-11-15"), rm(33));
  assert.equal(limitOn(facts, "2026-11-16"), rm(25));
  assert.equal(limitOn(facts, "2026-11-17"), today(facts).limit);
  assert.equal(today(facts).limit, rm(28));
});

test("first month: a spend said for a day before setup counts in Spent and Kept, not the limit", () => {
  const facts = firstMonth("2026-11-15", { spending: [{ date: "2026-11-01", amount: rm(50) }] });
  const n = today(facts);
  assert.equal(n.limit, rm(33));
  const month = payMonth(facts, 0);
  assert.equal(month.spent, rm(50));
  assert.equal(month.kept, rm(3300 - 2030 - 50));
  // No limit stood on a morning before setup.
  assert.equal(limitOn(facts, "2026-11-01"), null);
  assert.equal(month.days.find((d) => d.date === "2026-11-01")?.limit, null);
});

test("the reasoning in a first month: two lines each morning, three after a spend today", () => {
  const morning = today(firstMonth("2026-11-15"));
  assert.equal(morning.hasSpentToday, false);
  assert.deepEqual(reasoning(morning), ["planned", "so"]);
  const spent = today(firstMonth("2026-11-15", { spending: [{ date: "2026-11-15", amount: rm(5) }] }));
  assert.equal(spent.hasSpentToday, true);
  assert.equal(spent.left, rm(28));
  assert.deepEqual(reasoning(spent), ["planned", "so", "leaves"]);
  const over = today(firstMonth("2026-11-15", { spending: [{ date: "2026-11-15", amount: rm(50) }] }));
  assert.deepEqual(reasoning(over), ["planned", "so", "over"]);
});

test("the first month ends with its pay month", () => {
  const facts = firstMonth("2026-11-15", {
    today: "2026-11-26",
    moneyIn: [
      { id: "salary-0", what: "Salary", amount: rm(3300), date: "2026-10-25" },
      { id: "salary-1", what: "Salary", amount: rm(3300), date: "2026-11-25" },
    ],
    sources: [{ ...SALARY, steps: [{ from: "2026-10-25", amount: rm(3300) }], nextNatural: "2026-12-25" }],
  });
  const n = today(facts);
  assert.equal(n.key, 1);
  assert.equal(n.firstMonth, false);
  assert.equal(n.limit, Math.round(rm(1016) / 29));
});

test("a clock before the first pay month's start still reads as numbers", () => {
  const n = today(
    firstMonth(
      "2026-11-15",
      { today: "2026-11-16", moneyIn: [{ id: "salary-0", what: "Salary", amount: rm(3300), date: "2026-11-17" }] },
      { moved: { "2026-10-25": "2026-11-17" } },
    ),
  );
  assert.equal(n.key, 0);
  assert.equal(n.daysLeft, 8);
  assert.equal(n.limit, rm(127));
});

test("money in, case 1: a pay month's rows, a future-dated row included", () => {
  const facts = aina({
    moneyIn: [...aina().moneyIn, { id: "bonus", what: "Bonus", amount: rm(100), date: "2026-11-20" }],
  });
  assert.equal(payMonth(facts, 4).moneyIn, rm(3400));
});

test("money in, case 2: expected rows due today or earlier count, in any pay month", () => {
  // The tick hasn't run since 24 Sep: the salaries of 25 Sep and 25 Oct have no row yet.
  const posted = aina();
  const behind = aina({
    moneyIn: posted.moneyIn.filter((r) => !["salary-3", "salary-4"].includes(r.id)),
    sources: [{ ...SALARY, nextNatural: "2026-09-25" }],
  });
  for (const pm of [2, 3, 4, 5]) {
    assert.equal(payMonth(behind, pm).moneyIn, payMonth(posted, pm).moneyIn, String(pm));
    assert.equal(payMonth(behind, pm).free, payMonth(posted, pm).free, String(pm));
  }
  assert.equal(today(behind).limit, today(posted).limit);
  assert.equal(today(behind).left, rm(12.45));
});

test("money in, case 3: all expected rows count for pay months after the current one", () => {
  const facts = aina({ sources: [SALARY, TUTORING] });
  // December: Salary on 25 Nov, Tutoring on 20 Dec.
  assert.equal(payMonth(facts, 5).moneyIn, rm(3600));
  assert.equal(payMonth(facts, 5).free, rm(1256));
});

test("an expected row later in the current pay month shows, and doesn't count until it lands", () => {
  // Payday 25, today 15 Nov, RM 796.50 spent before today, Tutoring RM 300 on the 20th: income 3,300, RM 21.95 a day
  // until 20 Nov.
  const facts = aina({ sources: [SALARY, TUTORING] });
  const month = payMonth(facts, 4);
  assert.equal(month.moneyIn, rm(3300));
  assert.equal(month.moneyInShown, rm(3600));
  assert.equal(month.free, rm(1016));
  assert.equal(today(facts).moneyIn, rm(3300));
  assert.equal(today(facts).limit, rm(21.95));
  assert.deepEqual(
    month.days.find((d) => d.date === "2026-11-20")?.items.filter((i) => i.type === "in"),
    [
      {
        type: "in",
        what: "Tutoring",
        amount: rm(300),
        expected: true,
        sourceId: "tutoring",
        natural: "2026-11-20",
        day: 20,
      },
    ],
  );
  // The morning before it's due, the same.
  const eve = { ...facts, today: "2026-11-19" };
  assert.equal(today(eve).moneyIn, rm(3300));
  assert.equal(today(eve).limit, rm(35));
  // On the day it counts, tick or no tick.
  const due = { ...facts, today: "2026-11-20" };
  assert.equal(today(due).moneyIn, rm(3600));
  assert.equal(today(due).limit, rm(90));
});

test("figures are the same before and after a tick posts a row", () => {
  const before = aina({ today: "2026-11-25", sources: [SALARY, TUTORING] });
  const after = aina({
    today: "2026-11-25",
    sources: [SALARY_AFTER, { ...TUTORING, nextNatural: "2026-12-20" }],
    moneyIn: [
      ...before.moneyIn,
      { id: "t1", what: "Tutoring", amount: rm(300), date: "2026-11-20" },
      { id: "s5", what: "Salary", amount: rm(3300), date: "2026-11-25" },
    ],
  });
  assert.deepEqual(figures(after), figures(before));
  // One source posted and the other not, as a tick commits between two paydays.
  const between = aina({
    today: "2026-11-25",
    sources: [SALARY, { ...TUTORING, nextNatural: "2026-12-20" }],
    moneyIn: [...before.moneyIn, { id: "t1", what: "Tutoring", amount: rm(300), date: "2026-11-20" }],
  });
  assert.deepEqual(figures(between), figures(before));
});

/** The figures of today and of the pay months round it, leaving out the day cards, which say expected or not. */
function figures(facts: MoneyFacts) {
  const n = today(facts);
  const months = [3, 4, 5, 6].map((pm) => {
    const { days, ...rest } = payMonth(facts, pm);
    return { ...rest, days: days.map(({ date, spent, limit }) => ({ date, spent, limit })) };
  });
  return { n, months };
}

test("a row with no amount counts as 0", () => {
  const facts = aina({
    today: "2026-11-15",
    moneyIn: [...aina().moneyIn, { id: "x", what: "Mystery", amount: null, date: "2026-11-01" }],
    spending: [...aina().spending, { date: TODAY, amount: null }, { date: "2026-11-01", amount: null }],
    commitments: [
      ...aina().commitments,
      { id: "y", what: "Gym", amount: null, day: 2, from: "2026-01-01", until: null },
    ],
  });
  const n = today(facts);
  assert.equal(n.moneyIn, rm(3300));
  assert.equal(n.commitments, rm(2030));
  // Today's row with no amount adds nothing to the RM 9.50 spent today.
  assert.equal(n.spentBefore, rm(796.5));
  assert.equal(n.spentToday, rm(9.5));
  assert.equal(n.limit, rm(21.95));
  const month = payMonth(facts, 4);
  assert.equal(month.spent, rm(806));
  assert.equal(month.kept, rm(464));
  assert.deepEqual(reasoning(n), ["planned", "so", "before today", "cut down", "leaves"]);
});

test("commitments: per name, the newest row started by each payment", () => {
  const list = [
    { id: "a", what: "Rent", amount: rm(750), day: 1, from: "2024-03-01", until: null },
    { id: "b", what: "rent ", amount: rm(800), day: 1, from: "2027-01-01", until: null },
  ];
  const facts = aina({ commitments: list });
  assert.equal(payMonth(facts, 5).commitments, rm(750)); // 1 Dec
  assert.equal(payMonth(facts, 6).commitments, rm(800)); // 1 Jan
  assert.equal(payMonth(facts, 7).commitments, rm(800)); // 1 Feb
});

test("commitments: a newer row's own day is the one that pays", () => {
  const facts = aina({
    commitments: [
      { id: "a", what: "Rent", amount: rm(750), day: 1, from: "2024-03-01", until: null },
      { id: "b", what: "Rent", amount: rm(800), day: 5, from: "2027-01-01", until: null },
    ],
  });
  const january = payMonth(facts, 6);
  assert.equal(january.commitments, rm(800));
  assert.equal(january.days.find((d) => d.date === "2027-01-01")?.items.length, 0);
  assert.equal(january.days.find((d) => d.date === "2027-01-05")?.items[0].what, "Rent");
});

test("commitments: ending the newest row ends the name, the older one doesn't come back", () => {
  const facts = aina({
    commitments: [
      { id: "a", what: "Rent", amount: rm(750), day: 1, from: "2024-03-01", until: null },
      { id: "b", what: "Rent", amount: rm(800), day: 1, from: "2027-01-01", until: "2027-01-31" },
    ],
  });
  assert.equal(payMonth(facts, 6).commitments, rm(800));
  assert.equal(payMonth(facts, 7).commitments, 0);
});

test("commitments: a long pay month pays one twice", () => {
  const facts = aina({
    state: { ...AINA_STATE, paydays: [payday("2026-06-25", 25), payday("2026-12-10", 10, "2026-10-25")] },
  });
  const month = payMonth(facts, 4);
  assert.equal(month.length, 46);
  // To Mum on 25 Oct and 25 Nov, every other once, as poc.html counts it.
  assert.equal(month.commitments, rm(3630));
  assert.equal(month.free, 0);
  assert.equal(month.perDay, 0);
});

test("an ended line shows once, in the first pay month after", () => {
  const facts = aina();
  const lines = Array.from({ length: 11 }, (_, pm) => payMonth(facts, pm).ended);
  assert.deepEqual(lines[7], ["SPayLater ended 31 Jan"]);
  assert.deepEqual(lines[6], []);
  assert.deepEqual(lines[8], []);
  assert.deepEqual(lines[9], ["Myvi loan ended 31 Mar"]);
  assert.deepEqual(lines[10], []);
});

test("no ended line when a later row of that name takes over", () => {
  const facts = aina({
    commitments: [
      { id: "a", what: "Rent", amount: rm(750), day: 1, from: "2024-03-01", until: "2026-12-31" },
      { id: "b", what: "Rent", amount: rm(800), day: 1, from: "2027-01-01", until: null },
    ],
  });
  for (let pm = 0; pm < 11; pm++) assert.deepEqual(payMonth(facts, pm).ended, []);
});

test("the plan is looked up by the pay month's natural date", () => {
  const plan = [
    { id: "plan-1", from: "2026-06-25", keep: 20 },
    { id: "plan-2", from: "2026-10-25", keep: 30 },
    { id: "plan-3", from: "2026-11-25", keep: 40 },
  ];
  assert.equal(payMonth(aina({ plan }), 3).keepPct, 20);
  assert.equal(payMonth(aina({ plan }), 4).keepPct, 30);
  assert.equal(payMonth(aina({ plan }), 5).keepPct, 40);
  // Moved earlier than its row's From, still the same pay month's row.
  const state: EngineState = { ...AINA_STATE, moved: { "2026-10-25": "2026-10-22", "2026-11-25": "2026-11-28" } };
  assert.equal(payMonth(aina({ plan, state }), 4).keepPct, 30);
  assert.equal(payMonth(aina({ plan, state }), 5).keepPct, 40);
  // Before its first row, the first row; with none, nothing kept.
  assert.equal(payMonth(aina({ plan: [{ id: "plan-1", from: "2026-11-25", keep: 40 }] }), 4).keepPct, 40);
  assert.equal(payMonth(aina({ plan: [] }), 4).keepPct, 0);
  assert.equal(payMonth(aina({ plan: [] }), 4).free, rm(1270));
});

test("moving a start recounts both months, as the prototype does", () => {
  // 25 Oct's start moved to 28 Oct, with its Salary row.
  const posted = aina();
  const facts = aina({
    state: { ...AINA_STATE, moved: { "2026-10-25": "2026-10-28" } },
    moneyIn: posted.moneyIn.map((r) => (r.id === "salary-4" ? { ...r, date: "2026-10-28" } : r)),
  });
  const october = payMonth(facts, 3);
  assert.deepEqual(
    [october.from, october.to, october.length, october.name],
    ["2026-09-25", "2026-10-27", 33, "October"],
  );
  assert.deepEqual(
    [october.moneyIn, october.commitments, october.spent, october.kept, october.free],
    [rm(3300), rm(2150), rm(1261), -rm(111), rm(920)],
  );
  const november = payMonth(facts, 4);
  assert.deepEqual(
    [november.from, november.to, november.length, november.natural],
    ["2026-10-28", "2026-11-24", 28, "2026-10-25"],
  );
  assert.deepEqual(
    [november.moneyIn, november.commitments, november.spent, november.kept, november.free],
    [rm(3300), rm(1730), rm(695), rm(875), rm(1256)],
  );
  assert.equal(today(facts).limit, rm(57.05));
  // 25 Nov stays next.
  assert.equal(payMonth(facts, 5).from, "2026-11-25");
});

test("a moved month says so, naming the months that have started", () => {
  const facts = aina({ state: { ...AINA_STATE, moved: { "2026-10-25": "2026-10-28" } } });
  assert.equal(payMonth(facts, 4).movedFrom, "2026-10-25");
  assert.equal(payMonth(facts, 4).movedNote, "Moved from 25 Oct. Kept in Oct and Nov changed.");
  assert.equal(payMonth(facts, 3).movedNote, null);
  assert.equal(payMonth(facts, 3).movedFrom, null);
  // Next pay month, only this month's Kept changes.
  const next = aina({ state: { ...AINA_STATE, moved: { "2026-11-25": "2026-11-28" } } });
  assert.equal(payMonth(next, 5).movedNote, "Moved from 25 Nov. Kept in Nov changed.");
  // Further ahead, none has started.
  const far = aina({ state: { ...AINA_STATE, moved: { "2026-12-25": "2026-12-28" } } });
  assert.equal(payMonth(far, 6).movedNote, "Moved from 25 Dec.");
  // The first pay month has none before it.
  const first = aina({ state: { ...AINA_STATE, moved: { "2026-06-25": "2026-06-28" } } });
  assert.equal(payMonth(first, 0).movedNote, "Moved from 25 Jun. Kept in Jul changed.");
});

test("a row before the first pay month counts in none", () => {
  const facts = aina({
    spending: [...aina().spending, { date: "2026-06-24", amount: rm(99) }],
    moneyIn: [...aina().moneyIn, { id: "old", what: "Old", amount: rm(99), date: "2026-06-01" }],
  });
  assert.equal(payMonth(facts, 0).spent, rm(1120));
  assert.equal(payMonth(facts, 0).moneyIn, rm(3300));
});

test("a future-dated spend counts by its date, and not in today's limit", () => {
  const facts = aina({ spending: [...aina().spending, { date: "2026-11-20", amount: rm(10) }] });
  assert.equal(payMonth(facts, 4).spent, rm(816));
  assert.equal(today(facts).limit, rm(21.95));
  assert.equal(today(facts).spentBefore, rm(796.5));
});

test("stopped: pay months run on with nothing coming in", () => {
  const facts = aina({ sources: [{ ...SALARY, until: "2026-10-25" }] });
  const next = payMonth(facts, 5);
  assert.deepEqual([next.from, next.to], ["2026-11-25", "2026-12-24"]);
  assert.equal(next.moneyIn, 0);
  assert.equal(next.free, 0);
  assert.equal(next.perDay, 0);
  assert.equal(next.kept, -rm(2030));
  assert.equal(next.keptShown, 0);
});

test("a pay month's days say what has come and what's on them", () => {
  const facts = aina();
  const month = payMonth(facts, 4);
  assert.equal(month.days.length, 31);
  assert.equal(month.days[0].when, "past");
  assert.equal(month.days[21].when, "today");
  assert.equal(month.days[22].when, "later");
  assert.equal(month.days[22].limit, null);
  const on = (date: string) =>
    month.days.find((d) => d.date === date)?.items.map((i) => [i.type, i.what, i.amount, i.expected]);
  assert.deepEqual(on("2026-10-25"), [
    ["in", "Salary", rm(3300), false],
    ["out", "To Mum", rm(300), false],
  ]);
  assert.deepEqual(on("2026-11-01"), [["out", "Rent", rm(750), false]]);
  assert.deepEqual(on("2026-11-05"), [["out", "Myvi loan", rm(550), false]]);
  assert.deepEqual(on("2026-11-10"), [["out", "PTPTN", rm(200), false]]);
  assert.deepEqual(on("2026-11-11"), [["out", "SPayLater", rm(180), false]]);
  assert.deepEqual(on("2026-11-20"), [["out", "Phone", rm(50), true]]);
  assert.deepEqual(on("2026-11-15"), []);
  assert.deepEqual(month.days.find((d) => d.date === "2026-11-11")?.items[0], {
    type: "out",
    what: "SPayLater",
    amount: rm(180),
    expected: false,
    id: "spay",
    day: 11,
    from: "2026-11-01",
    until: "2027-01-31",
  });
});

test("a commitment's card says when a later row of that name takes over", () => {
  const facts = aina({
    commitments: [
      { id: "a", what: "Rent", amount: rm(750), day: 1, from: "2024-03-01", until: null },
      { id: "b", what: "Rent", amount: rm(800), day: 1, from: "2027-01-01", until: null },
    ],
  });
  const dec = payMonth(facts, 5).days.find((d) => d.date === "2026-12-01")?.items[0];
  assert.ok(dec?.type === "out");
  assert.equal(dec.until, "2026-12-31");
  const jan = payMonth(facts, 6).days.find((d) => d.date === "2027-01-01")?.items[0];
  assert.ok(jan?.type === "out");
  assert.equal(jan.until, null);
});

test("an expected salary shows on its pay month's first day", () => {
  const month = payMonth(aina(), 5);
  assert.deepEqual(month.days[0].items[0], {
    type: "in",
    what: "Salary",
    amount: rm(3300),
    expected: true,
    sourceId: "salary",
    natural: "2026-11-25",
    day: 25,
    // The source that starts the pay month: the day sheet totals it as "Total salary" (v88).
    salary: true,
  });
  assert.equal(month.days[0].when, "later");
  assert.equal(month.days[0].limit, null);
  assert.equal(month.moneyInShown, month.moneyIn);
});

test("what the server knows about a row in Money in reaches its card, and nothing is made up without it", () => {
  const facts = aina();
  const row = facts.moneyIn.find((r) => r.date === "2026-10-25")!;
  const about = { by: "app" as const, repeats: 25, edited: "2026-10-25T09:00" };
  const on = (f: typeof facts) => payMonth(f, 4).days.flatMap((d) => d.items).find((i) => i.type === "in" && !i.expected);
  assert.equal(on(facts)?.type === "in" && !on(facts)?.expected && "about" in on(facts)!, false);
  const told = { ...facts, moneyIn: facts.moneyIn.map((r) => (r === row ? { ...r, about } : r)) };
  assert.deepEqual((on(told) as { about?: unknown }).about, about);
});

test("a row's own details reach its card", () => {
  const month = payMonth(aina(), 2);
  assert.deepEqual(month.days.find((d) => d.date === "2026-08-30")?.items, [
    { type: "in", what: "Freelance logo job", amount: rm(400), expected: false, id: "logo" },
  ]);
});

test("the pay month's status: on track, or how far over the plan's pace so far, in whole ringgit", () => {
  const spentSoFar = (ringgit: number, onToday = 0): TodayValues =>
    today(
      aina({
        spending: [
          { date: "2026-11-01", amount: rm(ringgit) },
          { date: TODAY, amount: rm(onToday) },
        ],
      }),
    );
  // The sample: RM 796.50 before today, where the plan's pace after 21 days is RM 688.26: "RM 108 over plan so far",
  // as the board's pay month sentence says.
  const sample = today(aina());
  assert.equal(sample.onTrack, false);
  assert.equal(sample.overPlan, rm(108));
  // Today's own spending doesn't move it: the pace counts the days before today, as the daily limit does.
  assert.equal(spentSoFar(806, 45).overPlan, rm(118));
  // Ahead of the plan, or spending to it: on track, nothing over.
  assert.equal(spentSoFar(406).overPlan, 0);
  assert.equal(spentSoFar(1016 - 32.77 * 10).onTrack, true);
  assert.equal(spentSoFar(1016 - 32.77 * 10).overPlan, 0);
  // Past it: all that's over the pace, not the limit's floor of nothing.
  const past = spentSoFar(1200);
  assert.equal(past.pastIt, true);
  assert.equal(past.overPlan, rm(512));
  // Off track by sen alone still says at least RM 1.
  const just = spentSoFar(1016 - 32.49 * 10);
  assert.equal(just.onTrack, false);
  assert.equal(just.overPlan, rm(3));
  // Home's apps page: the days after today, "9 days to payday" on the 15th of a pay month ending on the 24th.
  assert.deepEqual([sample.daysLeft, sample.daysAfterToday], [10, 9]);
  // As a share of the pace allowed before today (RM 688.26): 16% over, what a notification rule's 10% margin reads.
  assert.equal(Math.round(sample.overPlanShare * 1000) / 1000, 0.157);
  assert.equal(spentSoFar(406).overPlanShare, 0);
  assert.ok(just.overPlanShare > 0 && just.overPlanShare < 0.01);
});

test("first month: the plan's pace starts on the day of setup", () => {
  // Set up on 15 Nov, RM 100 spent on the 15th and 16th: two days of RM 32.77 planned, RM 34 over by the 17th.
  const n = today(firstMonth("2026-11-15", { today: "2026-11-17", spending: [{ date: "2026-11-15", amount: rm(50) }, { date: "2026-11-16", amount: rm(50) }] }));
  assert.equal(n.onTrack, false);
  assert.equal(n.overPlan, rm(34));
  // Spending before setup counts in Spent, never in the pace.
  const before = today(firstMonth("2026-11-15", { today: "2026-11-17", spending: [{ date: "2026-11-01", amount: rm(500) }] }));
  assert.equal(before.onTrack, true);
  assert.equal(before.overPlan, 0);
});
