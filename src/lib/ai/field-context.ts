/**
 * A field's context (`fields.description`): the one line that says what the field's value is ("Amount in ringgit,
 * digits only"), which the capture's EXTRACT step reads to fill the field from a spoken sentence. It is mandatory
 * (drizzle/0007_fields_description_nonempty.sql), so whenever a field has none this writes one: one short Qwen call
 * (QWEN_MODEL_EXTRACT; prompts in src/prompts/PROMPTS-FIELD-CONTEXT) from the app, the table and the table's other
 * fields. When the model fails, the field's label stands in, so a context is never empty.
 *
 * Callers:
 *  - addField and updateFieldContext (src/lib/schema-edit.ts): a column added or edited with a blank context.
 *  - ensureFieldContexts: fills the blank contexts of one table, for fields from before the context was mandatory.
 *    The capture pipeline (src/lib/ingest/read-entry.ts withContexts) calls it before EXTRACT reads a table that has a
 *    field with a blank context, and confirmCapture likewise, so EXTRACT reads a context for every field.
 */
import { Type } from "@sinclair/typebox";
import { and, asc, eq } from "drizzle-orm";
import { withTenant, type Tx } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { invalidateTenantSchema } from "@/lib/ingest/schema-cache";
import { currencyName } from "@/lib/registry/fields";
import { withUsageStep } from "@/lib/usage/context";
import { FIELD_CONTEXT_SYSTEM_PROMPT } from "@/prompts/PROMPTS-FIELD-CONTEXT/WRITE/system";
import { fieldContextUserPrompt, type FieldContextPromptInput } from "@/prompts/PROMPTS-FIELD-CONTEXT/WRITE/user";
import { extractModel, generateValidatedJson } from "./qwen";

/** The longest context a field keeps (the blueprint schema's and addField's cap). */
export const FIELD_CONTEXT_MAX = 200;

/** What the context of one field is written from. */
export type FieldContextInput = FieldContextPromptInput;

/** Writes one context line for a field, or throws. The default asks Qwen; tests pass their own. */
export type ContextWriter = (input: FieldContextInput) => Promise<string>;

const ReplySchema = Type.Object({ description: Type.String({ minLength: 1, maxLength: FIELD_CONTEXT_MAX }) }, { additionalProperties: false });

/** The model's line as stored: its first line, without wrapping quotes or a closing full stop, capped. "" when nothing is left. */
export function cleanContext(raw: string): string {
  const line = (raw.split(/\r?\n/).find((l) => l.trim()) ?? "").trim();
  return line
    .replace(/^["'“‘]+|["'”’]+$/g, "")
    .replace(/\.+$/, "")
    .trim()
    .slice(0, FIELD_CONTEXT_MAX)
    .trim();
}

const askQwen: ContextWriter = async (input) => {
  const { value } = await withUsageStep("field-context", () =>
    generateValidatedJson<{ description: string }>({
      model: extractModel(),
      system: FIELD_CONTEXT_SYSTEM_PROMPT,
      prompt: fieldContextUserPrompt(input),
      schema: ReplySchema,
      lint: (v) => (cleanContext(v.description) ? [] : ["description: write the line that says what the value is"]),
      temperature: 0.2,
    }),
  );
  return value.description;
};

/** The model's line for a field, cleaned; null when the model failed or wrote nothing usable. Never throws. */
async function draftContext(input: FieldContextInput, ask: ContextWriter): Promise<string | null> {
  try {
    return cleanContext(await ask(input)) || null;
  } catch (e) {
    // The reason only (a timeout, a refused key): the prompt carries the person's table and column names.
    console.warn(`[field-context] could not write a context for a ${input.field.type} field: ${(e as Error).name}`);
    return null;
  }
}

/** The label as a context: what stands in when no line could be written. */
const labelContext = (label: string) => label.trim().slice(0, FIELD_CONTEXT_MAX) || "Value";

/**
 * One context line for a field: the model's, or the field's label when the model fails or writes nothing. Never empty
 * and never throws for a model failure.
 */
export async function writeFieldContext(input: FieldContextInput, ask: ContextWriter = askQwen): Promise<string> {
  return (await draftContext(input, ask)) ?? labelContext(input.field.label);
}

/** The table a field is (or will be) in, as the writer reads it: app, table, its fields, and the tenant's money. */
export type TableContext = {
  app: { name: string; description: string };
  table: { label: string; description: string };
  fields: Pick<t.Field, "id" | "label" | "type" | "options">[];
  /** The tenant's currency and locale, for a money field that names no currency of its own. */
  tenant: { currency: string; locale: string };
};

/** The app, table, fields and tenant money of one collection, read inside `tx`. Null when the collection is not the tenant's. */
export async function readTableContext(tx: Tx, tenantId: string, collectionId: string): Promise<(Omit<TableContext, "fields"> & { collection: t.Collection; fields: t.Field[] }) | null> {
  const [row] = await tx
    .select({ collection: t.collections, app: { name: t.apps.name, description: t.apps.description } })
    .from(t.collections)
    .innerJoin(t.apps, eq(t.apps.id, t.collections.appId))
    .where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.id, collectionId)))
    .limit(1);
  if (!row) return null;
  const [tenant] = await tx.select({ currency: t.tenants.currency, locale: t.tenants.locale }).from(t.tenants).where(eq(t.tenants.id, tenantId)).limit(1);
  const fields = await tx.select().from(t.fields).where(and(eq(t.fields.tenantId, tenantId), eq(t.fields.collectionId, collectionId))).orderBy(asc(t.fields.position));
  return {
    collection: row.collection,
    app: row.app,
    table: { label: row.collection.label, description: row.collection.description },
    fields,
    tenant: { currency: tenant?.currency ?? "MYR", locale: tenant?.locale ?? "en-MY" },
  };
}

/** The writer's input for `field` in `ctx`: the field (an existing one is left out of "the other fields"). */
export function contextInput(ctx: TableContext, field: { id?: string; label: string; type: t.FieldType; options: t.FieldOptions }): FieldContextInput {
  const code = field.type === "currency" ? field.options.currency || ctx.tenant.currency : null;
  const name = code ? currencyName(code, ctx.tenant.locale) : null;
  return {
    app: ctx.app,
    table: ctx.table,
    field: { label: field.label, type: field.type, options: field.options },
    others: ctx.fields.filter((f) => f.id !== field.id).map((f) => ({ label: f.label, type: f.type })),
    ...(code ? { currency: name && name !== code ? `${name} (${code})` : code } : {}),
  };
}

/** Runs of ensureFieldContexts in progress in this process, by tenant and collection: a second caller shares the first. */
const running = new Map<string, Promise<t.Field[]>>();

/** How long a field whose context could not be written is not asked for again in this process (ms). */
export const FIELD_CONTEXT_RETRY_MS = 10 * 60_000;
/** Field id -> when its context last could not be written: such a field reads as its label until FIELD_CONTEXT_RETRY_MS has passed. */
const failedAt = new Map<string, number>();
const recentlyFailed = (fieldId: string, now: number) => {
  const at = failedAt.get(fieldId);
  if (at === undefined) return false;
  if (now - at < FIELD_CONTEXT_RETRY_MS) return true;
  failedAt.delete(fieldId);
  return false;
};
/** Forgets which fields failed (tests). */
export function forgetFieldContextFailures(): void {
  failedAt.clear();
}

/**
 * Fills every blank context of one collection and returns its fields (in position order) with the contexts they now
 * have. Contract, for the capture pipeline:
 *  - No blank context: one read, no model call, nothing written.
 *  - Otherwise one model call per blank field, in parallel and outside any transaction, then one short transaction that
 *    saves each line only where the context is still blank (a person's edit or another run that got there first wins),
 *    and the tenant's cached schema (src/lib/ingest/schema-cache.ts) is dropped so the next capture reads them.
 *  - A field whose line could not be written keeps its blank context in the database and comes back with its label as
 *    the context, so what the caller hands to EXTRACT is never empty. It is not asked for again in this process for
 *    FIELD_CONTEXT_RETRY_MS (10 min), so a writer that keeps failing is not paid for (nor waited on) by every capture.
 *  - Safe to run twice at once: in one process the second call shares the first; across processes the conditional
 *    save keeps the first line written.
 *  - Returns [] when the collection is not the tenant's. Database errors are thrown; model failures never are.
 */
export function ensureFieldContexts(tenantId: string, collectionId: string, ask: ContextWriter = askQwen): Promise<t.Field[]> {
  const key = `${tenantId}:${collectionId}`;
  const inFlight = running.get(key);
  if (inFlight) return inFlight;
  const run = fillBlankContexts(tenantId, collectionId, ask).finally(() => running.delete(key));
  running.set(key, run);
  return run;
}

async function fillBlankContexts(tenantId: string, collectionId: string, ask: ContextWriter): Promise<t.Field[]> {
  const ctx = await withTenant(tenantId, (tx) => readTableContext(tx, tenantId, collectionId));
  if (!ctx) return [];
  const started = Date.now();
  const blank = ctx.fields.filter((f) => !f.description.trim() && !recentlyFailed(f.id, started));
  if (blank.length === 0) return ctx.fields.map((f) => (f.description.trim() ? f : { ...f, description: labelContext(f.label) }));

  const drafts = await Promise.all(blank.map(async (f) => ({ field: f, line: await draftContext(contextInput(ctx, f), ask) })));
  for (const d of drafts) {
    if (d.line == null) failedAt.set(d.field.id, Date.now());
    else failedAt.delete(d.field.id);
  }
  const written = drafts.filter((d): d is { field: t.Field; line: string } => d.line != null);
  let saved = new Map<string, string>();
  if (written.length) {
    // The app filling in its own blank line, not a change of column, so fields_guard lets it through on a locked table.
    saved = await withTenant(tenantId, async (tx) => {
      const out = new Map<string, string>();
      for (const { field, line } of written) {
        const [row] = await tx
          .update(t.fields)
          .set({ description: line })
          .where(and(eq(t.fields.tenantId, tenantId), eq(t.fields.id, field.id), eq(t.fields.description, field.description)))
          .returning({ id: t.fields.id, description: t.fields.description });
        if (row) out.set(row.id, row.description);
      }
      return out;
    }, { actor: "app" }).finally(() => invalidateTenantSchema(tenantId));
  }
  // A line another writer saved first is not in `saved`: the fields are read again so the caller gets what is stored.
  const lost = written.some((w) => !saved.has(w.field.id));
  const rows = lost ? ((await withTenant(tenantId, (tx) => readTableContext(tx, tenantId, collectionId)))?.fields ?? ctx.fields) : ctx.fields;
  return rows.map((f) => {
    const description = saved.get(f.id) ?? f.description;
    return { ...f, description: description.trim() ? description : labelContext(f.label) };
  });
}
