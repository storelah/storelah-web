import { validators, typeboxCoercing, typeboxStrict } from "@storelah/shared/registry/validate";

import { checkEntry, EMPTY_ENTRY, fieldErrors, fromInput, hintFor, optionsOf, type EntryField } from "@/lib/validate";

const FIELDS: EntryField[] = [
  { key: "lift", label: "Lift", type: "text", options: null },
  { key: "kg", label: "Weight", type: "number", options: { unit: "kg" } },
  { key: "price", label: "Price", type: "currency", options: { currency: "MYR" } },
  { key: "day", label: "Day", type: "date", options: { defaultNow: true } },
  { key: "at", label: "At", type: "datetime", options: {} },
  { key: "done", label: "Done", type: "boolean", options: {} },
  {
    key: "kind",
    label: "Kind",
    type: "select",
    options: {
      choices: [
        { value: "push", label: "Push" },
        { value: "pull", label: "Pull" },
      ],
    },
  },
];
const TODAY = "2026-10-16";
const NOW = new Date("2026-10-16T01:30:00.000Z");

describe("validate binding", () => {
  it("binds the shared TypeBox validators behind the seam", () => {
    expect(validators()).toEqual({ strict: typeboxStrict, coercing: typeboxCoercing });
  });

  it("reads null options as none", () => {
    expect(optionsOf({ options: null })).toEqual({});
    expect(optionsOf({ options: { unit: "kg" } })).toEqual({ unit: "kg" });
  });
});

describe("checkEntry", () => {
  it("refuses an entry with nothing in it, in the server's words", () => {
    expect(checkEntry(FIELDS, { lift: "  ", kg: "", done: undefined }, { today: TODAY, now: NOW })).toEqual({
      ok: false,
      fields: {},
      message: EMPTY_ENTRY,
    });
  });

  it("drops blanks, coerces typed numbers and fills the date that defaults to now with the server's day", () => {
    const r = checkEntry(
      FIELDS,
      { lift: " Squat ", kg: "1,002.5", price: "", done: false },
      { today: TODAY, now: NOW },
    );
    expect(r).toEqual({ ok: true, data: { lift: "Squat", kg: 1002.5, day: TODAY, done: false } });
  });

  it("fills a date and time that defaults to now with the instant", () => {
    const fields: EntryField[] = [
      { key: "note", label: "Note", type: "text", options: {} },
      { key: "at", label: "At", type: "datetime", options: { defaultNow: true } },
    ];
    expect(checkEntry(fields, { note: "x" }, { today: TODAY, now: NOW })).toEqual({
      ok: true,
      data: { note: "x", at: NOW.toISOString() },
    });
  });

  it("says how to fix each wrong field, inline", () => {
    const r = checkEntry(
      FIELDS,
      { kg: "heavy", price: "-3", day: "2026-02-30", at: "tomorrow", kind: "squat" },
      { today: TODAY, now: NOW },
    );
    expect(r).toEqual({
      ok: false,
      message: null,
      fields: {
        kg: hintFor({ type: "number" }),
        price: hintFor({ type: "currency" }),
        day: hintFor({ type: "date" }),
        at: hintFor({ type: "datetime" }),
        kind: hintFor({ type: "select" }),
      },
    });
  });

  it("accepts a chosen option and a typed local date and time", () => {
    const r = checkEntry(FIELDS, { kind: "pull", at: "2026-10-16 09:30" }, { today: TODAY, now: NOW });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.kind).toBe("pull");
    expect(r.data.at).toBe(new Date(2026, 9, 16, 9, 30).toISOString());
  });
});

describe("fromInput", () => {
  it("turns a real local date and time into an instant and leaves anything else as typed", () => {
    expect(fromInput({ type: "datetime" }, "2026-10-16T07:05")).toBe(new Date(2026, 9, 16, 7, 5).toISOString());
    expect(fromInput({ type: "datetime" }, "2026-02-30 07:05")).toBe("2026-02-30 07:05");
    expect(fromInput({ type: "number" }, "12,000")).toBe("12000");
    expect(fromInput({ type: "text" }, "a,b")).toBe("a,b");
  });
});

describe("fieldErrors", () => {
  it("maps the server's messages onto fields and keeps the rest for the entry", () => {
    expect(
      fieldErrors(FIELDS, ["/kg must be number,null", "/kg must be number", "This table is full (5,000 entries)."]),
    ).toEqual({ fields: { kg: hintFor({ type: "number" }) }, message: "This table is full (5,000 entries)." });
    expect(fieldErrors(FIELDS, ["/ must NOT have additional properties"])).toEqual({
      fields: {},
      message: "/ must NOT have additional properties",
    });
  });
});
