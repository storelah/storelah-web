/**
 * Text fields that NAME something (a thing or a person: an item, a plant, a client) hold the noun phrase that names it,
 * not the action said about it: "watered the monstera" → "monstera", "gave the basil some water" → "basil", "Ali owes
 * me for the logo job" → "Ali" (a person field). Which fields name things is read from the field itself (its type, key,
 * label and description), and the action words come from grammar (a verb before a determiner) and from the person's own past
 * entries (the words they said in front of a value they stored), never from a list of any one app's verbs or items.
 *
 * A field that says what happened or what to do (a task, a job, a reminder, notes) keeps its verbs: "submit the tax
 * form" is the task. A leading verb is cut by grammar alone only where the table measures something (verbCut).
 * Pure; the pipeline passes in the table's past entries (src/lib/ingest/memory.ts). Tested in agent/tests/value-cleanup.test.ts.
 */
import type { Field } from "@/lib/db/schema";
import { isNoteLike } from "./plan";
import { escapeRe } from "./record";

type Row = Record<string, unknown>;

/** A past entry of the table: what was said and the rows it was saved as. */
export type SaidRows = { transcript: string; rows: Row[] };

/** Labels of a field whose value is an action or an account of what happened, not a name: it keeps its verbs. */
const ACTION_FIELD = /\b(task|tasks|to-?dos?|activity|activities|action|actions|chore|chores|errand|errands|job|jobs|remind|reminders?|what|doing|did|event|events|habit|plan|step|instructions?|goal)\b/i;
/**
 * A field description that says its value is something to do or something done ("What needs doing", "What to do",
 * "What was done"), not a thing: it keeps its verbs. Not "what" alone: "What was bought" describes a thing.
 */
const ACTION_DESC = /\b(to-?dos?|do|does|doing|done|did|needs?|remind\w*|task|tasks|chores?|errands?|jobs?|actions?|activit(?:y|ies))\b/i;
/** Labels of a field that holds a person (or an organisation acting as one): it keeps the person's name only. */
const PERSON_FIELD = /\b(who|whom|person|people|client|customer|buyer|seller|payer|payee|debtor|creditor|friend|contact|borrower|lender|owner|guest|member|student|patient|tenant|landlord|employee|staff)\b/i;

/**
 * Articles and quantifiers, English and Malay: the word that opens a noun phrase after its verb. Not "this", "that",
 * "every": after a noun they open a time phrase as often ("groceries this week", "gym every day").
 */
const DETERMINER = String.raw`(?:the|a|an|some|my|our|his|her|their|all(?: the| of the| my| our)?|both(?: the| my)?|semua|kesemua)`;
/** A time phrase after a determiner ("rent the whole month", "coffee a day"): the words before it are the name. */
const TIME_WORD = /^(?:whole\s+)?(?:day|days|week|weeks|month|months|year|years|morning|afternoon|evening|night|time|hari|minggu|bulan|tahun)\b/i;
/** Words that start a title or name and are followed by a determiner as part of it ("Into the Wild", "Under the Dome"). */
const PREPOSITION = /^(?:into|in|on|at|of|for|to|from|with|by|under|over|after|before|beyond|through|around|across|behind|about|against|among|between|during|inside|outside|without|within|upon|across)$/i;
const VERB_DET = new RegExp(String.raw`^(\p{L}+)\s+${DETERMINER}\s+(?=\p{L})`, "iu");
/** What follows the named thing inside a verb phrase: a second object or a prepositional phrase ("basil some water"). */
const AFTER_NOUN = new RegExp(String.raw`\s+(?:${DETERMINER}|for|with|to|from|at|in|on|into|about|using|untuk|dengan|ke|dari|kepada|pada)\s+.*$`, "iu");
/** Speaker verbs that are never a name even when capitalised at the start ("Paid Ali", "Got Jeff …"). */
const SPEAKER_VERB = /^(?:spent|paid|pay|bought|had|got|gave|sent|lent|borrowed|owe|owes|owed|received|told|met|called|asked|charged|billed|invoiced)$/i;

/**
 * Words that start what is said ABOUT a person after their name, not the rest of a name: pronouns, prepositions,
 * articles, auxiliaries, conjunctions and time words, English and Malay ("Ali owes me", "Mei Ling for the logo", "Jeff
 * still", "Ah Kow dah bayar"). Grammar words, not anyone's items.
 */
const CLAUSE_WORD = new Set([
  "me", "us", "him", "her", "them", "you", "i", "it", "we", "they", "he", "she", "for", "to", "from", "about", "at", "on",
  "in", "with", "by", "and", "but", "or", "the", "a", "an", "some", "is", "was", "are", "were", "has", "have", "had",
  "will", "would", "can", "could", "should", "did", "does", "do", "said", "says", "still", "already", "just", "also",
  "again", "today", "yesterday", "tomorrow", "tonight", "sudah", "dah", "belum", "akan", "nak", "mahu", "kata", "untuk",
  "dari", "dengan", "kepada", "pada", "hutang", "bayar", "beli", "bagi", "kasi", "pinjam", "saya", "aku", "kami",
]);

/**
 * Whether the lower-case words after a capitalised name start a clause about that person ("owes me for the poster",
 * "paid 50", "booked the hall") rather than finish the name ("Grab food", "Shell station"): a grammar word or speaker
 * verb first, or a past-tense verb ("-ed"), or a present-tense "-s" verb followed by a pronoun, article or preposition.
 */
function startsClause(rest: string): boolean {
  const [first = "", second = ""] = rest.toLowerCase().split(/\s+/);
  if (CLAUSE_WORD.has(first) || SPEAKER_VERB.test(first)) return true;
  if (/^\p{L}{3,}ed$/u.test(first)) return true;
  return /^\p{L}{3,}s$/u.test(first) && !first.endsWith("ss") && CLAUSE_WORD.has(second);
}

const isTitleCase = (s: string) => s.split(/\s+/).every((w) => !/\p{L}/u.test(w) || /^\p{Lu}/u.test(w) || /^(?:of|the|a|an|and|in|on|to|for|with)$/i.test(w));
/** A title ("The Hobbit", "Into the Wild"): title case, and more than one capitalised word. */
const isTitle = (s: string) => isTitleCase(s) && /^\p{Lu}/u.test(s) && s.split(/\s+/).length > 1 && s.split(/\s+/).filter((w) => /^\p{Lu}/u.test(w)).length > 1;

type FieldLike = Pick<Field, "type" | "key" | "label"> & { description?: string | null };

/** Whether a field names a thing or a person (and so holds a noun phrase), from its type, key, label and description. */
export function namesThing(f: FieldLike): boolean {
  if (f.type !== "text" || isNoteLike(f)) return false;
  const label = `${f.key.replace(/_/g, " ")} ${f.label}`;
  return !ACTION_FIELD.test(label) && !ACTION_DESC.test(f.description ?? "");
}

/** Whether a field holds a person (a client, a payee, who owes). */
export function namesPerson(f: FieldLike): boolean {
  return namesThing(f) && PERSON_FIELD.test(`${f.key.replace(/_/g, " ")} ${f.label}`);
}

/**
 * The words the person says in front of a value of this field (lower-cased), learned from their past entries: said
 * "siram pokok cili" and stored "pokok cili" teaches "siram". Only words at the very start of what was said, before the
 * stored value, and only a word seen in front of at least `min` different values (one entry is not a habit: a cut
 * value it taught would become the next entry that teaches it).
 */
export function learnedLeads(field: string, said: SaidRows[], min = 2): Set<string> {
  const seen = new Map<string, Set<string>>();
  for (const e of said) {
    const t = e.transcript.toLowerCase();
    for (const r of e.rows) {
      const v = typeof r[field] === "string" ? (r[field] as string).trim().toLowerCase() : "";
      if (!v) continue;
      const at = t.indexOf(v);
      if (at <= 0) continue;
      const before = t.slice(0, at).replace(/[^\p{L}\s]+/gu, " ").trim().split(/\s+/).filter(Boolean);
      // One or two words in front at most: anything longer is a sentence, not a habit of speech.
      if (before.length === 0 || before.length > 2) continue;
      for (const w of before) {
        if (!seen.has(w)) seen.set(w, new Set());
        seen.get(w)!.add(v);
      }
    }
  }
  return new Set([...seen].filter(([, vs]) => vs.size >= min).map(([w]) => w));
}

/**
 * A stored value that is itself "<verb> <determiner> <thing>", written either way ("fix the fence", "Fix the fence"):
 * the person keeps the action in this field. A title ("Into the Wild") is a name, not an action.
 */
const holdsAction = (v: string) => {
  const m = VERB_DET.exec(v.trim());
  return !!m && !PREPOSITION.test(m[1]) && !new RegExp(`^${DETERMINER}$`, "i").test(m[1]) && !TIME_WORD.test(v.trim().slice(m[0].length)) && !isTitle(v.trim());
};

/** An entry whose stored value came after "<verb> <determiner>" in what was said: the person's own entries show the cut. */
const showsCut = (field: string, said: SaidRows[]) =>
  said.some((e) =>
    e.rows.some((r) => {
      const v = typeof r[field] === "string" ? (r[field] as string).trim().toLowerCase() : "";
      const at = v ? e.transcript.toLowerCase().indexOf(v) : -1;
      return at > 0 && new RegExp(String.raw`\p{L}+\s+${DETERMINER}\s*$`, "iu").test(e.transcript.slice(0, at));
    }),
  );

/**
 * Whether the leading verb of a name field's value may be cut by grammar alone, from the table and the person's data:
 *  - never when the person's stored values of the field hold an action ("call the plumber"): they keep it there;
 *  - when their own entries show the cut (said "<verb> the <thing>", stored "<thing>");
 *  - otherwise only when the table measures something (a number or money field): the entry is a quantity of a thing and
 *    the text field names that thing ("<verb> the <thing> <N>"). A table with no measure (a to-do, a reminder, a list of
 *    titles) records the action itself, and its verb stays.
 */
export function verbCut(fields: Field[], field: string, said: SaidRows[] = [], values: string[] = []): boolean {
  if (values.some(holdsAction)) return false;
  if (showsCut(field, said)) return true;
  return fields.some((f) => f.type === "number" || f.type === "currency");
}

/**
 * The noun phrase a name field should hold. Unchanged when it is one word, a title ("The Hobbit", "Into the Wild"),
 * or reads as a name already; otherwise, in order:
 *   - a person field: the capitalised name it starts with when what follows is said about that person ("Ali owes me
 *     for the logo job" → "Ali", but "Grab food" stays), or a past value of the field it contains;
 *   - leading words this person always says before a value of the field (learnedLeads) are cut, with the determiner
 *     they leave in front ("watered all the succulents" → "succulents" once "watered" is a lead);
 *   - unless `verbCut` is false (verbCut()), a leading verb with its determiner is cut ("watered the monstera"), and then what
 *     follows the named thing ("basil some water" → "basil"). A capitalised name after the determiner keeps it
 *     ("read The Hobbit" → "The Hobbit"). When the entry itself (`transcript`) says that first word right after a
 *     determiner ("gave the basil some water"), it is the named thing, not a verb: only what follows it is cut.
 */
export function nounPhrase(
  value: string,
  field: FieldLike,
  past: { values?: string[]; leads?: Set<string>; transcript?: string; verbCut?: boolean } = {},
): string {
  const original = value.replace(/\s+/g, " ").trim();
  if (!namesThing(field) || !/\s/.test(original)) return original;
  let s = original;
  if (namesPerson(field)) {
    const known = (past.values ?? []).filter((v) => v && new RegExp(String.raw`(?:^|\s)${escapeRe(v)}(?=$|[\s,.;:!?'’])`, "i").test(s)).sort((a, b) => b.length - a.length)[0];
    if (known) {
      const at = s.toLowerCase().indexOf(known.toLowerCase());
      return s.slice(at, at + known.length);
    }
    const m = /^((?:\p{Lu}[\p{L}'’.-]*)(?:\s+\p{Lu}[\p{L}'’.-]*){0,2})\s+(\p{Ll}.*)$/u.exec(s);
    // The capitalised name it starts with, cut only where what follows is said about the person ("Mei Ling owes me"),
    // never inside a name made of a brand and a noun ("Grab food", "Shell station").
    if (m && m[1] !== "I" && !SPEAKER_VERB.test(m[1].split(/\s+/)[0]) && startsClause(m[2])) return m[1];
    // "Paid Ali", "lent Jeff Tan the drill": a speaker verb, then the person's capitalised name.
    const v = /^(\p{L}+)\s+(\p{Lu}[\p{L}'’.-]*(?:\s+\p{Lu}[\p{L}'’.-]*){0,2})(?=$|\s)/u.exec(s);
    if (v && SPEAKER_VERB.test(v[1])) return v[2];
  }
  if (isTitle(s)) return original;
  // Words this person says before a value of the field ("siram" before "pokok cili").
  const leads = past.leads ?? new Set<string>();
  let cut = false;
  for (let k = 0; k < 2; k++) {
    const m = /^(\p{L}+)\s+(?=\S)/u.exec(s);
    if (!m || !leads.has(m[1].toLowerCase())) break;
    s = s.slice(m[0].length);
    cut = true;
  }
  // The determiner a cut lead left in front ("all the succulents"), unless it opens a capitalised title.
  if (cut) s = s.replace(new RegExp(String.raw`^${DETERMINER}\s+(?=\p{Ll})`, "iu"), "");
  // A verb and its determiner: "watered the monstera", "repotted all the succulents".
  const vd = VERB_DET.exec(s);
  const after = vd ? s.slice(vd[0].length) : "";
  // The entry says this first word right after a determiner ("gave the basil some water"): it is the thing named.
  const named = vd && past.transcript ? new RegExp(String.raw`(?:^|[^\p{L}])${DETERMINER}\s+${escapeRe(vd[1])}(?![\p{L}])`, "iu").test(past.transcript) : false;
  if (past.verbCut === false) return (cut ? s.replace(AFTER_NOUN, "").trim() : s) || original;
  if (vd && named) {
    s = s.replace(AFTER_NOUN, "").trim();
    return s || original;
  }
  if (vd && !PREPOSITION.test(vd[1]) && !new RegExp(`^${DETERMINER}$`, "i").test(vd[1]) && !TIME_WORD.test(after)) {
    const rest = after;
    // "read The Hobbit": a capitalised name after "the" keeps its article.
    const article = /^the\s/i.test(vd[0].slice(vd[1].length).trim() + " ") && /^\p{Lu}/u.test(rest) ? vd[0].slice(vd[1].length).trim() + " " : "";
    s = article + rest;
    cut = true;
  }
  if (cut) s = s.replace(AFTER_NOUN, "").trim();
  return s || original;
}

/**
 * Every name field of the rows as its noun phrase (nounPhrase), with what the person's past entries of this table
 * teach (the values they stored in that field and the words they said in front of them) and what this entry said.
 */
export function nameFields(fields: Field[], rows: Row[], said: SaidRows[] = [], recent: Row[] = [], transcript?: string): Row[] {
  const names = fields.filter(namesThing);
  if (names.length === 0) return rows;
  const ctx = new Map(
    names.map((f) => {
      const values = [...said.flatMap((e) => e.rows), ...recent].map((r) => r[f.key]).filter((v): v is string => typeof v === "string" && v.trim() !== "");
      const known = [...new Set(values)];
      return [f.key, { values: known, leads: learnedLeads(f.key, said), transcript, verbCut: verbCut(fields, f.key, said, known) }];
    }),
  );
  return rows.map((r) => {
    const out = { ...r };
    for (const f of names) if (typeof out[f.key] === "string") out[f.key] = nounPhrase(out[f.key] as string, f, ctx.get(f.key));
    return out;
  });
}
