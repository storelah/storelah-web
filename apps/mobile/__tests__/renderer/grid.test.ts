import {
  amountText,
  byIdDesc,
  cellText,
  columnWidth,
  currencySign,
  estimateWidth,
  GRID,
  identifyingField,
  isNumeric,
  matchRows,
  typeHint,
  type GridField,
} from "@/renderer/grid";

const field = (type: GridField["type"], options: GridField["options"] = {}, label = "Col", key = "k"): GridField => ({
  key,
  label,
  type,
  options,
});

describe("typeHint", () => {
  it("names each type by its hint, the unit included", () => {
    expect(typeHint(field("text"))).toEqual({ text: "T" });
    expect(typeHint(field("currency", { currency: "MYR" }))).toEqual({ text: "RM" });
    expect(typeHint(field("select"))).toEqual({ icon: "tag" });
    expect(typeHint(field("date"))).toEqual({ icon: "calendar" });
    expect(typeHint(field("datetime"))).toEqual({ icon: "calendar" });
    expect(typeHint(field("boolean"))).toEqual({ icon: "checkbox" });
    expect(typeHint(field("location"))).toEqual({ icon: "pin" });
  });

  it("reads a number with a time unit as a duration, any other as a number", () => {
    expect(typeHint(field("number", { unit: "min" }))).toEqual({ icon: "clock" });
    expect(typeHint(field("number", { unit: "Hours" }))).toEqual({ icon: "clock" });
    expect(typeHint(field("number", { unit: "kg" }))).toEqual({ text: "#" });
    expect(typeHint(field("number"))).toEqual({ text: "#" });
  });

  it("takes a currency's sign from the shared formatter", () => {
    expect(currencySign("MYR")).toBe("RM");
    expect(currencySign(undefined)).toBe("RM");
  });
});

describe("cellText", () => {
  it("writes an amount bare, with two decimals", () => {
    expect(cellText(86, field("currency", { currency: "MYR" }))).toBe("86.00");
    expect(cellText("15.5", field("currency"))).toBe("15.50");
    expect(amountText(1284.5)).toBe("1,284.50");
  });

  it("keeps a number's unit, writes dates with their year, and a date-time as its day", () => {
    expect(cellText(48, field("number", { unit: "min" }))).toBe("48 min");
    expect(cellText(3, field("number"))).toBe("3");
    expect(cellText("2026-10-21", field("date"))).toBe("21 Oct 2026");
    expect(cellText("2025-10-20", field("date"))).toBe("20 Oct 2025");
    expect(cellText("2026-10-21T02:00:00.000Z", field("datetime"))).toBe("21 Oct 2026");
  });

  it("writes a choice's label, nothing for a boolean (a checkbox) or an empty value", () => {
    const sel = field("select", { choices: [{ value: "food", label: "Food" }] });
    expect(cellText("food", sel)).toBe("Food");
    expect(cellText(true, field("boolean"))).toBe("");
    expect(cellText(null, field("text"))).toBe("");
    expect(cellText("", field("currency"))).toBe("");
  });

  it("right-aligns numbers only", () => {
    expect(isNumeric(field("currency"))).toBe(true);
    expect(isNumeric(field("number"))).toBe(true);
    expect(isNumeric(field("date"))).toBe(false);
  });
});

describe("columnWidth", () => {
  const measure = (t: string) => t.length * 10;

  it("is the wider of the name with its hint and the longest value, plus the padding", () => {
    // "Category" (80) + hint (22) = 102 over "Food" (40): the name decides.
    expect(columnWidth(field("text", {}, "Category"), ["Food"], measure)).toBe(102 + GRID.pad);
    // "Transport" (90) over "What" (40) + 22: the value decides.
    expect(columnWidth(field("text", {}, "What"), ["Transport", "Food"], measure)).toBe(90 + GRID.pad);
  });

  it("never truncates a name, holds a long value to the maximum, and keeps the minimum", () => {
    const long = "x".repeat(60);
    expect(columnWidth(field("text", {}, "Note"), [long], measure)).toBe(GRID.max);
    const name = "A very long column name";
    expect(columnWidth(field("text", {}, name), [], measure)).toBe(GRID.hint + name.length * 10 + GRID.pad);
    expect(columnWidth(field("text", {}, "#"), [], () => 0)).toBe(GRID.min);
  });

  it("sizes a checkbox column by its box, and measures values as the cells write them", () => {
    expect(columnWidth(field("boolean", {}, "Done"), [true, false], measure)).toBe(GRID.hint + 40 + GRID.pad);
    // 86 is written "86.00" (50).
    expect(columnWidth(field("currency", {}, "A"), [86], measure)).toBe(
      Math.max(GRID.min, 50 + GRID.pad, GRID.hint + 10 + GRID.pad),
    );
    expect(estimateWidth("abc", false)).toBeGreaterThan(estimateWidth("abc", true));
  });
});

describe("rows", () => {
  const rows = [
    { id: "a", seq: 125, data: { item: "Pharmacy", amount: 18.5 } },
    { id: "b", seq: 127, data: { item: "Dinner", amount: 86 } },
    { id: "c", seq: 126, data: { item: "Lunch with team", amount: 15.5 } },
  ];
  const fields = [field("text", {}, "What", "item"), field("currency", {}, "Amount", "amount")];

  it("puts the newest insert first, by ID", () => {
    expect(byIdDesc(rows).map((r) => r.seq)).toEqual([127, 126, 125]);
  });

  it("finds rows by any shown value or by ID", () => {
    expect(matchRows(rows, fields, "lunch").map((r) => r.id)).toEqual(["c"]);
    expect(matchRows(rows, fields, "#127").map((r) => r.id)).toEqual(["b"]);
    expect(matchRows(rows, fields, "  ")).toHaveLength(3);
  });

  it("pins the first text field, else the first field that is not a date", () => {
    expect(identifyingField([field("date", {}, "Date", "d"), ...fields])?.key).toBe("item");
    expect(identifyingField([field("date", {}, "Date", "d"), field("number", {}, "N", "n")])?.key).toBe("n");
    expect(identifyingField([])).toBeNull();
  });
});
