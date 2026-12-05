import assert from "node:assert/strict";
import { mock, test } from "node:test";

import {
  addLocalDays,
  ago,
  clockTime,
  dayLabels,
  formatDate,
  formatDateTime,
  formatValue,
  type IntlLike,
  localToday,
  makeFormat,
  shortNumber,
  compactNumber,
  compactRound,
  compactValue,
  shortValue,
} from "../src/format";

/** Intl's currency text separates "RM" with a no-break space; compare on plain spaces. */
const sp = (s: string) => s.replace(/\s/g, " ");

test("localToday is the Kuala Lumpur day on both sides of UTC midnight", () => {
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-10-14T15:59:00Z") });
  try {
    assert.equal(localToday(), "2026-10-14");
    mock.timers.setTime(Date.parse("2026-10-14T16:00:00Z"));
    assert.equal(localToday(), "2026-10-15");
    mock.timers.setTime(Date.parse("2026-10-15T00:30:00Z"));
    assert.equal(localToday(), "2026-10-15");
  } finally {
    mock.timers.reset();
  }
});

test("addLocalDays crosses months and years", () => {
  assert.equal(addLocalDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addLocalDays("2026-03-01", -1), "2026-02-28");
});

test("formatDateTime writes am/pm in the app time zone", () => {
  assert.equal(formatDateTime("2026-10-01T20:41:00Z"), "2 Oct 2026, 4:41 am");
  assert.equal(formatDateTime("2026-10-02T04:05:00Z"), "2 Oct 2026, 12:05 pm");
  assert.equal(formatDateTime("2026-10-01T16:00:00Z", false), "2 Oct, 12:00 am");
  assert.equal(formatDateTime("2026-10-02T11:30:00Z"), "2 Oct 2026, 7:30 pm");
  assert.equal(formatDateTime("not a date"), "not a date");
});

test("ago counts minutes, hours, days, then gives the date", () => {
  const now = Date.parse("2026-10-15T12:00:00Z");
  assert.equal(ago(null, now), "Never");
  assert.equal(ago("2026-10-15T11:59:50Z", now), "Just now");
  assert.equal(ago("2026-10-15T11:57:00Z", now), "3 min ago");
  assert.equal(ago("2026-10-15T07:00:00Z", now), "5 h ago");
  assert.equal(ago("2026-10-03T12:00:00Z", now), "12 d ago");
  assert.equal(ago("2026-08-01T12:00:00Z", now), "1 Aug 2026");
});

test("dayLabels: weekdays within a week, dates otherwise, the year when it changes", () => {
  assert.deepEqual(dayLabels(["2026-10-05", "2026-10-06"]), [
    { short: "Mon", full: "Mon, 5 Oct" },
    { short: "Tue", full: "Tue, 6 Oct" },
  ]);
  assert.deepEqual(
    dayLabels(["2026-10-01", "2026-10-10"])?.map((d) => d.short),
    ["1 Oct", "10 Oct"],
  );
  assert.deepEqual(
    dayLabels(["2026-12-20", "2027-01-05"])?.map((d) => d.full),
    ["Sun, 20 Dec 2026", "Tue, 5 Jan 2027"],
  );
  assert.equal(dayLabels(["2026-10-05", "food"]), null);
  assert.equal(dayLabels([]), null);
});

test("formatValue and shortValue: MYR currency, compact numbers, units, choices", () => {
  const money = { type: "currency" as const, options: {} };
  assert.equal(sp(formatValue(1234.5, money)), "RM 1,234.50");
  assert.equal(formatValue(5, { type: "number", options: { unit: "kg" } }), "5 kg");
  assert.equal(formatValue(true, { type: "boolean", options: {} }), "Yes");
  assert.equal(formatValue("a", { type: "select", options: { choices: [{ value: "a", label: "Apple" }] } }), "Apple");
  assert.equal(formatValue("", money), "");
  assert.deepEqual(shortNumber(1234), { short: "1.2K", full: "1,234" });
  assert.deepEqual(shortNumber(999.456), { short: "999.46", full: "999.46" });
  const s = shortValue(1234.5, money);
  assert.deepEqual([sp(s.short), sp(s.full)], ["RM 1.2K", "RM 1,234.50"]);
  assert.deepEqual(shortValue(2_500_000, { type: "number", options: { unit: "km" } }).short, "2.5M km");
});

test("formatValue writes a date field as a day, like a datetime, with no time zone shift", () => {
  const day = { type: "date" as const, options: {} };
  assert.equal(formatValue("2026-11-13", day), "13 Nov 2026");
  assert.equal(shortValue("2026-01-01", day).full, "1 Jan 2026");
  assert.equal(formatValue("2026-11-13T00:00:00.000Z", day), "13 Nov 2026");
  assert.equal(formatValue("soon", day), "soon");
  assert.equal(formatValue("2026-13-01", day), "2026-13-01");
  assert.equal(formatValue(42, day), "42");
  assert.equal(formatDate("2026-10-14", false), "14 Oct");
});

test("makeFormat falls back when formatToParts and compact notation are missing", () => {
  class NoParts {
    format() {
      return "";
    }
  }
  class NoCompact {
    constructor(_l: string, o: Intl.NumberFormatOptions = {}) {
      if (o.notation === "compact") throw new RangeError("compact unsupported");
    }
    format(n: number) {
      return String(n);
    }
  }
  const f = makeFormat({ DateTimeFormat: NoParts, NumberFormat: NoCompact } as unknown as IntlLike);
  assert.deepEqual(f.dateParts(new Date("2026-10-01T20:41:00Z")), {
    year: 2026,
    month: 10,
    day: 2,
    hour: 4,
    minute: 41,
    second: 0,
  });
  assert.equal(f.dateParts(new Date("2026-10-14T16:00:00Z")).day, 15);
  assert.equal(f.number(1234, { compact: true }), "1.2K");
  assert.equal(f.number(1234, {}), "1234");
  assert.equal(f.number(-2_500_000, { currency: "MYR", compact: true }), "-RM 2.5M");
  // Compact below 1,000 stays the number itself (a donut's "RM 809"), never "0.8K".
  assert.equal(f.number(809, { currency: "MYR", compact: true }), "RM 809");

  class Throws {
    constructor() {
      throw new RangeError("no Intl");
    }
  }
  const g = makeFormat({ DateTimeFormat: Throws, NumberFormat: Throws } as unknown as IntlLike);
  assert.deepEqual(g.dateParts(new Date("2026-10-02T04:05:00Z")), {
    year: 2026,
    month: 10,
    day: 2,
    hour: 12,
    minute: 5,
    second: 0,
  });
  assert.equal(g.number(1234.5, { currency: "MYR" }), "RM 1,234.50");
  assert.equal(g.number(999.5, {}), "999.5");
  assert.equal(g.number(12, { currency: "USD" }), "USD 12.00");
});

test("makeFormat treats a compact format that ignores notation as unsupported", () => {
  class IgnoresCompact {
    format(n: number) {
      return n.toLocaleString("en-US");
    }
  }
  const f = makeFormat({ DateTimeFormat: Intl.DateTimeFormat, NumberFormat: IgnoresCompact } as unknown as IntlLike);
  assert.equal(f.number(1234, { compact: true }), "1.2K");
  assert.equal(f.number(1234, {}), "1,234");
});

test("makeFormat spots ignored compact notation even when the currency code holds K, M or B", () => {
  class IgnoresCompact {
    opts: { currency?: string };
    constructor(_locale: string, opts: { currency?: string } = {}) {
      this.opts = opts;
    }
    format(n: number) {
      const text = n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return this.opts.currency ? `${this.opts.currency} ${text}` : text;
    }
  }
  const f = makeFormat({ DateTimeFormat: Intl.DateTimeFormat, NumberFormat: IgnoresCompact } as unknown as IntlLike);
  assert.equal(f.number(1234, { currency: "KRW", compact: true }), "KRW 1.2K");
  assert.equal(f.number(2_500_000, { currency: "BND", compact: true }), "BND 2.5M");
  assert.equal(f.number(1234, { currency: "KRW" }), "KRW 1,234.00");
});

test("compactRound and compactNumber: no cents, two significant figures from 1,000", () => {
  assert.equal(compactRound(809.45), 809);
  assert.equal(compactRound(1234), 1200);
  assert.equal(compactRound(12_345), 12_000);
  assert.equal(compactRound(123_456), 123_000);
  assert.equal(compactRound(-1_260_000), -1_300_000);
  assert.equal(compactNumber(809.4, { currency: "MYR" }).replace(/\s/g, " "), "RM 809");
  assert.equal(compactNumber(12_345, { currency: "MYR" }).replace(/\s/g, " "), "RM 12K");
  assert.equal(compactNumber(1234, { unit: "km" }), "1.2K km");
  assert.equal(compactValue(99.9), "100");
});

test("clockTime says a to-do's wall-clock time as the prototype does", () => {
  assert.equal(clockTime("20:00"), "8 pm");
  assert.equal(clockTime("15:30"), "3.30 pm");
  assert.equal(clockTime("09:05"), "9.05 am");
  assert.equal(clockTime("0:00"), "12 am");
  assert.equal(clockTime("12:00"), "12 pm");
  // Round 93: a time that can't be on a clock (an older build's "06:86", a typed "3pm") is no time, never the raw text.
  for (const odd of ["24:00", "9:60", "06:86", "3pm", ""]) assert.equal(clockTime(odd), "", odd);
});
