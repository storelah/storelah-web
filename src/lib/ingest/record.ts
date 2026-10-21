/**
 * Builds the record for one table from what the parsers found and what Jev answered: no model call here. Numbers and
 * dates come from the parsed candidates, select fields from the `label:<table>:<field>` answers, the first text field
 * from the transcript itself with the values and filler words cut out. Everything passes `validateRecord` (the same
 * rule the form and the capture pipeline use) and a value that fails its field's rule is dropped, never saved.
 *
 * Used by the voice agent (agent/extract/record.ts re-exports it). The web capture pipeline never builds a row: it
 * reads only cleanTextSpan, the words left once the values are cut, for its routing scores and gates.
 */
import type { Field } from "@/lib/db/schema";
import { validateRecord } from "@/lib/registry/validate";
import { NOT_MENTIONED, type Candidate, type JevAnswer, type ParsedValues, type RecordTable, type RecordThresholds, type ValueRole } from "./types";
import { canonicalUnit, knownUnit } from "./parse";
import { APP_TZ, localDate, localIso } from "./clock";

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
  /** Amounts, numbers and quantities that went into a field (always set by buildRecord). */
  placed?: Candidate[];
  /** The value that went into the money field, if any: a price, whatever role it was read as ("2.50" or "RM5"). */
  priced?: Candidate;
};

/** A money field that holds a planned amount (what is aimed for or allowed), not what happened: read from its own name. */
const PLANNED = /\b(?:target|goal|budget|limit|plan|planned|estimate|estimated|quota|cap|max|maximum|minimum)\b/i;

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
 * The zone a captured entry's dates resolve in: the app's (APP_TZ), the zone the form, the records routes and every
 * period query ("today", "this week") read, so a voice entry lands on the same day as one typed at that moment. The
 * tenant's own time zone is stored (tenants.time_zone, decision.locale) for when display and queries follow it.
 */
export const ENTRY_TZ = APP_TZ;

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
export function fieldUnit(f: Pick<Field, "key" | "label" | "options">): string | null {
  return canonicalUnit(f.options?.unit) ?? knownUnit(f.key) ?? knownUnit(f.label);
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
  let priced: Candidate | undefined;
  const ambiguous: ValueRole[] = [];
  let confidence = 1;
  // The values to place; the text span below still cuts them out of `parsed` as said.
  const values = splitParts(table, parsed);
  const of = (role: ValueRole) => values.candidates.filter((c) => c.role === role);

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

  // Money: the first currency field takes the amount (the first that holds what happened, not a planned amount such as a
  // target or a budget, when the table has both); a lone bare number counts when nothing was said as money ("lunch 12").
  const moneyFields = table.fields.filter((f) => f.type === "currency");
  const money = moneyFields.find((f) => !PLANNED.test(`${f.key.replace(/_/g, " ")} ${f.label}`)) ?? moneyFields[0];
  if (money) {
    let c = pickOne("amount");
    if (!c && !ambiguous.includes("amount") && of("amount").length === 0) {
      const bare = of("number");
      if (bare.length === 1) c = bare[0];
    }
    if (c) {
      data[money.key] = c.value;
      used.add(c.key);
      priced = c;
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
    const c = values.candidates.find((x) => x.role === "quantity" && !used.has(x.key) && (canonicalUnit(x.unit) === fu || CONVERT[fu]?.[canonicalUnit(x.unit) ?? ""] !== undefined));
    if (!c) continue;
    const cu = canonicalUnit(c.unit)!;
    data[f.key] = cu === fu ? c.value : Math.round((c.value as number) * CONVERT[fu][cu] * 1000) / 1000;
    used.add(c.key);
  }
  for (const f of numbers) {
    // A unit field never takes a bare number ("run 30" could be minutes or km) or a quantity in another unit.
    if (data[f.key] !== null || fieldUnit(f)) continue;
    const free = values.candidates.filter((x) => !used.has(x.key) && ((x.role === "quantity" && !claimed.has(canonicalUnit(x.unit) ?? "")) || x.role === "number"));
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
  const numeric = values.candidates.filter((c) => c.role === "amount" || c.role === "number" || c.role === "quantity");
  const unused = numeric.filter((c) => !used.has(c.key));
  const placed = numeric.filter((c) => used.has(c.key));
  return { data: clean, missing, confidence, ambiguous, unused, placed, priced };
}

/**
 * Two number words read as one price ("sixty twelve", parsed as 60.12 with parts [60, 12]) are one value only where a
 * price goes: a table with a money field. Anywhere else they are two values ("squat sixty twelve" = 60 and 12, "slept
 * seven thirty" is never 7.3), except an entry said as money (an amount) with one number field to take it.
 */
export function splitParts(table: Pick<RecordTable, "fields">, parsed: ParsedValues): ParsedValues {
  if (!parsed.candidates.some((c) => c.parts)) return parsed;
  if (table.fields.some((f) => f.type === "currency")) return parsed;
  const severalNumbers = table.fields.filter((f) => f.type === "number").length >= 2;
  const candidates = parsed.candidates.flatMap((c): Candidate[] => {
    if (!c.parts || (c.role === "amount" && !severalNumbers)) return [c];
    const { parts, ...rest } = c;
    return [
      { ...rest, key: `${c.key}a`, role: "number", value: parts[0] },
      { ...rest, key: `${c.key}b`, role: "number", value: parts[1] },
    ];
  });
  return { ...parsed, candidates };
}

/** validateRecord on the whole row; when it fails, field by field, nulling each value its field rejects. */
function dropInvalid(fields: Field[], data: Record<string, unknown>): Record<string, unknown> {
  const all = validateRecord(fields, data);
  if (all.ok) return all.value;
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    const one = validateRecord([f], { [f.key]: data[f.key] });
    out[f.key] = one.ok ? one.value[f.key] : null;
  }
  return out;
}

const FILLERS = /\b(uh+|um+|umm+|erm+|er|eh+|ah+|ahh+|hmm+|mm+|lah|leh|lor|loh|meh|mah|wor|ya|yeah|okay|ok|so|like|actually|basically|you know|i mean|i said|i think|i guess|let me see|let's see)\b/gi;
/**
 * Generic verbs a speaker puts before the thing itself ("I ate …", "I got …", "I went …"): what they did, not what to
 * store. Only after "I" at the start; a verb that IS the content ("ran", "read", "swam") is kept.
 */
const SPEAKER_VERBS = "spent|paid(?: for)?|bought|had|ate|drank|got|ordered|grabbed|took|did|went|made|want to add|wanna add|need to add";
/** A reminder's preamble: what the person asks to be reminded of follows it ("remind me to …", "jangan lupa …"). */
const REMINDER = String.raw`(?:remind me to|(?:do not|don't|dont)\s+forget\s+to|remember to|jangan lupa(?:\s+(?:nak|untuk))?)`;
const LEAD = new RegExp(String.raw`^\s*(?:(?:hey|hi|please|tolong|can you|could you|boleh|just now|earlier)\s+)*(?:i\s+(?:just\s+)?(?:${SPEAKER_VERBS})\b|(?:i\s+)?(?:need|have|got|must)\s+to\s+(?:buy|get)|${REMINDER}|(?:i\s+)?(?:spent|paid|add|log|record|save|catat|note|put|masukkan|simpan|tambah|buy)\b|(?:saya\s+|nak\s+|kena\s+)?(?:beli|bayar|belanja))\s*`, "i");
/** When-words left once the dates are cut: "fried rice just now", "lunch earlier", "paid already". */
const TRAIL_WHEN = /\s+(?:just now|earlier|already|a (?:moment|while|bit) ago|right now|tadi|just|each|both|apiece)\s*$/i;
const LONE_I = /^\s*i\s+(?=\S)/i;
/**
 * A distributive phrase at the end that points back at the things already named: "nasi lemak and fried rice, each of
 * them", "both of them", "all of them", "each one". Its "them" or "one" is no stand-in for an unnamed thing ("the blue
 * one"), so it goes, like a trailing "each".
 */
const TRAIL_EACH = /\s+(?:(?:each|both|every)(?:\s+ones?)?(?:\s+of\s+(?:them|these|those|it))?|all\s+of\s+(?:them|these|those|it))\s*$/i;
/**
 * A transaction verb and its article in front of the thing: "sold a tote bag", "bought the lamp", "got some soap". The
 * verb says what happened to the thing; the text field names the thing.
 */
const VERB_ARTICLE = new RegExp(String.raw`^\s*(?:i\s+)?(?:just\s+)?(?:bought|sold|got|ordered|received|sent|gave|returned|rented|borrowed|lent|paid for)\s+(?:a|an|the|some|my|one)\s+(?=\S)`, "i");
const TRAIL_TARGET = /\s+(?:to|in|into|under|dalam|ke dalam)\s+(?:my\s+)?[\w\s-]{0,24}(?:list|to-?dos?|tasks?|notes?|expenses?|log|table)\s*$/i;
/**
 * A small word left dangling at either end ("for nasi lemak", "teh tarik and"). Never one joined to the next word by a
 * hyphen or apostrophe: "To-dos" and "check-in" are one word each (cutting "To" left "-dos", which no gate could read as
 * the app's name). A cut-off "To-" is still cut.
 */
const DANGLING = /^(?:on|for|at|of|to|and|in|with|untuk|pada|dan|dengan|the|a|an|is|was|it's|it|its|ke|di)\b(?![-'’][a-z])\s*|\s*(?<![a-z][-'’])\b(?:on|for|at|of|to|and|in|with|untuk|pada|dan|dengan|the|a|an|is|was|ke|di|total|only|je|jer|saja|sahaja)$/i;
/** Words that introduce how something was paid or what kind it was: "bayar cash", "paid by card", "guna tng". */
const LABEL_CUE = "(?:paid|pay|bayar|by|with|via|using|guna|pakai|in|on)";

/** Escapes a string for use as a literal inside a RegExp. */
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
/** A word that hedges the value right after it ("about 200ml", "almost fifty ringgit"): it goes with the value. */
const APPROX = /(?:^|[\s,])(?:about|around|roughly|approximately|approx\.?|almost|nearly|exactly|only|just|lebih kurang|kira-kira|sekitar|hampir)\s*$/i;

export function cleanTextSpan(transcript: string, parsed: ParsedValues): string {
  let s = transcript;
  // Cut spans from the end so earlier offsets stay valid; a hedge right before a value goes with it.
  for (const c of [...parsed.candidates].sort((a, b) => b.span[0] - a.span[0])) {
    const hedge = APPROX.exec(s.slice(0, c.span[0]));
    const from = hedge ? hedge.index + (/^[\s,]/.test(hedge[0]) ? 1 : 0) : c.span[0];
    s = `${s.slice(0, from)} ${s.slice(c.span[1])}`;
  }
  s = s.replace(FILLERS, (m: string, _w: string, at: number, all: string) => (fillerInName(all, m, at) ? m : " ")).replace(/[,.;:!?]+/g, " ").replace(/\s+/g, " ").trim();
  s = s.replace(LEAD, "").replace(TRAIL_TARGET, "");
  for (let k = 0; k < 4; k++) s = s.replace(DANGLING, "").replace(TRAIL_EACH, "").replace(TRAIL_WHEN, "").trim();
  s = s.replace(VERB_ARTICLE, "");
  // "I fried rice": a lone "I" left in front once its verb was misheard or cut.
  if (LONE_I.test(s)) s = s.replace(LONE_I, "");
  for (let k = 0; k < 2; k++) s = s.replace(DANGLING, "").trim();
  // Nothing but punctuation left ("To-" once "to" is cut) names nothing.
  if (!/[\p{L}\p{N}]/u.test(s)) return "";
  return s.replace(/\s+/g, " ").trim().slice(0, 200);
}

/**
 * A pronoun right after a speaker verb ("I made it …", "I got this …"): the verb is the content then, not a preamble
 * in front of the thing, so it stays.
 */
const OBJECT_PRONOUN = String.raw`(?:it|this|that|these|those|them|him|her|me|us|you)\b`;

const SPEAKER_LEAD = new RegExp(String.raw`^i\s+(?:just\s+)?(?:${SPEAKER_VERBS})\b`, "i");

/** A word that can be part of a name or title: capitalised, and not the pronoun "I" (sentence case gives every speaker one). */
const nameWord = (w: string | undefined) => !!w && w !== "I" && /^\p{Lu}/u.test(w);

/**
 * Whether `cut`, a discourse word or speaker phrase about to be removed, is part of a name or title instead: every word
 * of it (the pronoun "I" aside) is capitalised and it runs into a capitalised `neighbour` with no comma or sentence
 * end between. "Oh Seung Min", "So Ji Sub", "Ya Ling", "Okay Coffee", "Wang Ya" and "I Made It Bakery" are names and are
 * kept; "so the menu", "Oh, the menu", "So I had" and "lunch, ok" are not. Lowercase text carries no such sign, so it is
 * cleaned as before: a kept name word costs one extra word at worst, a cut one silently loses part of a name.
 */
function inName(cut: string, neighbour: string | undefined): boolean {
  const said = cut.trim().replace(/[.!?]+$/, "");
  if (/[,.;:!?]/.test(said)) return false;
  // A lone "I" ("I Love Lamps") is judged by the word after it alone.
  return said.split(/\s+/).filter((w) => w && w !== "I").every(nameWord) && nameWord(neighbour);
}

/** The word right after `at` with only spaces between, else undefined (a comma or sentence end breaks the run). */
const nextWord = (s: string, at: number) => /^[ \t]+([^\s,.;:!?]+)/.exec(s.slice(at))?.[1];
/** The word right before `at` with only spaces between and no punctuation after it, else undefined. */
const prevWord = (s: string, at: number) => /(?:^|\s)([^\s,.;:!?]+)[ \t]+$/.exec(s.slice(0, at))?.[1];

/** A filler matched in a transcript at `at` that belongs to a name next to it ("add Ya Ling", "Wang Ya called"). */
function fillerInName(all: string, m: string, at: number): boolean {
  return inName(m, nextWord(all, at + m.length)) || inName(m, prevWord(all, at));
}

/** `s` without the leading `re` match, unless that match is the start of a name ("Oh Seung Min"). */
function cutLead(s: string, re: RegExp): string {
  const m = re.exec(s);
  if (!m || m.index !== 0) return s;
  const rest = s.slice(m[0].length);
  return inName(m[0], /^\s*([^\s,.;:!?]+)/.exec(rest)?.[1]) ? s : rest;
}

/** `s` without the trailing `re` match, unless that match is the end of a name ("Wang Ya"). */
function cutTrail(s: string, re: RegExp): string {
  const m = re.exec(s);
  if (!m) return s;
  const head = s.slice(0, m.index);
  return inName(m[0], /(?:^|\s)([^\s,.;:!?]+)$/.exec(head)?.[1]) ? s : head;
}

const HESITATION = /(^|[\s,])(?:uh+|um+|umm+|erm+|er|hmm+|mm+)(?=$|[\s,.!?])/gi;
const LEAD_DISCOURSE = new RegExp(
  String.raw`^\s*(?:(?:so|okay|ok|oh|actually|basically|yeah|ya|and|just now|earlier)\b[\s,]*|(?:i\s+(?:said|mean|think|guess)|you know|let me see|let's see)\b[\s,]*|(?:please\s+)?${REMINDER}\s+(?=\S)|i\s+(?:just\s+)?(?:${SPEAKER_VERBS})\s+(?!${OBJECT_PRONOUN})(?=\S))`,
  "i",
);
const TRAIL_DISCOURSE = /[\s,]+(?:lah|leh|lor|meh|ah|ya|yeah|okay|ok|you know|just now|earlier|already|a (?:moment|while|bit) ago|right now)\s*[.!?]*$/i;

/**
 * A text value as a person would type it: the hesitations ("uh", "um"), a leading discourse marker or speaker verb
 * ("I said …", "so …", "I ate …"), a trailing when-word or particle ("… just now", "… lah") and the punctuation
 * around it removed. Every other word is kept, inside and around; nothing is ever cut down to nothing (the value is
 * returned as it was). `note`: a free-prose field keeps its sentence and loses the hesitations only.
 */
export function cleanTextValue(value: string, note = false): string {
  const original = value.replace(/\s+/g, " ").trim();
  let s = original.replace(HESITATION, "$1").replace(/\s+/g, " ").replace(/^[\s,]+/, "").trim();
  if (!note) {
    for (let k = 0; k < 4; k++) {
      const before = s;
      s = cutLead(cutTrail(cutLead(s, LEAD_DISCOURSE), TRAIL_DISCOURSE), VERB_ARTICLE).trim();
      if (s === before) break;
    }
    // "I phone case": a lone "I" left in front once its verb was misheard (only after the speaker verbs had their turn;
    // one still there was kept on purpose, "I made it …").
    if (!SPEAKER_LEAD.test(s)) s = cutLead(s, LONE_I);
    s = s.replace(/^[\s,.;:!?-]+|[\s,;:-]+$/g, "").replace(/^["']|["']$/g, "").trim();
  }
  // A value of punctuation only ("-") says nothing.
  if (!/[\p{L}\p{N}]/u.test(original)) return "";
  return s || original;
}
