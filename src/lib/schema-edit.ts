/**
 * Adding and removing columns of a user table. Both are row operations on the
 * fixed schema: no DDL, no migration.
 *
 *  - add:    INSERT into `fields`, then show the column in the collection's tables.
 *  - remove: DELETE from `fields`, strip the key from the collection's records, and
 *            fix the components that referenced it (see registry/dependents.ts).
 *  - context: UPDATE of one field's `description`, the only part of a column that can change.
 *
 * A column's context (what its value is, for the capture's EXTRACT step) is mandatory. The person's own words win; when
 * they leave it blank, src/lib/ai/field-context.ts writes one before the write, outside the transaction, so no lock is
 * held while the model answers.
 *
 * Keys are generated here and never reused within a collection while a field
 * with that key exists; removal strips the old values, so a later column that
 * gets the same key starts clean.
 *
 * A table with schema_locked keeps its columns. Each of the three refuses in words before anything else, a model call
 * above all, and fields_guard refuses whatever gets past that. An older build, which doesn't know a table is locked,
 * gets the same words.
 */
import { COLUMNS_LOCKED_REASON } from "@storelah/shared/records/write-policy";
import { and, eq } from "drizzle-orm";
import { withTenant, type Tx } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { migrateConfig, type ComponentType } from "@/lib/registry/components";
import { planFieldAddition, planFieldRemoval, type ComponentRef, type FieldRemovalPlan } from "@/lib/registry/dependents";
import { pickDateFieldKey } from "@/lib/registry/fields";
import { validateComponentConfig } from "@/lib/registry/validate";
import { invalidateTenantSchema } from "@/lib/ingest/schema-cache";
import { contextInput, FIELD_CONTEXT_MAX, readTableContext, writeFieldContext, type ContextWriter } from "@/lib/ai/field-context";
import { MAX_FIELDS_PER_TABLE } from "@/lib/limits";
import { FIELDS_FULL_MESSAGE, limitErrorMessage } from "@/lib/record-limits";
import { writeRecords } from "@/lib/record-write";
import { isUuid } from "@/lib/route-checks";

export type NewFieldInput = {
  label: string;
  type: string;
  /** select: the choice labels, in order. */
  choices?: string[];
  /** number: display unit such as "kg". */
  unit?: string;
  /** currency: ISO 4217 code. */
  currency?: string;
  /** What goes in this column, for the extraction model. Optional for the person: left blank, one is written for them. */
  description?: string;
};

type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

/** "Payment method" -> "payment_method". Always a valid key: starts with a letter, snake_case ascii. */
function slug(label: string, fallback: string): string {
  const s = label
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
  if (!s) return fallback;
  return /^[a-z]/.test(s) ? s : `${fallback}_${s}`;
}

/** How a person reads a name: "Home", " home " and "HOME" are the same choice; "Place" and "place" the same column. */
const sameName = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

/** The names with blanks dropped and later spellings of an earlier name left out, each trimmed and capped. */
function distinctNames(names: string[], max: number): string[] {
  const seen = new Set<string>();
  return names.flatMap((raw) => {
    const name = raw.trim().slice(0, max).trim();
    if (!name || seen.has(sameName(name))) return [];
    seen.add(sameName(name));
    return [name];
  });
}

function unique(base: string, taken: Set<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}_${n}`)) return `${base}_${n}`;
}

function buildOptions(input: NewFieldInput, type: t.FieldType, firstDate: boolean): Result<{ options: t.FieldOptions }> {
  switch (type) {
    case "select": {
      const labels = distinctNames(input.choices ?? [], 60);
      if (labels.length < 2) return { ok: false, error: "A choice column needs at least 2 choices." };
      if (labels.length > 30) return { ok: false, error: "A choice column can have at most 30 choices." };
      const taken = new Set<string>();
      const choices = labels.map((label) => {
        const value = unique(slug(label, "choice"), taken);
        taken.add(value);
        return { value, label };
      });
      return { ok: true, options: { choices } };
    }
    case "number":
      return { ok: true, options: input.unit?.trim() ? { unit: input.unit.trim().slice(0, 20) } : {} };
    case "currency": {
      const currency = (input.currency?.trim() || "MYR").toUpperCase();
      if (!/^[A-Z]{3}$/.test(currency)) return { ok: false, error: "Currency must be a 3-letter code such as MYR." };
      return { ok: true, options: { currency } };
    }
    case "date":
    case "datetime":
      // The first date column of a table becomes its "when it happened" field and defaults to now.
      return { ok: true, options: firstDate ? { defaultNow: true } : {} };
    default:
      return { ok: true, options: {} };
  }
}

/** Component rows of an app, with configs brought up to the latest registry version. */
async function appComponents(tx: Tx, tenantId: string, appId: string): Promise<(ComponentRef & { version: number })[]> {
  const rows = await tx.select().from(t.components).where(and(eq(t.components.tenantId, tenantId), eq(t.components.appId, appId)));
  return rows.flatMap((c) => {
    try {
      const m = migrateConfig(c.type as ComponentType, c.version, c.config);
      return [{ id: c.id, type: c.type, title: c.title, config: m.config, version: m.version }];
    } catch {
      return []; // an unreadable config is left alone; the renderer already shows it as invalid
    }
  });
}

async function applyUpdates(tx: Tx, tenantId: string, updates: FieldRemovalPlan["update"], versions: Map<string, number>) {
  for (const u of updates) {
    const version = versions.get(u.component.id)!;
    const v = validateComponentConfig(u.component.type, version, u.config);
    if (!v.ok) throw new Error(`Could not update "${u.component.title}": ${v.errors.join("; ")}`);
    await tx.update(t.components).set({ config: u.config, version }).where(and(eq(t.components.tenantId, tenantId), eq(t.components.id, u.component.id)));
  }
}

/** The full table and name clash checks, shared by the read before a context is written and the insert itself. */
function addRefusal(existing: Pick<t.Field, "label">[], label: string): string | null {
  // A table from before the limit keeps the columns it has; it just cannot get more.
  if (existing.length >= MAX_FIELDS_PER_TABLE) return FIELDS_FULL_MESSAGE;
  const clash = existing.find((f) => sameName(f.label) === sameName(label));
  return clash ? `This table already has a column called "${clash.label}".` : null;
}

/**
 * The column's context: the person's, else one written from the app, the table and its columns. Read before the
 * insert's transaction, so a refusal the insert would give (no table, a full table, a taken name, bad choices) is given
 * here without a model call.
 */
async function newColumnContext(tenantId: string, collectionId: string, input: NewFieldInput, label: string, type: t.FieldType, ask?: ContextWriter): Promise<Result<{ description: string }>> {
  const own = input.description?.trim().slice(0, FIELD_CONTEXT_MAX).trim();
  if (own) return { ok: true, description: own };
  const ctx = await withTenant(tenantId, (tx) => readTableContext(tx, tenantId, collectionId));
  if (!ctx) return { ok: false, error: "Table not found." };
  const refused = addRefusal(ctx.fields, label);
  if (refused) return { ok: false, error: refused };
  const built = buildOptions(input, type, false);
  if (!built.ok) return built;
  return { ok: true, description: await writeFieldContext(contextInput(ctx, { label, type, options: built.options }), ask) };
}

async function columnsLocked(tenantId: string, collectionId: string): Promise<boolean> {
  const [table] = await withTenant(tenantId, (tx) => tx.select({ locked: t.collections.schemaLocked }).from(t.collections).where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.id, collectionId))).limit(1));
  return table?.locked ?? false;
}

/** A refusal from a guard or limit trigger as this file's result, in its words. Anything else is thrown on. */
function refusedInWords<T>(e: unknown): Result<T> {
  const refused = limitErrorMessage(e);
  if (refused) return { ok: false, error: refused };
  throw e;
}

/** `ask` writes the context when the person gave none (default: the Qwen writer); tests pass their own. */
export async function addField(tenantId: string, collectionId: string, input: NewFieldInput, ask?: ContextWriter): Promise<Result<{ field: t.Field }>> {
  const label = input.label?.trim() ?? "";
  if (!label) return { ok: false, error: "Give the column a name." };
  if (label.length > 60) return { ok: false, error: "Column names can be at most 60 characters." };
  if (!(t.FIELD_TYPES as readonly string[]).includes(input.type)) return { ok: false, error: "Unknown column type." };
  const type = input.type as t.FieldType;
  if (!isUuid(collectionId)) return { ok: false, error: "Table not found." };
  if (await columnsLocked(tenantId, collectionId)) return { ok: false, error: COLUMNS_LOCKED_REASON };

  const context = await newColumnContext(tenantId, collectionId, input, label, type, ask);
  if (!context.ok) return context;
  const description = context.description;

  // A new field changes what a capture can fill: the capture pipeline's cached schema is dropped once this commits.
  return withTenant(tenantId, async (tx): Promise<Result<{ field: t.Field }>> => {
    // Locked, so two columns added at once cannot both slip under the limit.
    const [collection] = await tx.select().from(t.collections).where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.id, collectionId))).limit(1).for("update");
    if (!collection) return { ok: false, error: "Table not found." };
    const existing = await tx.select().from(t.fields).where(and(eq(t.fields.tenantId, tenantId), eq(t.fields.collectionId, collectionId)));
    const refused = addRefusal(existing, label);
    if (refused) return { ok: false, error: refused };

    const isDate = type === "date" || type === "datetime";
    const built = buildOptions(input, type, isDate && !collection.dateFieldKey);
    if (!built.ok) return built;

    const key = unique(slug(label, "column"), new Set(existing.map((f) => f.key)));
    const [field] = await tx
      .insert(t.fields)
      .values({
        tenantId,
        collectionId,
        key,
        label,
        type,
        options: built.options,
        description,
        position: Math.max(-1, ...existing.map((f) => f.position)) + 1,
      })
      .returning();

    // No existing record has this key yet, so occurred_at needs no recompute.
    if (isDate && !collection.dateFieldKey) await tx.update(t.collections).set({ dateFieldKey: key }).where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.id, collectionId)));

    const components = await appComponents(tx, tenantId, collection.appId);
    await applyUpdates(tx, tenantId, planFieldAddition(components, collection.key, key), new Map(components.map((c) => [c.id, c.version])));
    return { ok: true, field };
  }, { actor: "person" })
    .catch((e) => refusedInWords<{ field: t.Field }>(e))
    .finally(() => invalidateTenantSchema(tenantId));
}

/**
 * Sets one column's context, the only part of a column that can change (its key, name and type stay). Blank means
 * "write it for me": a line is written from the table, as for a new column. Never stores an empty context.
 */
export async function updateFieldContext(
  tenantId: string,
  collectionId: string,
  fieldId: string,
  given: string,
  ask?: ContextWriter,
): Promise<Result<{ field: t.Field }>> {
  if (!isUuid(collectionId)) return { ok: false, error: "Table not found." };
  if (!isUuid(fieldId)) return { ok: false, error: "Column not found." };
  if (await columnsLocked(tenantId, collectionId)) return { ok: false, error: COLUMNS_LOCKED_REASON };
  let description = given.trim().slice(0, FIELD_CONTEXT_MAX).trim();
  if (!description) {
    const ctx = await withTenant(tenantId, (tx) => readTableContext(tx, tenantId, collectionId));
    if (!ctx) return { ok: false, error: "Table not found." };
    const field = ctx.fields.find((f) => f.id === fieldId);
    if (!field) return { ok: false, error: "Column not found." };
    description = await writeFieldContext(contextInput(ctx, field), ask);
  }
  // The capture pipeline's cached schema carries the old context: dropped once this commits.
  return withTenant(tenantId, async (tx): Promise<Result<{ field: t.Field }>> => {
    const [field] = await tx
      .update(t.fields)
      .set({ description })
      .where(and(eq(t.fields.tenantId, tenantId), eq(t.fields.collectionId, collectionId), eq(t.fields.id, fieldId)))
      .returning();
    return field ? { ok: true, field } : { ok: false, error: "Column not found." };
  }, { actor: "person" })
    .catch((e) => refusedInWords<{ field: t.Field }>(e))
    .finally(() => invalidateTenantSchema(tenantId));
}

export async function removeField(
  tenantId: string,
  collectionId: string,
  fieldId: string,
): Promise<Result<{ key: string; removedComponents: string[]; clearedRecords: number }>> {
  if (!isUuid(collectionId)) return { ok: false, error: "Table not found." };
  if (!isUuid(fieldId)) return { ok: false, error: "Column not found." };
  return withTenant(tenantId, async (tx): Promise<Result<{ key: string; removedComponents: string[]; clearedRecords: number }>> => {
    const [collection] = await tx.select().from(t.collections).where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.id, collectionId))).limit(1);
    if (!collection) return { ok: false, error: "Table not found." };
    if (collection.schemaLocked) return { ok: false, error: COLUMNS_LOCKED_REASON };
    const fields = await tx.select().from(t.fields).where(and(eq(t.fields.tenantId, tenantId), eq(t.fields.collectionId, collectionId))).orderBy(t.fields.position);
    const field = fields.find((f) => f.id === fieldId);
    if (!field) return { ok: false, error: "Column not found." };
    const remaining = fields.filter((f) => f.id !== fieldId);
    if (remaining.length === 0) return { ok: false, error: "A table needs at least one column." };

    const components = await appComponents(tx, tenantId, collection.appId);
    const plan = planFieldRemoval(components, collection.key, field.key, remaining, field.type);
    for (const c of plan.remove) await tx.delete(t.components).where(and(eq(t.components.tenantId, tenantId), eq(t.components.id, c.id)));
    await applyUpdates(tx, tenantId, plan.update, new Map(components.map((c) => [c.id, c.version])));

    await tx.delete(t.fields).where(and(eq(t.fields.tenantId, tenantId), eq(t.fields.id, fieldId), eq(t.fields.collectionId, collectionId)));

    // Strip the values. If this was the table's date field, hand the role to the next date
    // column first and touch every row, so the trigger recomputes occurred_at for all of them.
    const wasDateField = collection.dateFieldKey === field.key;
    if (wasDateField) await tx.update(t.collections).set({ dateFieldKey: pickDateFieldKey(remaining) }).where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.id, collectionId)));
    const clearedRecords = await writeRecords(tx, { tenantId }, { op: "stripField", collectionId, key: field.key, everyRow: wasDateField });
    return { ok: true, key: field.key, removedComponents: plan.remove.map((c) => c.title), clearedRecords };
  }, { actor: "person" })
    .catch((e) => refusedInWords<{ key: string; removedComponents: string[]; clearedRecords: number }>(e))
    .finally(() => invalidateTenantSchema(tenantId));
}
