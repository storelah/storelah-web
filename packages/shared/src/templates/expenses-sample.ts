// Aina's sample, as poc.html seeds it, on the prototype's clock: Sunday 15 November 2026. Amounts are in sen. The published
// Expenses draws its template page from it (`spec.preview`), and the money tests stand on it.
import type { EngineState, Payday } from "../money/calendar";
import type { RepeatSource } from "../money/schedule";
import type { MoneyFacts, MoneyRow } from "../money/values";
import { addDays, dayIn, daysBetween } from "../money/ymd";

export const rm = (ringgit: number) => Math.round(ringgit * 100);

export const TODAY = "2026-11-15";

/** Spending this pay month, by its day: 0 is payday, 25 October. poc.html's SEED, without its times. */
const THIS_MONTH: [number, string, number, string][] = [
  [0, "Nasi kandar", 14, "food"],
  [0, "Payday dinner", 28, "food"],
  [1, "Petrol", 30, "transport"],
  [1, "Nasi lemak", 7.5, "food"],
  [1, "Kopi", 3.5, "food"],
  [2, "Chicken rice", 9, "food"],
  [2, "Mamak dinner", 19, "food"],
  [3, "Grab to the office", 14, "transport"],
  [3, "Lunch with team", 21, "food"],
  [4, "Grab to the office", 14, "transport"],
  [4, "Roti canai", 8, "food"],
  [5, "Parking", 6, "transport"],
  [5, "Groceries", 31, "food"],
  [6, "Bubble tea", 11, "food"],
  [6, "Steamboat", 20, "food"],
  [7, "Mr DIY", 31, "shopping"],
  [7, "Wantan mee", 14, "food"],
  [8, "Petrol", 30, "transport"],
  [8, "Kaya toast", 8, "food"],
  [9, "Economy rice", 10, "food"],
  [9, "GrabFood", 14, "food"],
  [10, "Grab to Mid Valley", 20, "transport"],
  [10, "Nasi lemak", 9, "food"],
  [11, "GSC movie", 24, "fun"],
  [11, "Popcorn", 9, "food"],
  [12, "Parking", 6, "transport"],
  [12, "Banana leaf rice", 20, "food"],
  [13, "Bowling", 38, "fun"],
  [13, "Teh ais", 6, "food"],
  [14, "Watsons", 30, "shopping"],
  [14, "Roti canai", 8, "food"],
  [15, "Petrol", 30, "transport"],
  [15, "Kopi", 6, "food"],
  [16, "Groceries", 21, "food"],
  [17, "Shopee shoes", 89, "shopping"],
  [17, "Grab home", 18, "transport"],
  [17, "Teh ais", 5, "food"],
  [18, "Pan mee", 12, "food"],
  [18, "Groceries", 18, "food"],
  [19, "GrabFood McD", 32, "food"],
  [19, "Dinner at Nando's", 30, "food"],
  [20, "Nasi lemak", 8.5, "food"],
  [20, "Grab to the office", 14, "transport"],
  // Today, 15 November (board round 40: "Spent today" shows a real figure; round 84's "RM 9.50 spent today").
  [21, "Teh tarik", 2.8, "food"],
  [21, "Chicken rice", 6.7, "food"],
];

/** The four months before it (poc.html PAST): each month's spending by category. */
const PAST: Record<string, number>[] = [
  { food: 520, transport: 220, shopping: 230, fun: 110, health: 40 },
  { food: 590, transport: 250, shopping: 260, fun: 140 },
  { food: 540, transport: 230, shopping: 300, fun: 110, health: 40 },
  { food: 560, transport: 240, shopping: 210, fun: 90, health: 50 },
];
/** What a past row was, by its category. */
const PAST_ITEM: Record<string, string> = { food: "Meals", transport: "Grab", shopping: "Shopping", fun: "Going out", health: "Pharmacy" };

/** One Spending row as the table keeps it: in ringgit, with its category's value, and its note when it has one. */
export type SpendingSample = { item: string; amount: number; category: string; date: string; notes?: string };

/** Two spends carry a note, so the field shows (`board-v60` SPEND_NOTES, round 44): by their day and what. */
const SPEND_NOTES: Record<string, string> = {
  "21|Chicken rice": "Lunch with Wei at the office canteen",
  "21|Teh tarik": "Morning stop on the way in",
};

/**
 * The four months before it: each month's total spread over its days, as poc.html's pastDaily does, and each day's
 * share given to the month's categories in turn, so a day can be two rows. Days and categories both add up to the sen.
 */
function pastSpending(): SpendingSample[] {
  const rows: SpendingSample[] = [];
  PAST.forEach((cats, i) => {
    const total = Object.values(cats).reduce((a, b) => a + b, 0);
    const start = dayIn(2026, 6 + i, 25);
    const length = daysBetween(start, dayIn(2026, 7 + i, 25));
    const weights = Array.from({ length }, (_, d) => 1 + ((d * 7 + i * 3) % 5));
    const sum = weights.reduce((a, b) => a + b, 0);
    const order = Object.entries(cats).map(([category, ringgit]) => ({ category, left: rm(ringgit) }));
    let at = 0;
    let left = rm(total);
    weights.forEach((w, d) => {
      let day = d === length - 1 ? left : Math.round((rm(total) * w) / sum);
      left -= day;
      while (day > 0 && at < order.length) {
        const take = Math.min(day, order[at].left);
        rows.push({ item: PAST_ITEM[order[at].category], amount: take / 100, category: order[at].category, date: addDays(start, d) });
        day -= take;
        order[at].left -= take;
        if (order[at].left === 0) at += 1;
      }
    });
  });
  return rows;
}

/** Aina's Spending rows, oldest first: the four past months and this one. The template page lists these. */
export const AINA_SPENDING: SpendingSample[] = [
  ...pastSpending(),
  ...THIS_MONTH.map(([d, item, amount, category]) => {
    const notes = SPEND_NOTES[`${d}|${item}`];
    return { item, amount, category, date: addDays("2026-10-25", d), ...(notes ? { notes } : {}) };
  }),
];

const salaryRow = (date: string, i: number): MoneyRow => ({
  id: `salary-${i}`,
  what: "Salary",
  amount: rm(3300),
  date,
});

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

export function aina(over: Partial<MoneyFacts> = {}): MoneyFacts {
  return {
    today: TODAY,
    state: AINA_STATE,
    sources: [SALARY],
    moneyIn: [
      ...["2026-06-25", "2026-07-25", "2026-08-25", "2026-09-25", "2026-10-25"].map(salaryRow),
      { id: "logo", what: "Freelance logo job", amount: rm(400), date: "2026-08-30" },
    ],
    spending: AINA_SPENDING.map((r) => ({ date: r.date, amount: rm(r.amount) })),
    commitments: [
      { id: "rent", what: "Rent", amount: rm(750), day: 1, from: "2024-03-01", until: null },
      { id: "myvi", what: "Myvi loan", amount: rm(550), day: 5, from: "2020-04-01", until: "2027-03-31" },
      { id: "ptptn", what: "PTPTN", amount: rm(200), day: 10, from: "2023-07-01", until: null },
      { id: "spay", what: "SPayLater", amount: rm(180), day: 11, from: "2026-11-01", until: "2027-01-31" },
      { id: "phone", what: "Phone", amount: rm(50), day: 20, from: "2023-06-01", until: null },
      { id: "mum", what: "To Mum", amount: rm(300), day: 25, from: "2022-01-01", until: null },
    ],
    plan: [{ id: "plan-1", from: "2026-06-25", keep: 20 }],
    ...over,
  };
}
