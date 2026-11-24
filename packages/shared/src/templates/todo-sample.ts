// Lim's two lists, as the approved prototype seeds them (docs/design/expenses-template/poc.html TD_SEED): his week around
// Sunday 15 November 2026, the prototype's clock, at 9:41. Each to-do's day, and the day it was added, are counted from
// today, so the sample stands on any day: the published To-do draws its template page on 15 November, and the local
// seed (scripts/seed-todo-sample.ts) on the server's today.
import { addDays, type Ymd } from "../money/ymd";

export const TO_DO_TODAY = "2026-11-15";

/** A to-do as a table keeps it: what, Work's type, its day and time when it has them, whether it's done, and its notes. */
export type TodoRow = { what: string; type?: string; date?: string; time?: string; done: boolean; notes?: string };

type Seed = [list: "work" | "personal", what: string, type: string | null, day: number | null, time: string | null, done: boolean, addedDay: number, addedAt: string];

/** `poc.html` TD_SEED: its list, what, type, day from today, time, done, and the day and time it was added. */
const TD_SEED: Seed[] = [
  ["work", "Investor call", "meeting", -3, "11:00", true, -6, "10:12"],
  ["work", "Sprint retro", "meeting", -2, "16:00", true, -4, "18:40"],
  ["work", "Reply to Daniel about the API limits", "email", -2, null, true, -3, "09:05"],
  ["work", "Fix the login bug on Android", "task", -2, null, false, -3, "11:47"],
  ["work", "Review the pricing deck", "task", 0, "20:00", false, -1, "21:15"],
  ["work", "Plan the week", "task", 0, "21:00", false, 0, "08:55"],
  ["work", "Standup", "meeting", 1, "10:00", false, -5, "09:30"],
  ["work", "Design review with Mei", "meeting", 1, "14:00", false, -2, "16:20"],
  ["work", "Ship the onboarding copy", "task", 2, null, false, -2, "10:02"],
  ["work", "1:1 with Farid", "meeting", 3, "15:30", false, -1, "14:05"],
  ["work", "Send the invoice to Kedai Ali", "email", 4, null, false, -1, "17:32"],
  ["work", "Email Aisyah the pricing deck", "email", 5, "17:00", false, 0, "09:20"],
  ["work", "Demo day prep", "task", 8, null, false, -1, "19:48"],
  ["work", "Swipe to snooze on Home", "idea", null, null, false, 0, "09:31"],
  ["work", "A weekly review email", "idea", null, null, false, -2, "22:10"],
  ["work", "CSV export for reports", "task", null, null, false, -4, "15:26"],
  ["personal", "Badminton with the gang", null, -4, "20:00", true, -5, "12:30"],
  ["personal", "Pay the TNB bill", null, -2, null, true, -6, "20:15"],
  ["personal", "Return the library books", null, -1, null, true, -3, "19:02"],
  ["personal", "Buy groceries", null, 0, null, false, 0, "09:02"],
  ["personal", "Call Mum", null, 0, "20:00", false, -1, "08:40"],
  ["personal", "Collect parcel at Pos Laju", null, 1, null, false, -1, "13:18"],
  ["personal", "Dentist", null, 4, "15:00", false, -2, "11:05"],
  ["personal", "Dinner with Wei and Hafiz", null, 6, "19:30", false, 0, "07:48"],
  ["personal", "Renew the road tax", null, 7, null, false, -3, "21:30"],
  ["personal", "Haircut", null, 9, "11:00", false, -1, "20:44"],
  ["personal", "Buy Mum's birthday gift", null, null, null, false, -2, "23:05"],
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
  for (const [list, what, type, day, time, done, addedDay, addedAt] of TD_SEED) {
    const notes = TD_NOTES[what];
    const row: TodoRow = { what, ...(type ? { type } : {}), ...(day !== null ? { date: addDays(today, day) } : {}), ...(time ? { time } : {}), done, ...(notes ? { notes } : {}) };
    sample[list].rows.push(row);
    sample[list].added.push(`${addDays(today, addedDay)}T${addedAt}:00+08:00`);
  }
  return sample;
}
