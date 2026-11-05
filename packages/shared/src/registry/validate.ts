/**
 * The validator seam. Every component config, record and LLM reply passes a validator before it touches the database
 * or the renderer; this file says what a validator is and runs the platform's checks through one. Two are in play:
 *  - `strict`: component configs and LLM output (no coercion, the first error only);
 *  - `coercing`: record values typed by a person or an LLM ("5" -> 5, unknown keys dropped, every error).
 * The defaults are TypeBox-only (./validate-typebox.ts) so this package never needs Ajv; the web app binds its two Ajv
 * instances at load (src/lib/registry/validate.ts calls `setValidators`). Error strings are Ajv's
 * `<instancePath or "/"> <message>` either way.
 */
import type { TSchema } from "@sinclair/typebox";
import { moduleFor, registryEntry } from "./components";
import { asLocation } from "../location";
import { recordSchemaFor, type RecordSchemaOptions } from "./fields";
import { typeboxCoercing, typeboxStrict } from "./validate-typebox";

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; errors: string[] };

export type Validator = { check<T>(schema: TSchema | object, value: unknown): ValidationResult<T> };

export { typeboxCoercing, typeboxStrict };

const bound: { strict: Validator; coercing: Validator } = { strict: typeboxStrict, coercing: typeboxCoercing };

/** Replaces the default validators (the web app passes Ajv). */
export function setValidators(v: Partial<typeof bound>): void {
  Object.assign(bound, v);
}

/** The validators currently bound. */
export function validators(): Readonly<typeof bound> {
  return { ...bound };
}

/** Checks a value against a schema with the strict validator. */
export function validateAgainst<T>(
  schema: TSchema | object,
  value: unknown,
  v: Validator = bound.strict,
): ValidationResult<T> {
  return v.check<T>(schema, value);
}

/** Checks a config against the registry's schema for its type + version. */
export function validateComponentConfig(
  type: string,
  version: number,
  config: unknown,
  v: Validator = bound.strict,
): ValidationResult<Record<string, unknown>> {
  const entry = registryEntry(type, version);
  if (!entry) return { ok: false, errors: [`Unknown component ${type} v${version}`] };
  const r = v.check<Record<string, unknown>>(entry.schema, config);
  // The module's own check reads the latest shape only (a `blocks` tree); older versions are migrated before use.
  const m = moduleFor(type);
  if (!r.ok || !m || m.version !== version) return r;
  const problems = m.check(r.value);
  return problems.length ? { ok: false, errors: problems.map((p) => `/ ${p}`) } : r;
}

/**
 * Validates and coerces a record against its collection's fields.
 * The result has exactly one key per field: coercion rewrites "12.5" -> 12.5,
 * unknown keys are dropped, and a value that was not given (absent, undefined
 * or "") is stored as null. `options.signed` names the currency column that may hold a negative, for a caller allowed
 * to store one; without it every amount stays at 0 or more.
 */
export function validateRecord(
  fieldRows: Parameters<typeof recordSchemaFor>[0],
  data: unknown,
  v: Validator = bound.coercing,
  options: RecordSchemaOptions = {},
): ValidationResult<Record<string, unknown>> {
  const input = (data ?? {}) as Record<string, unknown>;
  const copy: Record<string, unknown> = {};
  for (const f of fieldRows) {
    const value = input[f.key];
    // A place typed or said arrives as words: stored as { label } (../location.ts). Anything else is checked as given.
    const place =
      f.type === "location" && (typeof value === "string" || isPlainObject(value)) ? asLocation(value) : value;
    copy[f.key] = place === undefined || place === "" ? null : place;
  }
  const r = v.check<Record<string, unknown>>(recordSchemaFor(fieldRows, options), copy);
  return r.ok ? { ok: true, value: copy } : r;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** True when the record carries no value at all. */
export function isBlankRecord(data: Record<string, unknown>): boolean {
  return Object.values(data).every((v) => v === null || v === undefined || v === "");
}
