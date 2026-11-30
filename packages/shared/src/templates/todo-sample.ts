// Lim's two lists, as the approved prototype seeds them (docs/design/expenses-template/poc.html TD_SEED): his week around
// Sunday 15 November 2026, the prototype's clock, at 9:41. Each to-do's day, and the day it was added, are counted from
// today, so the sample stands on any day: the published To-do draws its template page on 15 November, and the local
// seed (scripts/seed-todo-sample.ts) on the server's today.
import { addDays, type Ymd } from "../money/ymd";

export const TO_DO_TODAY = "2026-11-15";

/** A to-do as a table keeps it: what, its day and time when it has them, whether it's done, its notes and its priority. */
export type TodoRow = { what: string; date?: string; time?: string; done: boolean; notes?: string; priority: Priority };

/** A to-do's priority (round 51): Low, Normal or High. */
export type Priority = "low" | "normal" | "high";

type Seed = [list: "work" | "personal", what: string, priority: Priority, day: number | null, time: string | null, done: boolean, addedDay: number, addedAt: string];

/** `poc.html` TD_SEED (board v94, round 51): its list, what, priority, day from today, time, done, and the day and time it was added. */
const TD_SEED: Seed[] = [
  ["work", "Investor call", "high", -3, "11:00", true, -6, "10:12"],
  ["work", "Sprint retro", "normal", -2, "16:00", true, -4, "18:40"],
  ["work", "Reply to Daniel about the API limits", "normal", -2, null, true, -3, "09:05"],
  ["work", "Fix the login bug on Android", "high", -2, null, false, -3, "11:47"],
  ["work", "Review the pricing deck", "high", 0, "20:00", false, -1, "21:15"],
  ["work", "Plan the week", "normal", 0, "21:00", false, 0, "08:55"],
  ["work", "Standup", "normal", 1, "10:00", false, -5, "09:30"],
  ["work", "Design review with Mei", "normal", 1, "14:00", false, -2, "16:20"],
  ["work", "Ship the onboarding copy", "high", 2, null, false, -2, "10:02"],
  ["work", "1:1 with Farid", "normal", 3, "15:30", false, -1, "14:05"],
  ["work", "Send the invoice to Kedai Ali", "high", 4, null, false, -1, "17:32"],
  ["work", "Email Aisyah the pricing deck", "normal", 5, "17:00", false, 0, "09:20"],
  ["work", "Demo day prep", "normal", 8, null, false, -1, "19:48"],
  ["work", "Plan the team offsite", "low", null, null, false, 0, "09:31"],
  ["work", "A weekly review email", "low", null, null, false, -2, "22:10"],
  ["work", "CSV export for reports", "low", null, null, false, -4, "15:26"],
  ["personal", "Badminton with the gang", "low", -4, "20:00", true, -5, "12:30"],
  ["personal", "Pay the TNB bill", "high", -2, null, true, -6, "20:15"],
  ["personal", "Return the library books", "normal", -1, null, true, -3, "19:02"],
  ["personal", "Buy groceries", "normal", 0, null, false, 0, "09:02"],
  ["personal", "Call Mum", "normal", 0, "20:00", false, -1, "08:40"],
  ["personal", "Collect parcel at Pos Laju", "normal", 1, null, false, -1, "13:18"],
  ["personal", "Dentist", "normal", 4, "15:00", false, -2, "11:05"],
  ["personal", "Dinner with Wei and Hafiz", "low", 6, "19:30", false, 0, "07:48"],
  ["personal", "Renew the road tax", "high", 7, null, false, -3, "21:30"],
  ["personal", "Haircut", "low", 9, "11:00", false, -1, "20:44"],
  ["personal", "Buy Mum's birthday gift", "normal", null, null, false, -2, "23:05"],
];

/** Two to-dos carry notes, so the field shows (`board-v60` TD_NOTES, round 44). */
const TD_NOTES: Record<string, string> = {
  "Fix the login bug on Android": "Crashes on Android 14 when signing in with Google. Repro on the Pixel 7.",
  "Email Aisyah the pricing deck": "Use the November prices, and copy Farid.",
};

/** Each list's to-dos in the prototype's order, with when each was added (an instant in Malaysia's time). */
export type TodoSample = Record<"work" | "personal", { rows: TodoRow[]; added: string[] }>;

/** Lim's to-dos with `today` as the prototype's Sunday. */
export function limSample(today: Ymd = TO_DO_TODAY): TodoSample {
  const sample: TodoSample = { work: { rows: [], added: [] }, personal: { rows: [], added: [] } };
  for (const [list, what, priority, day, time, done, addedDay, addedAt] of TD_SEED) {
    const notes = TD_NOTES[what];
    const row: TodoRow = { what, ...(day !== null ? { date: addDays(today, day) } : {}), ...(time ? { time } : {}), done, ...(notes ? { notes } : {}), priority };
    sample[list].rows.push(row);
    sample[list].added.push(`${addDays(today, addedDay)}T${addedAt}:00+08:00`);
  }
  return sample;
}
