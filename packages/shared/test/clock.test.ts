/**
 * The shared clock (src/clock.ts): wall-clock time in a zone for the agent, the web capture pipeline, format.ts and the
 * entry inputs of both apps. It must give the same answers on an engine without `formatToParts` or without Intl (some
 * Hermes builds) as on Node, and build each zone's formatter once.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { APP_TZ, type ClockIntl, localDate, localIso, makeClock, wallTime, zonedInstant } from "../src/clock";

test("a wall-clock time in the app's zone round-trips through its instant", () => {
  assert.equal(zonedInstant(APP_TZ, "2026-10-05T14:03"), "2026-10-05T06:03:00.000Z");
  assert.equal(zonedInstant(APP_TZ, "2026-10-05T14:03:09"), "2026-10-05T06:03:09.000Z");
  assert.equal(localIso(APP_TZ, new Date("2026-10-05T06:03:00.000Z")), "2026-10-05T14:03:00+08:00");
  assert.equal(localDate(APP_TZ, new Date("2026-10-05T17:00:00.000Z")), "2026-10-06");
  assert.deepEqual(wallTime(new Date("2026-10-05T16:00:05.000Z"), APP_TZ), {
    year: 2026,
    month: 10,
    day: 6,
    hour: 0,
    minute: 0,
    second: 5,
  });
  assert.equal(zonedInstant(APP_TZ, "14:03"), null);
  assert.equal(zonedInstant(APP_TZ, "2026-10-05 14:03"), null);
});

test("a zone with daylight saving gets the offset of that day, either side of the change", () => {
  const ny = "America/New_York";
  assert.equal(localIso(ny, new Date("2026-07-01T16:00:00Z")), "2026-07-01T12:00:00-04:00");
  assert.equal(localIso(ny, new Date("2026-12-01T17:00:00Z")), "2026-12-01T12:00:00-05:00");
  assert.equal(zonedInstant(ny, "2026-07-01T12:00"), "2026-07-01T16:00:00.000Z");
  assert.equal(zonedInstant(ny, "2026-12-01T12:00"), "2026-12-01T17:00:00.000Z");
  // Half an hour after the clocks went forward (2:00 became 3:00 on 8 March 2026).
  assert.equal(zonedInstant(ny, "2026-03-08T03:30"), "2026-03-08T07:30:00.000Z");
});

test("without formatToParts, APP_TZ and UTC read from their fixed offsets; another zone is a RangeError", () => {
  class NoParts {
    format() {
      return "";
    }
  }
  const clock = makeClock({ DateTimeFormat: NoParts } as unknown as ClockIntl);
  assert.equal(clock.localIso(APP_TZ, new Date("2026-10-05T06:03:00.000Z")), "2026-10-05T14:03:00+08:00");
  assert.equal(clock.localDate(APP_TZ, new Date("2026-10-14T16:00:00.000Z")), "2026-10-15");
  assert.equal(clock.zonedInstant(APP_TZ, "2026-10-05T14:03"), "2026-10-05T06:03:00.000Z");
  assert.equal(clock.localIso("UTC", new Date("2026-10-05T06:03:00.000Z")), "2026-10-05T06:03:00+00:00");
  assert.throws(() => clock.localDate("America/New_York"), RangeError);
});

test("an engine whose DateTimeFormat throws falls back the same way", () => {
  class Throws {
    constructor() {
      throw new RangeError("no Intl");
    }
  }
  const clock = makeClock({ DateTimeFormat: Throws } as unknown as ClockIntl);
  assert.deepEqual(clock.wallTime(new Date("2026-10-02T04:05:06Z"), APP_TZ), {
    year: 2026,
    month: 10,
    day: 2,
    hour: 12,
    minute: 5,
    second: 6,
  });
  assert.equal(clock.zonedInstant(APP_TZ, "2026-10-02T12:05"), "2026-10-02T04:05:00.000Z");
});

test("each zone's formatter is built once, however often the time is read", () => {
  let built = 0;
  const Counting = function (this: unknown, ...args: ConstructorParameters<typeof Intl.DateTimeFormat>) {
    built += 1;
    return new Intl.DateTimeFormat(...args);
  } as unknown as typeof Intl.DateTimeFormat;
  const clock = makeClock({ DateTimeFormat: Counting });
  for (let i = 0; i < 5; i++) {
    clock.localIso(APP_TZ);
    clock.zonedInstant(APP_TZ, "2026-10-05T14:03");
    clock.localDate("UTC");
  }
  assert.equal(built, 2);
  // The engine's own Intl: one clock, so format.ts and every other reader share its formatters.
  assert.equal(makeClock(), makeClock());
});

test("midnight written as hour 24 reads as hour 0; an invalid date is a RangeError", () => {
  class Hour24 {
    formatToParts() {
      return [
        { type: "year", value: "2026" },
        { type: "month", value: "10" },
        { type: "day", value: "6" },
        { type: "hour", value: "24" },
        { type: "minute", value: "00" },
        { type: "second", value: "00" },
      ];
    }
  }
  const clock = makeClock({ DateTimeFormat: Hour24 } as unknown as ClockIntl);
  assert.equal(clock.wallTime(new Date("2026-10-05T16:00:00Z"), APP_TZ).hour, 0);
  assert.throws(() => localIso(APP_TZ, new Date("not a date")), RangeError);
});
