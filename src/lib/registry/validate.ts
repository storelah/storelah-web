/**
 * One Ajv instance, compiled once per schema and cached. Used for:
 *  - component configs (registry schema for the config's type + version)
 *  - record values (schema derived from the collection's fields)
 *  - LLM output (the ops list that builds an app)
 * Everything the LLM produces passes through here before it touches the
 * database or the renderer. The checks themselves live in the shared seam
 * (packages/shared/src/registry/validate.ts); this file binds both Ajv
 * instances into it at load.
 */
import Ajv, { type ErrorObject, type ValidateFunction } from "ajv";
import addFormats from "ajv-formats";
import type { TSchema } from "@sinclair/typebox";
import type { Field } from "@/lib/db/schema";
import * as shared from "@storelah/shared/registry/validate";
import type { ValidationResult, Validator } from "@storelah/shared/registry/validate";
import type { RecordSchemaOptions } from "@storelah/shared/registry/fields";
import type { ComponentType } from "./components";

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

export type { ValidationResult };

export function formatErrors(errors: ErrorObject[] | null | undefined): string[] {
  return (errors ?? []).map((e) => `${e.instancePath || "/"} ${e.message ?? "invalid"}`);
}

/** `ajv` behind the shared seam: compiled once per schema, the first error only. */
export const ajvStrict: Validator = {
  check<T>(schema: TSchema | object, value: unknown): ValidationResult<T> {
    const fn = compiled(ajv, schema);
    return fn(value) ? { ok: true, value: value as T } : { ok: false, errors: formatErrors(fn.errors) };
  },
};

/** `ajvCoercing` behind the shared seam: compiled per call (record field sets are dynamic and small), every error. */
export const ajvCoercingValidator: Validator = {
  check<T>(schema: TSchema | object, value: unknown): ValidationResult<T> {
    const fn = ajvCoercing.compile(schema);
    return fn(value) ? { ok: true, value: value as T } : { ok: false, errors: formatErrors(fn.errors) };
  },
};

// Bound at load: the shared rules and anything else that reads the seam's defaults validate with Ajv on the web.
shared.setValidators({ strict: ajvStrict, coercing: ajvCoercingValidator });

export function validateAgainst<T>(schema: TSchema | object, value: unknown): ValidationResult<T> {
  return ajvStrict.check<T>(schema, value);
}

export function validateComponentConfig(type: string, version: number, config: unknown) {
  return shared.validateComponentConfig(type, version, config, ajvStrict);
}

/**
 * Validates and coerces a record against its collection's fields.
 * The result has exactly one key per field: coercion rewrites "12.5" -> 12.5,
 * unknown keys are dropped, and a value that was not given (absent, undefined
 * or "") is stored as null. `options.signed` is the shared check's: the one currency column that may go negative.
 */
export function validateRecord(
  fieldRows: Pick<Field, "key" | "type" | "options" | "required">[],
  data: unknown,
  options: RecordSchemaOptions = {},
): ValidationResult<Record<string, unknown>> {
  return shared.validateRecord(fieldRows, data, ajvCoercingValidator, options);
}

export const isBlankRecord = shared.isBlankRecord;

export type { ComponentType };
