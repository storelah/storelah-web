// Aina's sample, as poc.html seeds it, on the prototype's clock: Sunday 15 November 2026. Amounts are in sen.
import type { EngineState, Payday } from "../src/money/calendar";
import type { RepeatSource } from "../src/money/schedule";

export const rm = (ringgit: number) => Math.round(ringgit * 100);

export const SALARY: RepeatSource = {
  id: "salary",
  name: "Salary",
  day: 25,
  startsPayMonth: true,
  steps: [{ from: "2026-06-25", amount: rm(3300) }],
  until: null,
  nextNatural: "2026-11-25",
};

export const payday = (from: string, day: Payday["day"], after?: string, sourceId = "salary"): Payday => ({
  from,
  day,
  sourceId,
  anchors: [],
  ...(after ? { after } : {}),
});

export const AINA_STATE: EngineState = {
  firstStart: "2026-06-25",
  setupOn: "2026-06-25",
  paydays: [payday("2026-06-25", 25)],
  moved: {},
};
