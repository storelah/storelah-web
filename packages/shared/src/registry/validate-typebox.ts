/**
 * The default validators behind the seam in ./validate.ts, with no Ajv: the Expo app (and any CI install without Ajv)
 * validates with these. They give the same answers as the web app's two Ajv instances (src/lib/registry/validate.ts):
 * the same `ok`, the same coerced value and the same error strings (agent/tests/validate-parity.test.ts holds them to it).
 *
 *  - `typeboxStrict`   = Ajv { allErrors: false, coerceTypes: false }: stops at the first failing keyword.
 *  - `typeboxCoercing` = Ajv { allErrors: true, coerceTypes: true, removeAdditional: "all" }: every error, "12.5" -> 12.5,
 *    unknown keys dropped. Like Ajv it rewrites the value in place.
 *
 * Why a walker and not `Value.Errors`: the record schema (./fields.ts) is plain JSON Schema with type arrays
 * (["number", "null"]), which TypeBox's Value does not check, and Ajv's coercion and keyword order are not Value.Convert's.
 * The registry's schemas use only the keywords below (Type.Object, Union of Literals, Array, String, Number, Integer,
 * Boolean, Unsafe enum). The date formats live in TypeBox's FormatRegistry, so `Value.Check` agrees with them too.
 */
import type { TSchema } from "@sinclair/typebox";
import { FormatRegistry } from "@sinclair/typebox";
import type { ValidationResult, Validator } from "./validate";

// --- formats: ajv-formats "full" mode ---------------------------------------------------------------------------

const DATE = /^(\d\d\d\d)-(\d\d)-(\d\d)$/;
const DAYS = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const TIME = /^(\d\d):(\d\d):(\d\d(?:\.\d+)?)(z|([+-])(\d\d)(?::?(\d\d))?)?$/i;
const isLeapYear = (y: number) => y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);

/** RFC 3339 full-date: "2026-02-30" is not a date. */
export function isDate(str: string): boolean {
  const m = DATE.exec(str);
  if (!m) return false;
  const [year, month, day] = [+m[1], +m[2], +m[3]];
  return month >= 1 && month <= 12 && day >= 1 && day <= (month === 2 && isLeapYear(year) ? 29 : DAYS[month]);
}

/** RFC 3339 time with a required time zone (ajv-formats' strict "date-time"), leap seconds included. */
function isTime(str: string): boolean {
  const m = TIME.exec(str);
  if (!m) return false;
  const [hr, min, sec] = [+m[1], +m[2], +m[3]];
  const tzSign = m[5] === "-" ? -1 : 1;
  const tzH = +(m[6] || 0);
  const tzM = +(m[7] || 0);
  if (tzH > 23 || tzM > 59 || !m[4]) return false;
  if (hr <= 23 && min <= 59 && sec < 60) return true;
  const utcMin = min - tzM * tzSign;
  const utcHr = hr - tzH * tzSign - (utcMin < 0 ? 1 : 0);
  return (utcHr === 23 || utcHr === -1) && (utcMin === 59 || utcMin === -1) && sec < 61;
}

/** "2026-10-15T09:30:00+08:00"; a date-time without a time zone is invalid. */
export function isDateTime(str: string): boolean {
  const parts = str.split(/t|\s/i);
  return parts.length === 2 && isDate(parts[0]) && isTime(parts[1]);
}

FormatRegistry.Set("date", isDate);
FormatRegistry.Set("date-time", isDateTime);

// --- the walker -------------------------------------------------------------------------------------------------

type Schema = {
  type?: string | string[];
  enum?: unknown[];
  const?: unknown;
  anyOf?: Schema[];
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  format?: string;
  minItems?: number;
  maxItems?: number;
  items?: Schema;
  required?: string[];
  properties?: Record<string, Schema>;
  additionalProperties?: boolean;
};
/**
 * `composite`: inside an anyOf branch. There Ajv (compositeRule) records a type error and goes on to the untyped
 * keywords (a wrong-typed literal gives "must be string" and "must be equal to constant"); within a typed keyword group
 * (required, maxLength/pattern/format, ...), the next group, the next item or property, and the next additional
 * property it still stops unless `allErrors`.
 */
type Ctx = { allErrors: boolean; composite: boolean; coerce: boolean; errors: string[] };
type Slot = { get(): unknown; set(v: unknown): void };

/** Ajv's keyword groups, in Ajv's order; a single-type schema with keywords of its type reports a type error late. */
const GROUP_KEYWORDS: Record<string, (keyof Schema)[]> = {
  number: ["maximum", "minimum"],
  string: ["maxLength", "minLength", "pattern", "format"],
  array: ["maxItems", "minItems", "items"],
  object: ["required", "additionalProperties", "properties"],
};
const COERCIBLE = new Set(["string", "number", "integer", "boolean", "null"]);

function isType(t: string, d: unknown): boolean {
  switch (t) {
    case "string":
    case "boolean":
      return typeof d === t;
    case "number":
      return typeof d === "number";
    case "integer":
      return typeof d === "number" && !(d % 1) && !Number.isNaN(d);
    case "null":
      return d === null;
    case "array":
      return Array.isArray(d);
    case "object":
      return !!d && typeof d === "object" && !Array.isArray(d);
  }
  return true;
}

/** Ajv's coerceTypes: the first target type the value converts to wins; undefined when none does. */
function coerceTo(t: string, d: unknown): unknown {
  const s = typeof d;
  switch (t) {
    case "string":
      return s === "number" || s === "boolean" ? "" + d : d === null ? "" : undefined;
    case "number":
    case "integer":
      if (s === "boolean" || d === null) return +(d as number);
      // eslint-disable-next-line eqeqeq
      return s === "string" && d && d == +(d as string) && (t === "number" || !(+(d as string) % 1))
        ? +(d as string)
        : undefined;
    case "boolean":
      return d === "false" || d === 0 || d === null ? false : d === "true" || d === 1 ? true : undefined;
    case "null":
      return d === "" || d === 0 || d === false ? null : undefined;
  }
  return undefined;
}

function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => equal((a as never)[k], (b as never)[k]));
}

const pointer = (path: string, key: string | number) =>
  `${path}/${String(key).replace(/~/g, "~0").replace(/\//g, "~1")}`;

/** Validates the value in `slot` at `path`; false on the first failure unless allErrors. */
function walk(schema: Schema, slot: Slot, path: string, ctx: Ctx): boolean {
  const start = ctx.errors.length;
  const fail = (message: string, at = path) => {
    ctx.errors.push(`${at || "/"} ${message}`);
    return ctx.allErrors || ctx.composite;
  };
  // Inside a typed keyword group Ajv puts the rest of the group in an else branch, so without allErrors it stops at
  // the first failing keyword even under compositeRule (anyOf).
  const groupFail = (message: string, at = path) => {
    ctx.errors.push(`${at || "/"} ${message}`);
    return ctx.allErrors;
  };
  const types = schema.type === undefined ? [] : Array.isArray(schema.type) ? schema.type : [schema.type];
  const coercible = ctx.coerce ? types.filter((t) => COERCIBLE.has(t)) : [];
  const has = (k: keyof Schema) => schema[k] !== undefined;
  const late = coercible.length === 0 && types.length === 1 && (GROUP_KEYWORDS[types[0]] ?? []).some(has);
  const typeMessage = `must be ${types.join(",")}`;

  if (types.length > 0 && !late && !types.some((t) => isType(t, slot.get()))) {
    const coerced = coercible.reduce<unknown>(
      (found, t) => (found === undefined ? coerceTo(t, slot.get()) : found),
      undefined,
    );
    if (coerced !== undefined) slot.set(coerced);
    else if (!fail(typeMessage)) return false;
  }
  const d = slot.get();

  // The untyped keywords.
  if (has("const") && !equal(d, schema.const) && !fail("must be equal to constant")) return false;
  if (schema.enum && !schema.enum.some((e) => equal(d, e)) && !fail("must be equal to one of the allowed values"))
    return false;
  if (schema.anyOf) {
    const before = ctx.errors.length;
    const outer = ctx.composite;
    ctx.composite = true;
    const passed = schema.anyOf.some((s) => walk(s, slot, path, ctx));
    ctx.composite = outer;
    if (passed) ctx.errors.length = before;
    else if (!fail("must match a schema in anyOf")) return false;
  }
  if (!ctx.allErrors && ctx.errors.length > start) return false;

  // The typed keyword groups, each only for a value of its type.
  for (const group of ["number", "string", "array", "object"] as const) {
    const used = GROUP_KEYWORDS[group].some(has);
    if (!used) continue;
    if (!isType(group, d)) {
      if (late && types[0] === group && !fail(typeMessage)) return false;
      continue;
    }
    if (!keywords(group, schema, d, path, ctx, groupFail)) return false;
    if (!ctx.allErrors && ctx.errors.length > start) return false;
  }
  return ctx.errors.length === start;
}

function keywords(
  group: string,
  s: Schema,
  d: unknown,
  path: string,
  ctx: Ctx,
  fail: (m: string, at?: string) => boolean,
): boolean {
  if (group === "number") {
    const n = d as number;
    if (s.maximum !== undefined && !(n <= s.maximum) && !fail(`must be <= ${s.maximum}`)) return false;
    if (s.minimum !== undefined && !(n >= s.minimum) && !fail(`must be >= ${s.minimum}`)) return false;
  } else if (group === "string") {
    const str = d as string;
    const len = [...str].length;
    if (s.maxLength !== undefined && len > s.maxLength && !fail(`must NOT have more than ${s.maxLength} characters`))
      return false;
    if (s.minLength !== undefined && len < s.minLength && !fail(`must NOT have fewer than ${s.minLength} characters`))
      return false;
    if (s.pattern !== undefined && !new RegExp(s.pattern, "u").test(str) && !fail(`must match pattern "${s.pattern}"`))
      return false;
    if (s.format !== undefined) {
      const check = FormatRegistry.Get(s.format); // an unknown format is ignored, as Ajv does with strict: false
      if (check && !check(str) && !fail(`must match format "${s.format}"`)) return false;
    }
  } else if (group === "array") {
    const arr = d as unknown[];
    if (s.maxItems !== undefined && arr.length > s.maxItems && !fail(`must NOT have more than ${s.maxItems} items`))
      return false;
    if (s.minItems !== undefined && arr.length < s.minItems && !fail(`must NOT have fewer than ${s.minItems} items`))
      return false;
    if (s.items) {
      for (let i = 0; i < arr.length; i++) {
        const slot = { get: () => arr[i], set: (v: unknown) => (arr[i] = v) };
        if (!walk(s.items, slot, pointer(path, i), ctx) && !ctx.allErrors) return false;
      }
    }
  } else {
    const obj = d as Record<string, unknown>;
    for (const key of s.required ?? []) {
      if (obj[key] === undefined && !fail(`must have required property '${key}'`)) return false;
    }
    const props = s.properties;
    if (props || s.additionalProperties === false) {
      for (const key of Object.keys(obj)) {
        if (props && Object.prototype.hasOwnProperty.call(props, key)) continue;
        if (ctx.coerce) delete obj[key];
        else if (s.additionalProperties === false) {
          if (!fail("must NOT have additional properties")) return false;
          if (!ctx.allErrors) break; // Ajv stops at the first one without allErrors, also inside anyOf
        }
      }
    }
    for (const [key, sub] of Object.entries(props ?? {})) {
      if (obj[key] === undefined) continue;
      const slot = { get: () => obj[key], set: (v: unknown) => (obj[key] = v) };
      if (!walk(sub, slot, pointer(path, key), ctx) && !ctx.allErrors) return false;
    }
  }
  return true;
}

function validator(allErrors: boolean, coerce: boolean): Validator {
  return {
    check<T>(schema: TSchema | object, value: unknown): ValidationResult<T> {
      const ctx: Ctx = { allErrors, composite: false, coerce, errors: [] };
      const box = { value };
      walk(schema as Schema, { get: () => box.value, set: (v) => (box.value = v) }, "", ctx);
      return ctx.errors.length === 0 ? { ok: true, value: box.value as T } : { ok: false, errors: ctx.errors };
    },
  };
}

/** Ajv { allErrors: false, coerceTypes: false }: the first error only. */
export const typeboxStrict: Validator = validator(false, false);
/** Ajv { allErrors: true, coerceTypes: true, removeAdditional: "all" }: every error, coerced in place. */
export const typeboxCoercing: Validator = validator(true, true);
