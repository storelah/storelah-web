/**
 * The routing decisions of the web capture pipeline that need no model and no database, kept apart so they can be
 * tested. They read the parsed values (parse.ts) and the cleaned words (record.ts cleanTextSpan) to score and gate a
 * route; none of them writes a value that is saved (every saved value is EXTRACT's):
 *
 *   tableScores    every real table's probability from Jev's routing answer, best first
 *   fillability    how well a table's fields can take the values the parsers found (a schema-only signal)
 *   fuseRoute      Jev's distribution combined with fill-ability and the person's own memory: the decision
 *   rescue         "none of these" won, but is this probably an entry anyway? (then hold it for confirmation)
 *   routeOutcome   what a decision comes to: saved in its table, held for a question, or failed
 *   captureScopes  the tables an entry is decided among: an in-app entry tries its app first, then all the person's;
 *                  never a locked one
 */
import type { WritePolicy } from "@storelah/shared/domain/enums";
import type { Field } from "@/lib/db/schema";
import { cleanTextSpan, fieldUnit } from "./record";
import type { CaptureConfig } from "./config";
import { canonicalUnit, looksLikeIngest, singular } from "./parse";
import type { Candidate, JevAnswer, ParsedValues } from "./types";

const NOTE_LIKE = /\b(note|notes|description|details?|remarks?|memo|comments?|content|body|journal|summary|reason|log)\b/i;

/** A text field that takes free prose (notes, description) rather than a short name (item, title, client). */
export function isNoteLike(f: Pick<Field, "key" | "label">): boolean {
  return NOTE_LIKE.test(f.key.replace(/_/g, " ")) || NOTE_LIKE.test(f.label);
}

/** Option key meaning "no table fits", offered on the routing question (re-exported by DECIDE/questions.ts as NONE). */
export const NONE_KEY = "none_of_these";

/** The routing shape `tableScores` reads: apps (keys a0, a1, …) and their tables (keys c0, c1, …). */
export type RoutingApps = { key: string; tables: { key: string }[] }[];

export type TableScore = { appKey: string; tableKey: string; p: number };

/**
 * Each real table's probability, best first. From the joint `route` question (every table of every app plus "none of
 * these", one distribution) when it was asked; else, for decisions stored before it existed, P(app) × P(table | app)
 * from the `app` and `table:<app>` answers (with one app P(app) = 1). A table with no answer scores 0.
 */
export function tableScores(apps: RoutingApps, answers: Record<string, JevAnswer>): TableScore[] {
  const out: TableScore[] = [];
  const route = answers.route;
  for (const a of apps) {
    const pApp = apps.length > 1 ? (answers.app?.probabilities[a.key] ?? 0) : 1;
    const t = answers[`table:${a.key}`];
    for (const x of a.tables) {
      const p = route ? (route.probabilities[x.key] ?? 0) : pApp * (t?.probabilities[x.key] ?? 0);
      out.push({ appKey: a.key, tableKey: x.key, p: Math.round(p * 100) / 100 });
    }
  }
  return out.sort((x, y) => y.p - x.p);
}

/** How much each kind of parsed value counts towards fill-ability: a date word ("today") is often incidental. */
const SIGNAL_WEIGHT: Record<string, number> = { amount: 1, number: 1, quantity: 1, date: 0.5, datetime: 0.5, text: 1 };

/**
 * How well a table's fields can take what the utterance carries, 0..1, from the schema alone: every parsed value (an
 * amount, a number, a quantity with its unit, a date) and the leftover words (`span`) is a signal, scored by the best
 * field for it (an amount fits a money field fully and a plain number field partly; a quantity fits a number field
 * in the same unit fully; words fit a text field). "Fried rice three" (a number and two words) fits a table with a
 * money and a text field fully, and a text-only table half. Null when there is nothing to fit (no values, no words).
 */
export function fillability(fields: Pick<Field, "key" | "label" | "type" | "options">[], parsed: ParsedValues, span: string): number | null {
  const has = (type: Field["type"]) => fields.some((f) => f.type === type);
  const signals: { w: number; s: number }[] = [];
  // A number field that counts in a unit (its own, or the one its name says: "Pages", "Reps") takes a bare number only
  // partly: the record builder never puts one there ("450" could be pages or anything else), the LLM may.
  const unitless = fields.some((f) => f.type === "number" && !fieldUnit(f));
  for (const c of parsed.candidates) {
    let s = 0;
    if (c.role === "amount") s = has("currency") ? 1 : has("number") ? 0.6 : 0;
    else if (c.role === "number") s = has("currency") || unitless ? 1 : has("number") ? 0.5 : 0;
    else if (c.role === "quantity") {
      const numbers = fields.filter((f) => f.type === "number");
      // The same unit as the record builder reads it (buildRecord): the canonical unit said against the field's own.
      const said = canonicalUnit(c.unit);
      s = numbers.some((f) => !!said && fieldUnit(f) === said) ? 1 : numbers.some((f) => !fieldUnit(f)) ? 0.7 : numbers.length ? 0.4 : has("currency") ? 0.2 : 0;
    } else s = has("date") || has("datetime") ? 1 : 0;
    signals.push({ w: SIGNAL_WEIGHT[c.role] ?? 1, s });
  }
  if (span.trim()) signals.push({ w: SIGNAL_WEIGHT.text, s: has("text") ? 1 : has("select") ? 0.5 : 0 });
  const w = signals.reduce((a, x) => a + x.w, 0);
  return w > 0 ? Math.round((signals.reduce((a, x) => a + x.w * x.s, 0) / w) * 100) / 100 : null;
}

export type RouteEvidence = {
  /** Option key (table or NONE_KEY) -> Jev's probability. */
  jev: Record<string, number>;
  /** Table key -> fill-ability (null: nothing to fit). */
  fill: Record<string, number | null>;
  /** Table key -> share of the person's similar past entries filed there (memory.ts memoryShares). */
  memory: Record<string, number>;
  /**
   * Table key -> share of the person's past entries said in the same shape (the same kinds of values, with or without
   * words: "<words> <bare number>") filed there (memory.ts habitShares). Optional: absent means no such history.
   */
  habit?: Record<string, number>;
  /** Table key -> share of the person's own records whose text reads like this entry's words (memory.ts affinityShares). */
  affinity?: Record<string, number>;
  /**
   * Table key -> a factor for what the table cannot store at all, 1 when it can (said-currency.ts currencyFit: an
   * amount in a currency its money field is not in and no currency field records).
   */
  fit?: Record<string, number>;
  /** The utterance carries values (an amount, a number, a quantity, a date) and is not a question. */
  entryLike: boolean;
};

export type FusedRoute = {
  /** Option key -> fused probability (sums to 1), best first. */
  probabilities: Record<string, number>;
  /** "None of these" was discounted because some table can take every value said. */
  noneDiscounted: boolean;
};

/**
 * The routing decision as a product of experts, renormalised. Each table's Jev probability is multiplied by its
 * fill-ability factor, 1 + CAPTURE_FILL_WEIGHT × (fill − 0.5) (0.5 to 1.5 at weight 1), and by the person's own data:
 * 1 + CAPTURE_MEMORY_WEIGHT × share of their similar past entries, 1 + CAPTURE_HABIT_WEIGHT × share of their past
 * entries said in the same shape, 1 + CAPTURE_AFFINITY_WEIGHT × share of their records whose text reads like these
 * words; and by its fit (what it cannot store at all, such as money in a currency it does not record). "None of
 * these" is multiplied by CAPTURE_NONE_DISCOUNT when the utterance carries values and some table can take all of them
 * (a plain entry is not vetoed for being short or verbless), and by 1 − share/2 of the best memory or affinity match
 * (the person filed entries like this before). Greetings, questions and tests carry no values and match no past
 * entry, so for them "none" keeps Jev's weight.
 */
export function fuseRoute(ev: RouteEvidence, cfg: Pick<CaptureConfig, "fillWeight" | "memoryWeight" | "noneDiscount"> & Partial<Pick<CaptureConfig, "habitWeight" | "affinityWeight">>): FusedRoute {
  const raw: Record<string, number> = {};
  const fills = Object.values(ev.fill).filter((f): f is number => f != null);
  const maxFill = fills.length ? Math.max(...fills) : 0;
  // Words the person has filed before (similar entries, or their records' own text) say this is an entry as well.
  const maxMemory = Math.max(0, ...Object.values(ev.memory), ...Object.values(ev.affinity ?? {}));
  const habitWeight = cfg.habitWeight ?? 0;
  const affinityWeight = cfg.affinityWeight ?? 0;
  const noneDiscounted = ev.entryLike && maxFill >= 0.99 && cfg.noneDiscount < 1;
  for (const [key, p] of Object.entries(ev.jev)) {
    if (key === NONE_KEY) {
      raw[key] = p * (noneDiscounted ? cfg.noneDiscount : 1) * (1 - maxMemory / 2);
      continue;
    }
    const fill = ev.fill[key];
    const fillFactor = fill == null ? 1 : Math.max(0.05, 1 + cfg.fillWeight * (fill - 0.5));
    const person = (1 + cfg.memoryWeight * (ev.memory[key] ?? 0)) * (1 + habitWeight * (ev.habit?.[key] ?? 0)) * (1 + affinityWeight * (ev.affinity?.[key] ?? 0));
    raw[key] = p * fillFactor * person * (ev.fit?.[key] ?? 1);
  }
  const total = Object.values(raw).reduce((a, b) => a + b, 0);
  const probabilities = Object.fromEntries(
    Object.entries(raw)
      .map(([k, v]) => [k, total > 0 ? Math.round((v / total) * 1000) / 1000 : 0] as const)
      .sort((a, b) => b[1] - a[1]),
  );
  return { probabilities, noneDiscounted };
}

/** A question still held for confirmation only when its best table got at least this (vs "none of these"). */
const QUESTION_RESCUE = 0.5;

/**
 * A question to the assistant, by the parsers' own rule (parse.ts looksLikeIngest: a question never looks like an entry,
 * even with an amount in it). Probed with a stand-in amount so the question words stay defined in one place.
 */
export function isQuestion(transcript: string): boolean {
  const probe: Candidate = { key: "q", role: "amount", value: 1, text: "", span: [0, 0] };
  return !looksLikeIngest(transcript.toLowerCase(), [probe]);
}

/**
 * "None of these" won. Hold the capture for confirmation (instead of failing it) when the best real table still got
 * CAPTURE_RESCUE_TABLE (0.2), or when the utterance looks like an entry (an amount, a quantity, a date, a number, and
 * not a question) and the best table got at least CAPTURE_RESCUE_FLOOR (0.05). Chit-chat ("thank you", "can you hear
 * me?") has no values and near-zero tables, so it still fails.
 */
export function rescue(best: number, parsed: ParsedValues, cfg: Pick<CaptureConfig, "rescueTable" | "rescueFloor">, transcript?: string): boolean {
  // A question to the assistant is not held as an entry unless a table was nearly as likely as "none": the joint route
  // question gives tables more mass than app × table did, and "what did I read yesterday" is not an entry to confirm.
  if (transcript !== undefined && isQuestion(transcript)) return best >= QUESTION_RESCUE;
  if (best >= cfg.rescueTable) return true;
  return parsed.looksLikeIngest && best >= cfg.rescueFloor;
}

/**
 * A question that asks about the person's data instead of telling it: an interrogative opening a question ("how much
 * …", "what did …", "when is …", "berapa …"). "When I get home, call mum" and "when I have time, …" open a clause, not a
 * question, and "can you add …" is a request; none of them counts.
 */
const ASKS =
  /^\s*(?:how\s+(?:much|many|often|long|far)\b|(?:what|when|where|which|who|why|how)\s+(?:(?!(?:i|we|you|he|she|they|it)\b)[\p{L}'’]+\s+)?(?:is|are|was|were|did|do|does|have|has|had|will|would|should|can|could)\b|(?:berapa|siapa|kenapa|mengapa)\b)/iu;

/**
 * An utterance phrased as a question with no value in it to store ("how much did I spend this week", "who is picking
 * up the kids on friday"). It may ask about the person's data, or be a question they keep as an entry (a table of free
 * text takes it), so the decision model and the schema choose: never auto-saved, held in the table that won, failed
 * when "none of these" did (routeOutcome).
 */
export function asksWithoutValue(transcript: string, parsed: ParsedValues): boolean {
  return ASKS.test(transcript) && !parsed.candidates.some((c) => c.role === "amount" || c.role === "number" || c.role === "quantity");
}

/**
 * An utterance that gives nothing to record: no value (amount, number, quantity, date) and no word that names anything
 * once fillers, pronouns and punctuation are gone ("uh, it", "yes", a lone "-"). Not an entry, however sure a table looks.
 */
export function nothingToRecord(transcript: string, parsed: ParsedValues): boolean {
  return parsed.candidates.length === 0 && subjectWords(cleanTextSpan(transcript, parsed)).length === 0;
}

/**
 * What a capture's decision comes to: "routed" (a table won with calibrated confidence CAPTURE_AUTOSAVE_THRESHOLD or
 * more: saved there), "held" (no table clearly won, but the best one is worth asking about: a winner under the
 * threshold, or `rescue`; or a table won a question with no value in it, `asksWithoutValue`) or "none" (fails: also
 * whatever gives nothing to record, `nothingToRecord`, and such a question when "none of these" won). `best` is the
 * best real table's fused score (0 when there is none).
 */
export function routeOutcome(
  d: { target: boolean; targetConfidence: number; best: number },
  parsed: ParsedValues,
  cfg: Pick<CaptureConfig, "autosave" | "rescueTable" | "rescueFloor">,
  transcript?: string,
): "routed" | "held" | "none" {
  if (transcript !== undefined && nothingToRecord(transcript, parsed)) return "none";
  if (transcript !== undefined && asksWithoutValue(transcript, parsed)) return d.target ? "held" : "none";
  const unsure = d.target && d.targetConfidence < cfg.autosave && d.best > 0;
  if (d.target && !unsure) return "routed";
  return d.best > 0 && (unsure || rescue(d.best, parsed, cfg, transcript)) ? "held" : "none";
}

/**
 * The tables an entry is decided among, in order. Recording inside an app only biases where the entry goes: its app's
 * tables are tried first, then every table of the person's when none of the app's fit (the pipeline asks again only
 * when the first decision would fail). An app with no tables, or one deleted before a queued entry went out, goes
 * straight to all of them. Without `appId` (or when the app holds every table) there is one scope.
 *
 * A locked table is never among them: speech can't write one (write-policy.ts), so it is never offered, filed or held.
 */
export function captureScopes<T extends { appId: string; writePolicy?: WritePolicy }>(tables: T[], appId?: string | null): T[][] {
  const all = tables.filter((c) => c.writePolicy !== "locked");
  const inApp = appId ? all.filter((c) => c.appId === appId) : [];
  return inApp.length > 0 && inApp.length < all.length ? [inApp, all] : [all];
}

/** Determiners that make a following "one" a stand-in for a thing ("the blue one", "this one", "the other ones"). */
const DETERMINER = /^(?:the|this|that|these|those|which|another|other|each|every|any|my|your|his|her|its|our|their|same|ini|itu)$/i;
/** How many words (adjectives) may stand between the determiner and its "one". */
const PROFORM_GAP = 2;

/**
 * The parsed values without a "one" that stands in for a thing instead of counting it: "the blue one", "that one",
 * "the other ones". Its determiner comes at most PROFORM_GAP words before it, with no punctuation between.
 */
export function withoutProformOnes(transcript: string, parsed: ParsedValues): ParsedValues {
  const candidates = parsed.candidates.filter((c) => {
    if (c.role !== "number" || !/^ones?$/i.test(c.text.trim())) return true;
    const before = transcript.slice(0, c.span[0]);
    const clause = before.split(/[,.;:!?]/).pop() ?? "";
    const ws = clause.trim().split(/\s+/).filter(Boolean);
    return !ws.slice(-(PROFORM_GAP + 1)).some((w) => DETERMINER.test(w));
  });
  if (candidates.length === parsed.candidates.length) return parsed;
  return { ...parsed, candidates, looksLikeIngest: candidates.length > 0 && parsed.looksLikeIngest };
}

/** Words that stand in for a thing or a person without naming it. A phrase ending in one names nothing ("the blue one"). */
const PROFORM = /^(?:one|ones|it|this|that|these|those|thing|things|stuff|something|anything|everything|whatever|them|ini|itu|benda|tu|ni)$/i;
/** Words that carry no subject of their own: pronouns, articles, particles, and the speaker's "me" / "I". */
const EMPTY = new Set(
  "i me my mine you your we us our he him his she her they their it its a an the some any this that these those of for to on in at with and or but is was are were be been do did does just also again more another other same yes no not yeah okay ok please thanks thank one ones thing things stuff something anything everything whatever them saya aku kita dia ini itu tu ni yang dan untuk je pun lah"
    .split(" "),
);

/**
 * Whether the words of an entry (its text span: the values, fillers and leading command already cut) name what the entry
 * is about: at least one word that is not a pronoun, article or particle, and the phrase does not end in a stand-in
 * ("the blue one", "that thing"). "three" (no words), "the blue one", "it" and "this one" name nothing; "fried rice",
 * a person's name, a book title do.
 */
export function namesSubject(span: string): boolean {
  const ws = words(span).filter((w) => /[\p{L}\p{N}]/u.test(w));
  if (ws.length === 0) return false;
  if (PROFORM.test(ws[ws.length - 1])) return false;
  return ws.some((w) => !EMPTY.has(w));
}

/** A span's words, lower-cased: a hyphen or apostrophe inside a word keeps it whole ("to-dos"), one at its edge goes ("to-"). */
const words = (span: string) => span.toLowerCase().split(/[^\p{L}\p{N}'’-]+/u).map((w) => w.replace(/^['’-]+|['’-]+$/g, ""));

/** The words of a span that name something (not pronouns, articles or particles; a word has a letter), lower-cased, in order. */
export function subjectWords(span: string): string[] {
  return words(span).filter((w) => w && /\p{L}/u.test(w) && !EMPTY.has(w) && !/^\d/.test(w));
}

/** A text field that names what an entry is (item, title, client, plant): short text, not prose (notes, details). */
export function subjectFields<F extends Pick<Field, "key" | "label" | "type">>(fields: F[]): F[] {
  return fields.filter((f) => f.type === "text" && !isNoteLike(f));
}

/** A word without a plural "s", hyphen or apostrophe, lower-cased: "Invoices" and "invoice", "To-dos" and "todo" are one word. */
const stem = (w: string) => singular(w.toLowerCase().replace(/['’-]/g, ""));

/** Words that name where an entry goes, not what it is, next to the place's own name: "my to-do list", "the money app". */
const CONTAINER = new Set(["list", "lists", "app", "apps", "table", "tables", "tracker", "sheet", "page"]);

/**
 * Whether the words of an entry (its text span) are only the names of the place it goes (`places`: its table's name and
 * its app's), in any spelling: "To-dos", "todos", "To do list" and "my to-do list" for the To-dos app, "Money" for the
 * Money app. A word the person has saved as an entry's name there (`owned`, stemmed) names what the entry is instead.
 * Read-only: it judges the words, it changes no value.
 */
function onlyPlace(span: string, places: readonly string[], owned: ReadonlySet<string>): boolean {
  const place = new Set(places.flatMap(subjectWords).map(stem));
  if (place.size === 0) return false;
  const all = subjectWords(span);
  const ws = all.filter((w) => !CONTAINER.has(w));
  // Nothing left but "list" or "app" ("To do list" once "To" and "do" are cut): the place, said as a container, unless
  // the person has saved that word as an entry's name there (a "Table" bought for the house).
  if (ws.length === 0) return all.length > 0 && !all.some((w) => owned.has(stem(w)));
  return ws.every((w) => place.has(stem(w)) && !owned.has(stem(w)));
}

/**
 * An entry that is only the name of its app or table, with no value in it ("To-dos", "Money"): it names nothing to
 * record, so it fails as an entry that names nothing does, however sure the table is. Only for a table that names its
 * entries (a short text field), the same tables subjectGate holds such an entry for; one that names nothing ("sleep" for
 * a sleep table) keeps asking for the details. A place word the person has saved as an entry's name there (`own`) names
 * what the entry is.
 */
export function onlyNamesPlace(
  fields: Pick<Field, "key" | "label" | "type" | "options">[],
  span: string,
  parsed: ParsedValues,
  places: readonly string[],
  own: readonly Record<string, unknown>[] = [],
): boolean {
  if (parsed.candidates.length > 0) return false;
  const named = subjectFields(fields);
  if (named.length === 0) return false;
  return onlyPlace(span, places, ownedWords(named, own));
}

/** The stemmed words the person's own rows (`own`) hold in the fields that name an entry. */
function ownedWords(named: Pick<Field, "key">[], own: readonly Record<string, unknown>[]): Set<string> {
  return new Set(own.flatMap((r) => named.map((f) => r[f.key])).filter((v): v is string => typeof v === "string").flatMap(subjectWords).map(stem));
}

/**
 * Why an entry routed to `fields` must not be saved without a question, or null when it may be. An entry has to say
 * what it is about: when the table names its entries (a short text field: an item, a title, a client), the words must
 * name something (`namesSubject`) other than the place it goes (`places`: the table's own name and its app's, which
 * would only end up as the entry's name), unless the person's own rows in that table (`own`: its newest rows, the
 * similar entries saved there) hold that word in a field that names the entry, as a table named after the one thing
 * it tracks does; and the rows to be saved must not hold a stand-in there ("blue one"). A table
 * that names nothing (only numbers, dates, choices) takes values that carry their own meaning: a quantity in one of
 * its units, an amount said with its currency, a date; a bare number alone ("three") is not enough anywhere.
 */
export function subjectGate(
  fields: Pick<Field, "key" | "label" | "type" | "options">[],
  span: string,
  parsed: ParsedValues,
  rows: Record<string, unknown>[] = [],
  places: readonly string[] = [],
  own: readonly Record<string, unknown>[] = [],
): "no subject" | null {
  const named = subjectFields(fields);
  // Only the names of the place it goes ("<app>, <table>"): the entry says where, not what. A place word the person
  // has saved as an entry's name in this table names what it is.
  const placeOnly = onlyPlace(span, places, ownedWords(named, own));
  if (named.length > 0) {
    // A unit the table counts in names what was measured ("500ml" for a table with a drink and an amount in ml).
    const units = fields.filter((f) => f.type === "number").map(fieldUnit).filter((u): u is string => !!u);
    const measured = parsed.candidates.some((c) => c.role === "quantity" && units.includes(canonicalUnit(c.unit) ?? ""));
    if ((!namesSubject(span) || placeOnly) && !measured) return "no subject";
    for (const row of rows) {
      const said = named.map((f) => row[f.key]).filter((v): v is string => typeof v === "string" && v.trim() !== "");
      if (said.length > 0 && !said.some(namesSubject)) return "no subject";
    }
    return null;
  }
  if (namesSubject(span)) return null;
  const meaningful = parsed.candidates.some((c) => c.role === "quantity" || c.role === "date" || c.role === "datetime" || (c.role === "amount" && !!c.unit));
  return meaningful ? null : "no subject";
}

/**
 * An entry too thin to save on the routing alone: one bare number (no currency, no unit) and a single word that names
 * something, a word none of the person's records or similar past entries hold. "<word> 300" is a price, a page count or
 * a sum someone owes depending on what the word is, and nothing in the person's own data says which. Two or more
 * words, a familiar word, or a number said with its currency or unit is not thin.
 */
export function thinEntry(parsed: ParsedValues, span: string, seen: { affinity: Record<string, number>; similar: { transcript: string }[] }): boolean {
  const values = parsed.candidates.filter((c) => c.role !== "date" && c.role !== "datetime");
  if (values.length !== 1 || values[0].role !== "number") return false;
  const words = subjectWords(span);
  if (words.length !== 1) return false;
  if (Object.values(seen.affinity).some((v) => v > 0)) return false;
  return !seen.similar.some((e) => e.transcript.toLowerCase().split(/[^\p{L}\p{N}'-]+/u).includes(words[0]));
}

/**
 * Whether the person's habits point away from the table that won: most of their past entries said in this shape (at
 * least half) went to another table, and the winner got under half of that table's share. For a thin entry the
 * decision model's certainty is then a guess against the person's own record ("<name> 300" filed as money owed to
 * them by a person who files that shape as their spending), so it is asked, not saved.
 */
export function habitDisagrees(habit: Record<string, number> | undefined, winner: string): boolean {
  const shares = Object.entries(habit ?? {});
  if (shares.length === 0) return false;
  const [top, share] = shares.reduce((a, b) => (b[1] > a[1] ? b : a));
  return top !== winner && share >= 0.5 && (habit?.[winner] ?? 0) < share / 2;
}
