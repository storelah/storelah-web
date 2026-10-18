/**
 * Builds the record for one table from what the parsers found and what Jev answered: no model call here. Numbers and
 * dates come from the parsed candidates, select fields from the `label:<table>:<field>` answers, the first text field
 * from the transcript itself with the values and filler words cut out. Everything passes `validateRecord` (the same
 * rule the form and the capture pipeline use) and a value that fails its field's rule is dropped, never saved.
 *
 * Shared by the voice agent (agent/extract/record.ts re-exports it) and the web capture pipeline's fast path.
 */
import type { Field } from "@/lib/db/schema";
import { validateRecord } from "@/lib/registry/validate";
import { NOT_MENTIONED, type Candidate, type JevAnswer, type ParsedValues, type RecordTable, type RecordThresholds, type ValueRole } from "./types";
import { canonicalUnit, knownUnit } from "./parse";
import { localDate, localIso } from "./clock";

export type BuiltRecord = {
  /** One key per field of the table; null where nothing was said. */
  data: Record<string, unknown>;
  /** Required field keys still null. */
  missing: string[];
  /** min(probabilities of the labels and picks used); 1 when none was used. The table probability is the caller's. */
  confidence: number;
  /** Roles with several candidates and no confident pick: the record must not be saved as is. */
  ambiguous: ValueRole[];
  /** Amounts, numbers and quantities that were said but went into no field (always set by buildRecord). */
  unused?: Candidate[];
};

/** Today and now for date fields that default to now. Optional so callers without a clock (tests) get the system time. */
export type Clock = { today: string; now: string };

/**
 * The clock of an entry: today and now in `timeZone` at `at`, the moment it was said (its capture's created_at), never
 * the moment it is processed (a resumed job, a retry, an upload that waited in the outbox), so "today", "yesterday" and
 * a date that defaults to now land on the day it was said.
 */
export function clockAt(timeZone: string, at: Date = new Date()): Clock {
  return { today: localDate(timeZone, at), now: localIso(timeZone, at) };
}

/**
 * Units that convert into each other: a "duration (minutes)" field takes "sejam" as 60, an "amount (ml)" field takes
 * "1.5l" as 1500. A unit field takes no quantity in a unit missing here ("2 glasses" for ml): that one goes to the LLM.
 */
const MI_KM = 1.609344;
const CONVERT: Record<string, Record<string, number>> = {
  min: { h: 60 },
  h: { min: 1 / 60 },
  km: { m: 1 / 1000, mi: MI_KM },
  m: { km: 1000, mi: MI_KM * 1000 },
  mi: { km: 1 / MI_KM, m: 1 / (MI_KM * 1000) },
  kg: { g: 1 / 1000 },
  g: { kg: 1000 },
  ml: { l: 1000 },
  l: { ml: 1 / 1000 },
};

function systemClock(): Clock {
  const d = new Date();
  const off = -d.getTimezoneOffset();
  const pad = (n: number) => String(Math.abs(Math.trunc(n))).padStart(2, "0");
  const local = new Date(d.getTime() + off * 60_000).toISOString().slice(0, 19);
  return { today: local.slice(0, 10), now: `${local}${off >= 0 ? "+" : "-"}${pad(off / 60)}:${pad(off % 60)}` };
}

/** The probability of the answer's chosen option (Jev's distribution), 0 when absent. */
function chosenP(a: JevAnswer | undefined): number {
  return a ? (a.probabilities[a.choice] ?? 0) : 0;
}

/**
 * The unit a number field counts in: its `options.unit`, else the unit its key or label names when that is a unit word
 * ("sets", "reps", "laps"), so "3 sets of 12 reps" fills both fields of a workout table that declared no units.
 */
function fieldUnit(f: Field): string | null {
  return canonicalUnit(f.options.unit) ?? knownUnit(f.key) ?? knownUnit(f.label);
}

export function buildRecord(
  table: RecordTable,
  transcript: string,
  parsed: ParsedValues,
  answers: Record<string, JevAnswer> | null,
  thresholds: RecordThresholds,
  clock: Clock = systemClock(),
): BuiltRecord {
  const data: Record<string, unknown> = Object.fromEntries(table.fields.map((f) => [f.key, null]));
  const used = new Set<string>();
  const ambiguous: ValueRole[] = [];
  let confidence = 1;
  const of = (role: ValueRole) => parsed.candidates.filter((c) => c.role === role);

  /** One candidate of a role: the only one, or Jev's confident pick among several, else the role is ambiguous. */
  const pickOne = (role: ValueRole): Candidate | null => {
    const list = of(role).filter((c) => !used.has(c.key));
    if (list.length === 0) return null;
    if (list.length === 1) return list[0];
    const a = answers?.[`pick:${role}`];
    const hit = a && list.find((c) => c.key === a.choice);
    if (hit && chosenP(a) >= thresholds.pick) {
      confidence = Math.min(confidence, chosenP(a));
      return hit;
    }
    if (!ambiguous.includes(role)) ambiguous.push(role);
    return null;
  };

  // Money: the first currency field takes the amount; a lone bare number counts when nothing was said as money ("lunch 12").
  const money = table.fields.find((f) => f.type === "currency");
  if (money) {
    let c = pickOne("amount");
    if (!c && !ambiguous.includes("amount") && of("amount").length === 0) {
      const bare = of("number");
      if (bare.length === 1) c = bare[0];
    }
    if (c) {
      data[money.key] = c.value;
      used.add(c.key);
    }
  }

  // Numbers: a quantity whose unit matches the field's unit (converting minutes/hours, m/km/miles, g/kg, ml/l) first,
  // then unit-less fields take what is left: a quantity whose unit no other field claims, or a bare number. A unit field
  // takes nothing in the second pass: "1.5l" or "2 glasses" saved unchanged as 1.5 or 2 ml is a wrong number.
  const numbers = table.fields.filter((f) => f.type === "number");
  const claimed = new Set(numbers.map(fieldUnit).filter((u): u is string => !!u));
  for (const f of numbers) {
    const fu = fieldUnit(f);
    if (!fu) continue;
    const c = parsed.candidates.find((x) => x.role === "quantity" && !used.has(x.key) && (canonicalUnit(x.unit) === fu || CONVERT[fu]?.[canonicalUnit(x.unit) ?? ""] !== undefined));
    if (!c) continue;
    const cu = canonicalUnit(c.unit)!;
    data[f.key] = cu === fu ? c.value : Math.round((c.value as number) * CONVERT[fu][cu] * 1000) / 1000;
    used.add(c.key);
  }
  for (const f of numbers) {
    // A unit field never takes a bare number ("run 30" could be minutes or km) or a quantity in another unit.
    if (data[f.key] !== null || fieldUnit(f)) continue;
    const free = parsed.candidates.filter((x) => !used.has(x.key) && ((x.role === "quantity" && !claimed.has(canonicalUnit(x.unit) ?? "")) || x.role === "number"));
    if (free.length === 1 || (free.length > 1 && numbers.filter((n) => !fieldUnit(n)).length === 1)) {
      data[f.key] = free[0].value;
      used.add(free[0].key);
    }
  }

  // Dates and times: what was said, else now when the field defaults to it.
  const offset = /([+-]\d{2}:\d{2}|Z)$/.exec(clock.now)?.[1] ?? "Z";
  for (const f of table.fields) {
    if (f.type === "date") {
      const c = pickOne("date");
      const dt = c ? null : of("datetime")[0];
      if (c) {
        data[f.key] = c.value;
        used.add(c.key);
      } else if (dt) data[f.key] = (dt.value as string).slice(0, 10);
      else if (f.options.defaultNow && !ambiguous.includes("date")) data[f.key] = clock.today;
    } else if (f.type === "datetime") {
      const dt = pickOne("datetime");
      const d = dt ? null : pickOne("date");
      if (dt) {
        data[f.key] = dt.value;
        used.add(dt.key);
      } else if (d) {
        // A day said without a time: now if it is today, else midday of that day.
        data[f.key] = d.value === clock.today ? clock.now : `${d.value}T12:00:00${offset}`;
        used.add(d.key);
      } else if (f.options.defaultNow && !ambiguous.includes("date") && !ambiguous.includes("datetime")) data[f.key] = clock.now;
    }
  }

  // Select fields: Jev's label answer for this table, when confident and not "not mentioned".
  const chosenLabels: string[] = [];
  for (const f of table.fields) {
    if (f.type !== "select") continue;
    const a = answers?.[`label:${table.key}:${f.key}`];
    if (!a || a.choice === NOT_MENTIONED) continue;
    const p = chosenP(a);
    const choice = (f.options.choices ?? []).find((ch) => ch.value === a.choice);
    if (p < thresholds.label || !choice) continue;
    data[f.key] = a.choice;
    confidence = Math.min(confidence, p);
    chosenLabels.push(choice.label, choice.value);
  }

  // Booleans stay null: "paid", "done" are too easy to mishear as a yes/no answer about a different field.

  // Text: the first text field gets what the person said, minus the values, fillers and a label said with its cue
  // ("bayar cash", "paid by card": already the payment field).
  const text = table.fields.find((f) => f.type === "text");
  if (text) {
    const span = stripLabels(cleanTextSpan(transcript, parsed), chosenLabels);
    if (span) data[text.key] = span;
  }

  const clean = dropInvalid(table.fields, data);
  const missing = table.requiredFieldKeys.filter((k) => clean[k] === null || clean[k] === undefined);
  const unused = parsed.candidates.filter((c) => (c.role === "amount" || c.role === "number" || c.role === "quantity") && !used.has(c.key));
  return { data: clean, missing, confidence, ambiguous, unused };
}

/** validateRecord on the whole row; when it fails, field by field, nulling each value its field rejects. */
export function dropInvalid(fields: Field[], data: Record<string, unknown>): Record<string, unknown> {
  const all = validateRecord(fields, data);
  if (all.ok) return all.value;
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    const one = validateRecord([f], { [f.key]: data[f.key] });
    out[f.key] = one.ok ? one.value[f.key] : null;
  }
  return out;
}

const FILLERS = /\b(uh+|um+|umm+|erm+|er|eh+|ah+|ahh+|hmm+|mm+|lah|leh|lor|loh|meh|mah|wor|ya|yeah|okay|ok|so|like|actually|basically|you know)\b/gi;
const LEAD =
  /^\s*(?:(?:hey|hi|please|tolong|can you|could you|boleh)\s+)*(?:i\s+(?:just\s+)?(?:spent|paid|bought|had|did|went|want to add|wanna add|need to add)|(?:i\s+)?(?:need|have|got|must)\s+to\s+(?:buy|get)|remind me to|(?:i\s+)?(?:spent|paid|add|log|record|save|catat|note|put|masukkan|simpan|tambah|buy)\b|(?:saya\s+|nak\s+|kena\s+)?(?:beli|bayar|belanja))\s*/i;
const TRAIL_TARGET = /\s+(?:to|in|into|under|dalam|ke dalam)\s+(?:my\s+)?[\w\s-]{0,24}(?:list|to-?dos?|tasks?|notes?|expenses?|log|table)\s*$/i;
const DANGLING = /^(?:on|for|at|of|to|and|in|with|untuk|pada|dan|dengan|the|a|an|is|was|it|it's|its|ke|di)\b\s*|\s*\b(?:on|for|at|of|to|and|in|with|untuk|pada|dan|dengan|the|a|an|is|was|ke|di|total|only|je|jer|saja|sahaja)$/i;
/** Words that introduce how something was paid or what kind it was: "bayar cash", "paid by card", "guna tng". */
const LABEL_CUE = "(?:paid|pay|bayar|by|with|via|using|guna|pakai|in|on)";

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Removes a chosen select label when it is said with a cue word ("bayar cash" → ""), keeping it inside other words. */
function stripLabels(span: string, labels: string[]): string {
  let s = span;
  for (const l of new Set(labels.filter((x) => x && x.length > 1))) {
    s = s.replace(new RegExp(`(?:^|\\s)${LABEL_CUE}\\s+${escapeRe(l)}\\b`, "gi"), " ");
  }
  s = s.replace(/\s+/g, " ").trim();
  for (let k = 0; k < 4; k++) s = s.replace(DANGLING, "").trim();
  return s;
}

/**
 * The transcript with the parsed values (amounts, dates, quantities, times), fillers ("uh", "lah") and the leading
 * command ("I spent", "add", "catat") cut out: "uh I spent 12 ringgit on nasi lemak yesterday lah" → "nasi lemak".
 * Kept short and literal; it is what the first text field (item, note, title) is filled with.
 */
export function cleanTextSpan(transcript: string, parsed: ParsedValues): string {
  let s = transcript;
  // Cut spans from the end so earlier offsets stay valid.
  for (const c of [...parsed.candidates].sort((a, b) => b.span[0] - a.span[0])) s = `${s.slice(0, c.span[0])} ${s.slice(c.span[1])}`;
  s = s.replace(FILLERS, " ").replace(/[,.;:!?]+/g, " ").replace(/\s+/g, " ").trim();
  s = s.replace(LEAD, "").replace(TRAIL_TARGET, "");
  for (let k = 0; k < 4; k++) s = s.replace(DANGLING, "").trim();
  return s.replace(/\s+/g, " ").trim().slice(0, 200);
}
