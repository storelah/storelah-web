/** The v88 calendars' pure halves (render/calendar.ts): the Heatmap's steps, To-do's shading, titles and the day sheet's words. */
import { test } from "node:test";
import assert from "node:assert/strict";

import { heatKeyWords, heatStep, heatWords, moneyTotalWords, shadeStep, withYear } from "../src/render/calendar";

test("a day's Heatmap step: under half, half to full (both ends in), over plan", () => {
  assert.equal(heatStep(10, 22), 1);
  assert.equal(heatStep(10.9, 22), 1);
  assert.equal(heatStep(11, 22), 2); // exactly 0.5
  assert.equal(heatStep(22, 22), 2); // exactly 1.0
  assert.equal(heatStep(22.05, 22), 3);
  // Rounded to 3 decimals first: 0.4996 reads as 0.5, 1.0004 as 1.
  assert.equal(heatStep(4.996, 10), 2);
  assert.equal(heatStep(10.004, 10), 2);
  assert.equal(heatStep(10.006, 10), 3);
});

test("no spend, a day still to come, and a plan of nothing", () => {
  assert.equal(heatStep(0, 22), 0);
  assert.equal(heatStep(-5, 22), 0);
  assert.equal(heatStep(30, 22, [0.5, 1], true), 0);
  assert.equal(heatStep(1, 0), 3);
  assert.equal(heatStep(1, -3), 3);
  assert.equal(heatStep(0, 0), 0);
  assert.equal(heatWords(16, 22), "73% of the daily plan");
  assert.equal(heatWords(16, 0), "over the daily plan");
});

test("a template's own steps are used as given", () => {
  assert.equal(heatStep(7, 10, [0.3, 0.7]), 2);
  assert.equal(heatStep(8, 10, [0.3, 0.7]), 3);
});

test("To-do's shading: 1 to 5, five and more alike, none for nothing left", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 12].map(shadeStep), [0, 1, 2, 3, 4, 5, 5, 5]);
});

test("a title takes the year only when the page ends in another year than today's", () => {
  assert.equal(withYear("November", "2026-11-30", "2026-11-15"), "November");
  assert.equal(withYear("January", "2027-01-31", "2026-11-15"), "January 2027");
  assert.equal(withYear("25 Dec – 24 Jan", "2027-01-24", "2026-11-15"), "25 Dec – 24 Jan 2027");
});

test("the day sheet's money in: Total salary when every row is the salary, else Total money in", () => {
  assert.equal(moneyTotalWords([{ salary: true }], "Total salary", "Total money in"), "Total salary");
  assert.equal(moneyTotalWords([{ salary: true }, {}], "Total salary", "Total money in"), "Total money in");
  assert.equal(moneyTotalWords([{ salary: false }], "Total salary", "Total money in"), "Total money in");
  assert.equal(moneyTotalWords([], "Total salary", "Total money in"), "Total money in");
});

test("the Heatmap's key says its steps in percentages of the daily plan (board round 78)", () => {
  assert.deepEqual(heatKeyWords([0.5, 1]), ["< 50%", "50–100%", "> 100%"]);
  assert.deepEqual(heatKeyWords([0.25, 1.5]), ["< 25%", "25–150%", "> 150%"]);
});
