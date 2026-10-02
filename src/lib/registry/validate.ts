/**
 * One Ajv instance, compiled once per schema and cached. Used for:
 *  - component configs (registry schema for the config's type + version)
 *  - record values (schema derived from the collection's fields)
 *  - LLM output (the ops list that builds an app)
 * Everything the LLM produces passes through here before it touches the
 * database or the renderer.
 */
import Ajv, { type ErrorObject, type ValidateFunction } from "ajv";
import addFormats from "ajv-formats";
import type { TSchema } from "@sinclair/typebox";
import type { Field } from "@/lib/db/schema";
import { registryEntry, type ComponentType } from "./components";
import { recordSchemaFor } from "./fields";

const ajv = new Ajv({ allErrors: false, strict: false, coerceTypes: false });
addFormats(ajv);

/** Same rules, but with type coercion, for values typed by a person or an LLM ("5" -> 5). */
const ajvCoercing = new Ajv({ allErrors: true, strict: false, coerceTypes: true, removeAdditional: "all" });
addFormats(ajvCoercing);

const cache = new WeakMap<object, ValidateFunction>();

function compiled(instance: Ajv, schema: object): ValidateFunction {
  let fn = cache.get(schema);
  if (!fn) {
    fn = instance.compile(schema);
    cache.set(schema, fn);
  }
  return fn;
}

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; errors: string[] };

export function formatErrors(errors: ErrorObject[] | null | undefined): string[] {
  return (errors ?? []).map((e) => `${e.instancePath || "/"} ${e.message ?? "invalid"}`);
}

export function validateAgainst<T>(schema: TSchema | object, value: unknown): ValidationResult<T> {
  const fn = compiled(ajv, schema);
  return fn(value) ? { ok: true, value: value as T } : { ok: false, errors: formatErrors(fn.errors) };
}

export function validateComponentConfig(type: string, version: number, config: unknown) {
  const entry = registryEntry(type, version);
  if (!entry) return { ok: false as const, errors: [`Unknown component ${type} v${version}`] };
  return validateAgainst<Record<string, unknown>>(entry.schema, config);
}

/**
 * Validates and coerces a record against its collection's fields.
 * The result has exactly one key per field: coercion rewrites "12.5" -> 12.5,
 * unknown keys are dropped, and a value that was not given (absent, undefined
 * or "") is stored as null.
 */
export function validateRecord(
  fieldRows: Pick<Field, "key" | "type" | "options" | "required">[],
  data: unknown,
): ValidationResult<Record<string, unknown>> {
  const input = (data ?? {}) as Record<string, unknown>;
  const copy: Record<string, unknown> = {};
  for (const f of fieldRows) {
    const v = input[f.key];
    copy[f.key] = v === undefined || v === "" ? null : v;
  }
  const fn = ajvCoercing.compile(recordSchemaFor(fieldRows)); // per-call: field sets are dynamic and small
  return fn(copy) ? { ok: true, value: copy } : { ok: false, errors: formatErrors(fn.errors) };
}

/** True when the record carries no value at all. */
export function isBlankRecord(data: Record<string, unknown>): boolean {
  return Object.values(data).every((v) => v === null || v === undefined || v === "");
}

export type { ComponentType };
