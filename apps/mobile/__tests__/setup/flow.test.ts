// The setup runner's pure half: the number pad, what a money step says, a list row's checks and words.
import type { ListRow } from "@storelah/shared/templates/setup";

import {
  addRowProblem,
  amountDigits,
  editedAmount,
  boldRuns,
  moneyState,
  onlyDigits,
  paydayLine,
  pressKey,
  rowLine,
  rowsTotal,
  withCommas,
  yearChoices,
  type MoneyStep,
} from "@/features/setup/flow";
import { wheelIndex, WHEEL_ROW } from "@/features/setup/Wheel";

const SALARY: MoneyStep = {
  id: "salary",
  kind: "money",
  answer: "salary",
  title: "What's your salary?",
  hint: "After EPF and tax.",
  min: 500,
  max: 100000,
};

describe("the number pad", () => {
  it("takes digits, six at most, with no leading zeros", () => {
    expect(pressKey("", "0")).toBe("0");
    expect(pressKey("0", "5")).toBe("5");
    expect(pressKey("33", "00")).toBe("3300");
    expect(pressKey("123456", "7")).toBe("123456");
    expect(pressKey("3300", "del")).toBe("330");
    expect(pressKey("", "del")).toBe("");
  });

  it("shows thousands commas, and a typed amount reads as digits", () => {
    expect(withCommas("3300")).toBe("3,300");
    expect(withCommas("")).toBe("");
    expect(onlyDigits("3,300")).toBe("3300");
  });
});

describe("a money step", () => {
  it("is quiet until something is typed", () => {
    expect(moneyState(SALARY, "")).toMatchObject({ ok: false, bad: false, hint: "After EPF and tax." });
  });

  it("says the prototype's words at either end", () => {
    expect(moneyState(SALARY, "499")).toMatchObject({ ok: false, bad: true, hint: "At least RM 500 a month." });
    expect(moneyState(SALARY, "100001")).toMatchObject({
      ok: false,
      bad: true,
      hint: "No more than RM 100,000 a month.",
    });
    expect(moneyState(SALARY, "500")).toMatchObject({ ok: true, bad: false, amount: 500 });
    expect(moneyState(SALARY, "100000")).toMatchObject({ ok: true, amount: 100000 });
  });
});

describe("a list row", () => {
  const rows: ListRow[] = [{ what: "Rent", amount: 750, day: 1 }];

  it("needs a name that isn't on the list, and an amount", () => {
    expect(addRowProblem(rows, " ", "10", "Give it a name, like Insurance.")).toEqual({
      field: "what",
      text: "Give it a name, like Insurance.",
    });
    expect(addRowProblem(rows, "rent", "10", "x")).toEqual({ field: "what", text: "rent is already on the list." });
    expect(addRowProblem(rows, "Gym", "", "x")).toEqual({ field: "amount", text: "Enter an amount in ringgit." });
    expect(addRowProblem(rows, "Gym", "0", "x")).toEqual({ field: "amount", text: "Enter an amount in ringgit." });
    expect(addRowProblem(rows, "Gym", "90", "x")).toBeNull();
  });

  it("words its day and its end", () => {
    expect(rowLine(5)).toBe("Every 5th");
    expect(rowLine("last")).toBe("Every Last day");
    expect(rowLine(5, "2027-01-31")).toBe("Every 5th · until 31 Jan 2027");
  });

  it("adds up", () => {
    expect(rowsTotal([...rows, { what: "Gym", amount: 90, day: 2 }])).toBe(840);
  });
});

describe("the day wheel's line", () => {
  it("says what a short month does", () => {
    expect(paydayLine(25)).toBe("On the **25th** of every month");
    expect(paydayLine(30)).toBe("On the **30th**. In shorter months, the last day.");
    expect(paydayLine("last")).toBe("On the **last day** of every month");
    expect(boldRuns(paydayLine(25))).toEqual([
      { text: "On the ", bold: false },
      { text: "25th", bold: true },
      { text: " of every month", bold: false },
    ]);
  });
});

describe("the wheel", () => {
  it("rests on the nearest row, within its ends", () => {
    expect(wheelIndex(0, 32)).toBe(0);
    expect(wheelIndex(WHEEL_ROW * 2.4, 32)).toBe(2);
    expect(wheelIndex(WHEEL_ROW * 2.6, 32)).toBe(3);
    expect(wheelIndex(-40, 32)).toBe(0);
    expect(wheelIndex(WHEEL_ROW * 99, 32)).toBe(31);
  });
});

describe("a stored amount in the amount field", () => {
  it("shows sen with two decimals, and whole ringgit without", () => {
    expect(amountDigits(180.5)).toBe("180.50");
    expect(amountDigits(50.05)).toBe("50.05");
    expect(amountDigits(1800)).toBe("1800");
  });

  it("keeps the stored amount exactly unless it was edited", () => {
    expect(editedAmount(180.5, "180.50")).toBe(180.5);
    expect(editedAmount(180.5, "200")).toBe(200);
    expect(editedAmount(1800, "1800")).toBe(1800);
  });
});

describe("the date wheel's years", () => {
  it("reaches thirty years ahead and five back, and always holds the date's own year", () => {
    const years = yearChoices("2026-11-03", null);
    expect([years[0], years.at(-1)]).toEqual([2021, 2056]);
    expect(yearChoices("2026-11-03", "2060-06-30").at(-1)).toBe(2060);
    expect(yearChoices("2026-11-03", "2015-01-31")[0]).toBe(2015);
  });
});
