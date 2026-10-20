/**
 * Shapes shared by the deterministic extraction (parse.ts, record.ts) and its two callers: the web capture pipeline
 * (src/lib/ai/pipeline.ts) and the voice agent (agent/, which re-exports these from agent/contracts.ts).
 * Types and two constants only: no runtime code here.
 */
import type { Field } from "@/lib/db/schema";

export type ValueRole = "amount" | "number" | "quantity" | "date" | "datetime";

export type Candidate = {
  /** Option key used when Jev has to pick among several (c0, c1, …). */
  key: string;
  role: ValueRole;
  /** number for amount/number/quantity; YYYY-MM-DD for date; ISO string for datetime. */
  value: number | string;
  /** The words it came from, as said. */
  text: string;
  span: [number, number];
  /** Currency or unit when said ("RM", "ringgit", "kg", "km"). */
  unit?: string;
  /**
   * A price said as two numbers ("fifteen sixty nine" = 15.69): the two numbers as said ([15, 69]), for a table where
   * they are two values rather than one price (the record builder splits it there).
   */
  parts?: [number, number];
};

export type ParsedValues = {
  candidates: Candidate[];
  /** True when the text looks like an entry even without Jev (an amount, a quantity with unit, a date word). */
  looksLikeIngest: boolean;
  /**
   * True when two number words that may be a price were kept as a year, money said or not ("paid school fees twenty
   * twenty six 500", "shirt nineteen ninety nine"): in a table with a money field, which number is the price (if any)
   * is then a reading of the sentence, never the fast path's.
   */
  heldYear?: boolean;
  /**
   * True when a number was read through a construction a rule can misread, or left unread beside one: a scale word
   * (hundred, thousand, juta, k, grand), a fraction (half, quarter, setengah, suku, "and a half", "a third of"), the
   * Malay se- prefix, a price said as two numbers ("seven fifty"), a minor-unit word (sen, cents, pence) or a year-like
   * reading. Such an entry never saves on the fast path when its table has a numeric field: EXTRACT reads it, checked
   * by numberCheck.
   */
  complexRead?: boolean;
  /**
   * True when a currency word or sign ("ringgit", "RM", "dollar", "$") or "grand" was said, read into an amount or not
   * ("rent a grand", "lunch a dollar"): a money field left empty then means the number was not read.
   */
  moneyWord?: boolean;
  /**
   * True when a whole number and "malam" with no time cue ("2 malam") was said beside a past night ("semalam", "last
   * night", "kelmarin malam"): maybe the small hours, maybe a count of nights ("hotel 2 malam"). The date said is kept
   * as said; such an entry never saves on the fast path when its table has a numeric field.
   */
  nightsOrTime?: boolean;
};

/** One answered Jev Choice question: the chosen option, its distribution (sums to ~1) and a confidence. */
export type JevAnswer = { choice: string; probabilities: Record<string, number>; confidence: number };

/** Option key meaning the entry says nothing about a select field. Same key on the web and in the voice agent. */
export const NOT_MENTIONED = "not_mentioned";

/**
 * The part of a table the record builder reads. `key` is the short option key the label questions were asked with
 * (`label:<key>:<field>`); `requiredFieldKeys` are fields that must be filled before saving.
 */
export type RecordTable = { key: string; fields: Field[]; requiredFieldKeys: string[] };

/** Minimum probabilities for using a select-field label and for a pick among several parsed candidates. */
export type RecordThresholds = { label: number; pick: number };
