/**
 * What a person reads when an entry does not pass the record check. The check (./validate.ts) and the server's 400
 * speak Ajv's words (`/<key> <message>`, e.g. "/amount must be >= 0"), which are a contract for code, not text for a
 * person. These turn them into how to fix each value: per field for a form that shows errors inline (the Expo app),
 * or as one plain sentence naming the column for a form that shows a single message (the web).
 */
import type { FieldLike } from "../domain/dto";
import { MAX_FIELD_TEXT } from "./fields";

/** 2000 -> "2,000", without Intl (Hermes builds differ). */
const grouped = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** Whether a field is a clock field (`options.clock`), from options a form may hold as anything (null on the wire). */
const isClock = (options: unknown) =>
  typeof options === "object" && options !== null && "clock" in options && options.clock === true;

/** How to fix a value of each type, said once per field; a clock field's time as its pattern takes it (round 93). */
export function hintFor(field: Pick<FieldLike, "type"> & { options?: unknown }): string {
  if (field.type === "text" && isClock(field.options)) return "Enter a time as HH:MM, from 00:00 to 23:59.";
  switch (field.type) {
    case "number":
      return "Enter a number.";
    case "currency":
      return "Enter an amount of 0 or more.";
    case "date":
      return "Enter a date as YYYY-MM-DD.";
    case "datetime":
      return "Enter a date and time as YYYY-MM-DD HH:MM.";
    case "select":
      return "Choose one of the options.";
    case "boolean":
      return "Choose yes or no.";
    case "text":
      return `Keep it under ${grouped(MAX_FIELD_TEXT)} characters.`;
    case "location":
      return "Type the place, or use your current location.";
  }
}

/** `/<key>...<space>`, after the "row N: " a multi-row capture confirm puts in front. */
const AT = /^(?:row (\d+): )?\/([^/\s]+)\S*\s/;

/** True for Ajv's words (a JSON pointer first), which never go to a person as they are. */
const isValidatorText = (e: string) => /^(?:row \d+: )?\//.test(e);

/**
 * Validation messages as one message per field, saying how to fix it; a message on no field (or an unknown one)
 * becomes the entry's message.
 */
export function fieldErrors(
  fields: readonly (Pick<FieldLike, "key" | "type"> & { options?: unknown })[],
  errors: readonly string[],
): { fields: Record<string, string>; message: string | null } {
  const out: Record<string, string> = {};
  const rest: string[] = [];
  for (const e of errors) {
    const key = AT.exec(e)?.[2];
    const f = key ? fields.find((x) => x.key === key) : undefined;
    if (f) out[f.key] ??= hintFor(f);
    else rest.push(e);
  }
  return { fields: out, message: rest.length ? rest.join(" ") : null };
}

/** What a single-message form says when the check left nothing a person can act on. */
export const ENTRY_INVALID = "Check what you typed and try again.";

/**
 * Validation messages as plain sentences naming each column ("Amount: Enter an amount of 0 or more."), once per
 * column (and row); the server's own sentences ("This table is full ...") are kept, and validator words on no known
 * column become ENTRY_INVALID.
 */
export function entryErrorText(
  fields: readonly (Pick<FieldLike, "key" | "label" | "type"> & { options?: unknown })[],
  errors: readonly string[],
): string {
  const out: string[] = [];
  const add = (s: string) => {
    if (!out.includes(s)) out.push(s);
  };
  for (const e of errors) {
    const m = AT.exec(e);
    const f = m ? fields.find((x) => x.key === m[2]) : undefined;
    if (f) add(`${m?.[1] ? `Row ${m[1]}, ` : ""}${f.label}: ${hintFor(f)}`);
    else add(isValidatorText(e) ? ENTRY_INVALID : e);
  }
  return out.join(" ") || ENTRY_INVALID;
}
