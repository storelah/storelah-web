/**
 * INGEST DATA · step 2 · DECIDE · table cards
 * What an entry of each table looks like, written from the schema alone, for any app: the table's name, app and
 * description, then each field by what it holds ("a money amount in EUR (Price)", "a number in km (Distance)",
 * "Status: one of Open, Done", "a short text (Title)", "a date (Due; today when not said)"). The decision model reads
 * these instead of bare field labels, so "a number and a few words" can be matched to the table that takes exactly that.
 * A money table's card also says which way its money goes when its schema's words tell (moneyDirection).
 * Cards are cached with the schema (schema-cache.ts `derived`): made once per schema load, ~0 ms on a warm process.
 */
import type { Field } from "@/lib/db/schema";
import { isNoteLike } from "@/lib/ingest/plan";
import { derived } from "@/lib/ingest/schema-cache";

/** The part of a listCollections row a card reads. */
export type CardTable = { label: string; description: string; app: { name: string; description?: string | null }; fields: Field[] };

/** Choices listed per select field before the rest is summarised as "and N more". */
const MAX_CHOICES = 12;
/** Descriptions longer than this are left out of a card (they are prose for people, not a hint for a model). */
const MAX_HINT = 70;

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** One field as a decision model should read it: what kind of value an entry puts there. */
export function describeField(f: Field): string {
  const o = f.options ?? {};
  const hint = f.description?.trim() && f.description.trim().length <= MAX_HINT ? `: ${f.description.trim()}` : "";
  switch (f.type) {
    case "currency":
      return `a money amount${o.currency ? ` in ${o.currency}` : ""} (${f.label}${hint})`;
    case "number":
      return `a number${o.unit ? ` in ${o.unit}` : ""} (${f.label}${hint})`;
    case "date":
      return `a date (${f.label}${hint}${o.defaultNow ? "; today when not said" : ""})`;
    case "datetime":
      return `a date and time (${f.label}${hint}${o.defaultNow ? "; now when not said" : ""})`;
    case "boolean":
      return `yes or no (${f.label}${hint})`;
    case "select": {
      const cs = o.choices ?? [];
      const shown = cs.slice(0, MAX_CHOICES).map((c) => c.label);
      return `${f.label}: one of ${shown.join(", ")}${cs.length > MAX_CHOICES ? ` and ${cs.length - MAX_CHOICES} more` : ""}`;
    }
    default:
      return `${isNoteLike(f) ? "free text" : "a short text"} (${f.label}${hint})`;
  }
}

/**
 * Who a money table's amounts are between, read from the schema's own words: the role its text fields name (a Client,
 * Customer, Student or Borrower pays or owes the person; a Payee, Vendor or Lender is paid by them) and what the table is called
 * (Invoices, Income, Sales take money in; Expenses, Spending, Bills, Purchases pay it out). Generic money vocabulary,
 * not any one app's: an entry that says money is owed TO the person ("<someone> owes me <amount>") then has a table to
 * go to, and is not filed as their own spending. Null when the table has no money field or the words say both or neither.
 */
const IN_ROLE = /\b(?:clients?|customers?|buyers?|borrowers?|debtors?|payers?|purchasers?|students?|patients?|tenants?)\b/i;
const OUT_ROLE = /\b(?:payees?|vendors?|suppliers?|merchants?|sellers?|lenders?|creditors?|landlords?|billers?)\b/i;
const IN_TABLE = /\b(?:invoices?|income|incomes|sales|receivables?|earnings?|revenues?)\b/i;
const OUT_TABLE = /\b(?:expenses?|spending|spendings|bills?|purchases?|payables?)\b/i;

export function moneyDirection(t: Pick<CardTable, "label" | "description" | "fields">): "in" | "out" | null {
  if (!t.fields.some((f) => f.type === "currency")) return null;
  const roles = t.fields.filter((f) => f.type === "text" || f.type === "select").map((f) => `${f.key.replace(/_/g, " ")} ${f.label}`).join(" ");
  const name = `${t.label} ${t.description ?? ""}`;
  const incoming = IN_ROLE.test(roles) || IN_TABLE.test(name);
  const outgoing = OUT_ROLE.test(roles) || OUT_TABLE.test(name);
  return incoming === outgoing ? null : incoming ? "in" : "out";
}

const DIRECTION = {
  in: " Its amounts are money owed or paid TO the person by someone else.",
  out: " Its amounts are money the person pays out or owes.",
} as const;

/** The card of one table, without the person's rows (those change; the card does not until the schema does). */
export function tableCard(t: CardTable): string {
  return derived(t, "decide.card", () => {
    const about = t.description?.trim() ? ` ${t.description.trim()}` : "";
    const app = t.app.description?.trim() ? `${t.app.name} app, ${clip(t.app.description.trim(), 100)}` : `${t.app.name} app`;
    const fields = t.fields.map(describeField);
    const direction = moneyDirection(t);
    return `${t.label} (${app}):${about}${fields.length ? ` An entry has ${fields.join("; ")}.` : ""}${direction ? DIRECTION[direction] : ""}`;
  });
}
