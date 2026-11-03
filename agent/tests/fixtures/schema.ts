/**
 * A realistic schema snapshot built without the database: the apps a Malaysian user of the app typically has (money,
 * fitness, tasks, notes, groceries, reading), with every column of the `fields` row filled the way `listCollections`
 * returns it. Used by the unit tests and the live eval, so binning is measured against tables that compete for the same
 * words (Expenses vs Groceries list, To-dos vs Notes).
 */
import type { listCollections } from "@/lib/apps";
import type { App, Field, FieldOptions, FieldType } from "@/lib/db/schema";
import type { SchemaSnapshot } from "../../contracts";
import { toTableCtx } from "../../router/tables";

type CollectionRow = Awaited<ReturnType<typeof listCollections>>[number];

const TENANT = "00000000-0000-4000-8000-000000000001";
const CREATED = new Date("2026-09-01T00:00:00Z");
let seq = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;

type FieldSpec = [key: string, label: string, type: FieldType, options?: FieldOptions, description?: string];

function app(slug: string, name: string, description: string): App {
  return { id: uuid(), tenantId: TENANT, slug, name, description, prompt: description, color: null, themed: true, icon: null, iconColor: null, config: null, engineState: null, templateSlug: null, templateRevision: null, clientKey: null, createdAt: CREATED };
}

function table(a: App, key: string, label: string, description: string, specs: FieldSpec[], position = 0): CollectionRow {
  const id = uuid();
  const fields: Field[] = specs.map(([fkey, flabel, type, options = {}, fdesc = ""], i) => ({
    id: uuid(),
    tenantId: TENANT,
    collectionId: id,
    key: fkey,
    label: flabel,
    type,
    required: false,
    options,
    description: fdesc,
    position: i,
  }));
  const dateField = fields.find((f) => (f.type === "date" || f.type === "datetime") && f.options.defaultNow) ?? fields.find((f) => f.type === "date" || f.type === "datetime");
  return { id, tenantId: TENANT, appId: a.id, key, label, description, dateFieldKey: dateField?.key ?? null, position, recordCount: 0, writePolicy: "open", schemaLocked: false, signedFieldKey: null, createdAt: CREATED, app: a, fields };
}

const choices = (...xs: [string, string, string?][]) => xs.map(([value, label, description]) => ({ value, label, ...(description ? { description } : {}) }));

const money = app("money", "Money", "Tracks what I spend and earn, in ringgit.");
const fitness = app("fitness", "Fitness", "Logs my workouts: runs, gym sessions, swims and rides.");
const tasks = app("tasks", "Tasks", "My to-do list with priorities and due dates.");
const notes = app("notes", "Notes", "Quick notes and ideas to remember.");
const groceries = app("groceries", "Groceries", "The shopping list of things to buy at the grocery store.");
const reading = app("reading", "Reading", "Books I read and how many pages.");

export const COLLECTIONS: CollectionRow[] = [
  table(money, "expenses", "Expenses", "Money spent: meals, transport, groceries paid for, bills, shopping.", [
    ["amount", "Amount", "currency", { currency: "MYR" }, "amount in ringgit, digits only"],
    ["category", "Category", "select", { choices: choices(["food", "Food", "meals, drinks, snacks"], ["transport", "Transport", "Grab, taxi, petrol, toll, parking, LRT"], ["groceries", "Groceries", "supermarket, pasar, barang dapur"], ["bills", "Bills", "electricity, water, phone, internet, rent"], ["shopping", "Shopping", "clothes, gadgets, things"], ["other", "Other"]) }],
    ["payment_method", "Payment method", "select", { choices: choices(["cash", "Cash"], ["card", "Card", "debit or credit card"], ["ewallet", "E-wallet", "Touch 'n Go, GrabPay, Boost, DuitNow QR"]) }],
    ["note", "Note", "text", {}, "what it was for"],
    ["date", "Date", "date", { defaultNow: true }],
  ], 0),
  table(money, "income", "Income", "Money received: salary, freelance payments, refunds, gifts.", [
    ["amount", "Amount", "currency", { currency: "MYR" }],
    ["source", "Source", "select", { choices: choices(["salary", "Salary"], ["freelance", "Freelance"], ["refund", "Refund"], ["gift", "Gift"], ["other", "Other"]) }],
    ["note", "Note", "text"],
    ["date", "Date", "date", { defaultNow: true }],
  ], 1),
  table(fitness, "workouts", "Workouts", "Exercise sessions: runs, gym, swimming, cycling, with duration and distance.", [
    ["type", "Type", "select", { choices: choices(["run", "Run", "running, jogging, lari"], ["gym", "Gym", "weights, leg day, chest day"], ["swim", "Swim", "renang"], ["cycle", "Cycle", "cycling, basikal"]) }],
    ["duration", "Duration", "number", { unit: "minutes" }],
    ["distance", "Distance", "number", { unit: "km" }],
    ["date", "Date", "date", { defaultNow: true }],
  ]),
  table(tasks, "todos", "To-dos", "Things I need to do, with a priority and an optional due date.", [
    ["title", "Title", "text"],
    ["priority", "Priority", "select", { choices: choices(["high", "High", "urgent, important"], ["medium", "Medium"], ["low", "Low", "whenever"]) }],
    ["due", "Due", "date"],
    ["done", "Done", "boolean"],
  ]),
  table(notes, "notes", "Notes", "Free-form notes, ideas and things to remember.", [
    ["title", "Title", "text"],
    ["body", "Body", "text"],
    ["created", "Created", "datetime", { defaultNow: true }],
  ]),
  table(groceries, "grocery_list", "Grocery list", "Items to buy on the next grocery run (not money already spent).", [
    ["item", "Item", "text"],
    ["quantity", "Quantity", "number"],
    ["bought", "Bought", "boolean"],
  ]),
  table(reading, "reading_log", "Reading log", "Books read: title and pages read in a session.", [
    ["book", "Book", "text"],
    ["pages", "Pages", "number", { unit: "pages" }],
    ["date", "Date", "date", { defaultNow: true }],
  ]),
];

export const SCHEMA: SchemaSnapshot = { tenantId: TENANT, tables: toTableCtx(COLLECTIONS, { requireAmount: true }), version: "fixture-1", loadedAt: 0 };

/** TableCtx key (t0, t1, …) of a collection key, for tests and labels. */
export function tableKeyOf(collectionKey: string): string {
  const t = SCHEMA.tables.find((x) => x.collectionKey === collectionKey);
  if (!t) throw new Error(`No fixture table ${collectionKey}`);
  return t.key;
}

export const TODAY = "2026-10-05";
export const NOW = "2026-10-05T14:30:00+08:00";
export const CLOCK = { today: TODAY, now: NOW, timeZone: "Asia/Kuala_Lumpur" };
