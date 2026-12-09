// The setup runner's pure half (`poc.html` cleanMoney, updateSalary, addDraftCommit, paydayLine): the number pad's digits,
// what a money step says about them, a list row's checks and words. The phone asks with the shared checks; the server
// checks it all again (packages/shared/src/templates/setup.ts).
import { DEFAULT_CURRENCY, type CurrencyCode } from "@storelah/shared/money/currency";
import { dayMonth, dayWord, yearOf, type MonthDay, type Ymd } from "@storelah/shared/money/ymd";
import { checkAnswers, type ListRow } from "@storelah/shared/templates/setup";
import type { SetupStep } from "@storelah/shared/templates/spec";

export type MoneyStep = Extract<SetupStep, { kind: "money" }>;
export type DayStep = Extract<SetupStep, { kind: "dayWheel" }>;
export type ListStep = Extract<SetupStep, { kind: "list" }>;
export type PercentStep = Extract<SetupStep, { kind: "percent" }>;
export type SaveStep = Extract<SetupStep, { kind: "save" }>;
export type SummaryStep = Extract<SetupStep, { kind: "summary" }>;

/** The digits after a key on the number pad: six at most, no leading zeros. */
export function pressKey(digits: string, key: string): string {
  const next = key === "del" ? digits.slice(0, -1) : digits + key;
  return next
    .replace(/\D/g, "")
    .replace(/^0+(?=\d)/, "")
    .slice(0, 6);
}

/** Digits with their thousands commas. */
export const withCommas = (digits: string): string => (digits ? Number(digits).toLocaleString("en") : "");

/** A typed amount as digits only, for a text field that shows commas. */
export const onlyDigits = (text: string): string => pressKey(text.replace(/\D/g, ""), "");

/**
 * What a money step says about its digits: nothing typed isn't wrong yet, and the idle line is the step's hint. Its words
 * name the currency picked ("At least S$500 a month."), ringgit unless `currency` says another.
 */
export function moneyState(
  step: Pick<MoneyStep, "id" | "answer" | "min" | "max" | "hint" | "title" | "kind">,
  digits: string,
  currency: CurrencyCode = DEFAULT_CURRENCY,
) {
  const amount = digits === "" ? Number.NaN : Number(digits);
  const asked: MoneyStep = { ...step, currency: { answer: "currency", choices: [currency], default: currency } };
  const checked = checkAnswers({ steps: [asked] }, { [step.answer]: amount });
  if (checked.ok) return { ok: true, bad: false, hint: step.hint ?? "", amount };
  return digits === ""
    ? { ok: false, bad: false, hint: step.hint ?? "", amount }
    : { ok: false, bad: true, hint: checked.error, amount };
}

/** Why a row can't join the list yet, and which field to mark. Null when it can. */
export function addRowProblem(
  rows: readonly ListRow[],
  what: string,
  digits: string,
  noName: string,
  unit = "ringgit",
): { field: "what" | "amount"; text: string } | null {
  const name = what.trim();
  if (!name) return { field: "what", text: noName };
  if (rows.some((row) => String(row.what).trim().toLowerCase() === name.toLowerCase()))
    return { field: "what", text: `${name} is already on the list.` };
  if (digits === "" || Number(digits) < 1) return { field: "amount", text: `Enter an amount in ${unit}.` };
  return null;
}

/** "Every 5th", "Every 5th · until 31 Jan 2027": a row's second line. */
export function rowLine(day: MonthDay, until?: Ymd | null): string {
  return `Every ${dayWord(day)}${until ? ` · until ${dayMonth(until)} ${yearOf(until)}` : ""}`;
}

/** Under the day wheel, with `**` round the day. */
export function paydayLine(day: MonthDay): string {
  if (day === "last") return "On the **last day** of every month";
  if (day >= 29) return `On the **${dayWord(day)}**. In shorter months, the last day.`;
  return `On the **${dayWord(day)}** of every month`;
}

/** Words split at `**` into plain and bold runs. */
export const boldRuns = (text: string): { text: string; bold: boolean }[] =>
  text
    .split("**")
    .map((part, i) => ({ text: part, bold: i % 2 === 1 }))
    .filter((run) => run.text.length > 0);

/** The day wheel's words and which day each stands for. */
export const DAY_CHOICES: readonly MonthDay[] = [...Array.from({ length: 31 }, (_, i) => i + 1), "last"];
export const DAY_LABELS = DAY_CHOICES.map(dayWord);
export const dayIndex = (day: MonthDay): number => DAY_CHOICES.indexOf(day);

/** The sum of a list's amounts. */
export const rowsTotal = (rows: readonly ListRow[]): number =>
  rows.reduce((sum, row) => sum + (typeof row.amount === "number" ? row.amount : 0), 0);

/** A stored amount in ringgit as the amount field shows it: two decimals when it has sen. */
export const amountDigits = (ringgit: number): string =>
  Number.isInteger(ringgit) ? String(ringgit) : ringgit.toFixed(2);

/** What an amount field means in ringgit: the stored amount as it was, unless it was edited. */
export const editedAmount = (stored: number, digits: string): number =>
  digits === amountDigits(stored) ? stored : Number(digits);

/** What an amount field holds as it's typed: digits, and up to two decimals where they're allowed. */
export function amountText(typed: string, decimal: boolean): string {
  if (!decimal) return onlyDigits(typed);
  const [whole, ...rest] = typed.replace(/[^0-9.]/g, "").split(".");
  return rest.length ? `${whole}.${rest.join("").slice(0, 2)}` : whole;
}

/**
 * A step's name on the pipeline (board v127 R94_STEP): setup's steps and the change flow's screens of the same question
 * ("amount" is the salary's, "day" the payday's). A step it doesn't know keeps its id.
 */
const PIPE_WORDS: Readonly<Record<string, string>> = {
  salary: "Salary",
  amount: "Salary",
  payday: "Payday",
  day: "Payday",
  commits: "Commitments",
  save: "Savings",
  when: "Starts",
};
export const pipeWords = (ids: readonly string[]): string[] => ids.map((id) => PIPE_WORDS[id] ?? id);
