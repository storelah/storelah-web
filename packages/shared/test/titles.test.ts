import assert from "node:assert/strict";
import { test } from "node:test";

import { burndownHint } from "../src/render/burndown";
import { GOAL_PERIOD } from "../src/render/goal";
import { LEADERBOARD_PERIOD } from "../src/render/leaderboard";
import { streakUnit } from "../src/render/streak";
import { labelBesides, periodHint, repeatsTitle, titleSaysPeriod } from "../src/render/titles";

test("a title that names its period gets no corner period", () => {
  assert.equal(titleSaysPeriod("Workouts this week", "week"), true);
  assert.equal(titleSaysPeriod("Monthly budget", "month"), true);
  assert.equal(titleSaysPeriod("Calories today", "today"), true);
  assert.equal(titleSaysPeriod("Spending limit", "month"), false);
  assert.equal(periodHint("Workouts this week", "week", GOAL_PERIOD), undefined);
  assert.equal(periodHint("Today", "today", GOAL_PERIOD), undefined);
  assert.equal(periodHint("Spending limit", "month", GOAL_PERIOD), "This month");
  assert.equal(periodHint("Nightly average", "week", GOAL_PERIOD), "This week");
  assert.equal(periodHint("Biggest spends this month", "month", LEADERBOARD_PERIOD), undefined);
  assert.equal(periodHint("By client", "all", LEADERBOARD_PERIOD), "All time");
});

test("an inner label that repeats the title is dropped; one that adds something stays", () => {
  assert.equal(repeatsTitle("Workouts", "Workouts this week"), true);
  assert.equal(repeatsTitle("Sessions", "Gym sessions this week"), true);
  assert.equal(repeatsTitle("Minutes", "Minutes this week"), true);
  assert.equal(repeatsTitle("Expenses", "Add expense"), true);
  assert.equal(repeatsTitle("Check-ins", "This week"), false);
  assert.equal(repeatsTitle("Spent", "Spending limit"), false);
  assert.equal(repeatsTitle("", "Anything"), false);
  assert.equal(labelBesides("Workouts", "Workouts this week"), undefined);
  assert.equal(labelBesides("Check-ins", "This week"), "Check-ins");
  assert.equal(labelBesides(undefined, "This week"), undefined);
});

test("a budget's corner says the amount, and the word budget only when the title does not", () => {
  assert.equal(burndownHint("RM 3K", "Monthly budget"), "RM 3K");
  assert.equal(burndownHint("RM 3K", "Budget left"), "RM 3K");
  assert.equal(burndownHint("RM 3K", "Trip spending"), "RM 3K budget");
});

test("a streak's unit leaves out a label that only says day or repeats the title", () => {
  assert.equal(streakUnit(8, "workout day", "Streak"), "workout days");
  assert.equal(streakUnit(1, "workout day", "Streak"), "workout day");
  assert.equal(streakUnit(8, "workouts", "Workout streak"), "days");
  assert.equal(streakUnit(8, "workout day", "Workout streak"), "days");
  assert.equal(streakUnit(0, "day at 2 L", "Water streak"), "days at 2 L");
  assert.equal(streakUnit(8, "day", "Streak"), "days");
  assert.equal(streakUnit(8, "active day", "Active days"), "days");
  assert.equal(streakUnit(8, undefined, "Streak"), "days");
});
