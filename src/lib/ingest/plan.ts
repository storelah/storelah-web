/**
 * The decisions of the web capture pipeline that need no model and no database, kept apart so they can be tested:
 *
 *   severalItems   does the utterance describe more than one row? (then the LLM extracts; the fast path fills one row)
 *   llmReason      for one row, why the fast path's record is not good enough (null = save the fast-path record)
 *   tableScores    every real table's probability from Jev's routing answers (app × table), best first
 *   rescue         "none of these" won, but is this probably an entry anyway? (then hold it for confirmation)
 *   routeOutcome   what a decision comes to: saved in its table, held for a question, or failed
 *   captureScopes  the tables an entry is decided among: an in-app entry tries its app first, then all the person's
 */
import type { Field } from "@/lib/db/schema";
import { isBlankRecord } from "@/lib/registry/validate";
import type { BuiltRecord } from "./record";
import { cleanTextSpan } from "./record";
import type { CaptureConfig } from "./config";
import type { JevAnswer, ParsedValues, RecordTable } from "./types";

/** Words that join items in a list: "nasi lemak and teh tarik", "roti dan kopi", "also", "then", "each". */
const LIST_WORDS = /\b(and|dan|also|plus|then|pastu|lepastu|lepas tu|serta|each|both|another|every one|all of them)\b/i;

/**
 * Whether the utterance describes several rows. Errs towards yes: a false "yes" only costs the LLM's latency, a false
 * "no" saves two items as one. Signals: two or more amounts; two or more quantities in the same unit ("3 sets … 4
 * sets"); a list word ("and", "dan", "also", "each") outside the values themselves.
 */
export function severalItems(transcript: string, parsed: ParsedValues): string | null {
  const amounts = parsed.candidates.filter((c) => c.role === "amount");
  if (amounts.length >= 2) return "several amounts";
  // "Nasi lemak, five ringgit. Cheesecake, 15.": the second price has no currency word, so it parses as a bare
  // number. An amount plus another value in a different sentence is a list said one sentence per item.
  if (amounts.length === 1) {
    const sentenceOf = (at: number) => (transcript.slice(0, at).match(/[.!?;]+\s/g) ?? []).length;
    const amountSentence = sentenceOf(amounts[0].span[0]);
    if (parsed.candidates.some((c) => c.role === "number" && sentenceOf(c.span[0]) !== amountSentence)) return "values in several sentences";
  }
  const units = parsed.candidates.filter((c) => c.role === "quantity").map((c) => (c.unit ?? "").toLowerCase());
  if (units.length !== new Set(units).size) return "several quantities in one unit";
  // The values are cut first: "one and a half", "dua setengah" are numbers, not lists.
  let rest = transcript;
  for (const c of [...parsed.candidates].sort((a, b) => b.span[0] - a.span[0])) rest = `${rest.slice(0, c.span[0])} ${rest.slice(c.span[1])}`;
  if (LIST_WORDS.test(rest)) return "list words";
  return null;
}

const NOTE_LIKE = /\b(note|notes|description|details?|remarks?|memo|comments?|content|body|journal|summary|reason|log)\b/i;

/** A text field that takes free prose (notes, description) rather than a short name (item, title, client). */
export function isNoteLike(f: Pick<Field, "key" | "label">): boolean {
  return NOTE_LIKE.test(f.key.replace(/_/g, " ")) || NOTE_LIKE.test(f.label);
}

const words = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);

/**
 * Why one fast-path record should be replaced by the LLM's extraction, or null when it can be saved as built.
 *  - the parsers found several amounts / dates and Jev did not confidently pick one ("ambiguous amount")
 *  - the table has two or more money fields (target and saved, price and deposit) and an amount was said
 *  - an amount, number or quantity was said but went into no field while a numeric field of the table is still empty
 *  - the table has two or more text fields and the leftover words are more than a name ("Jeff owes me … invoice" has
 *    a client AND a project: only the LLM can split them)
 *  - the leftover words are too long for the first text field (more than CAPTURE_SPAN_WORDS for an item or title,
 *    CAPTURE_NOTE_WORDS for a note): a rambling sentence, not an item name
 *  - nothing at all was filled apart from dates that default to now
 */
export function llmReason(table: RecordTable, transcript: string, parsed: ParsedValues, built: BuiltRecord, cfg: Pick<CaptureConfig, "spanWords" | "noteWords">): string | null {
  if (built.ambiguous.length) return `ambiguous ${built.ambiguous.join(", ")}`;
  // "target 500, saved 30": which money field an amount belongs to is a reading of the sentence, not a parse.
  const moneyFields = table.fields.filter((f) => f.type === "currency");
  if (moneyFields.length >= 2 && moneyFields.some((f) => built.data[f.key] != null)) return "several money fields";
  const numericEmpty = table.fields.some((f) => (f.type === "number" || f.type === "currency") && built.data[f.key] == null);
  if ((built.unused ?? []).length > 0 && numericEmpty) return "a value went into no field";
  const texts = table.fields.filter((f) => f.type === "text");
  const span = cleanTextSpan(transcript, parsed);
  if (texts.length >= 2 && words(span) > 3) return "several text fields";
  const first = texts[0];
  const filled = first ? String(built.data[first.key] ?? "") : "";
  if (first && words(filled) > (isNoteLike(first) ? cfg.noteWords : cfg.spanWords)) return "long text";
  const meaningful = Object.fromEntries(
    table.fields.filter((f) => !((f.type === "date" || f.type === "datetime") && f.options.defaultNow)).map((f) => [f.key, built.data[f.key]]),
  );
  if (isBlankRecord(meaningful)) return "nothing parsed";
  return null;
}

/** The routing shape `tableScores` reads: apps (keys a0, a1, …) and their tables (keys c0, c1, …). */
export type RoutingApps = { key: string; tables: { key: string }[] }[];

/**
 * Each real table's probability, best first: P(app) × P(table | app) from the `app` and `table:<app>` answers. With one
 * app P(app) = 1. A table whose question was not answered scores 0.
 */
export function tableScores(apps: RoutingApps, answers: Record<string, JevAnswer>): { appKey: string; tableKey: string; p: number }[] {
  const out: { appKey: string; tableKey: string; p: number }[] = [];
  for (const a of apps) {
    const pApp = apps.length > 1 ? (answers.app?.probabilities[a.key] ?? 0) : 1;
    const t = answers[`table:${a.key}`];
    for (const x of a.tables) out.push({ appKey: a.key, tableKey: x.key, p: Math.round(pApp * (t?.probabilities[x.key] ?? 0) * 100) / 100 });
  }
  return out.sort((x, y) => y.p - x.p);
}

/**
 * "None of these" won. Hold the capture for confirmation (instead of failing it) when the best real table still got
 * CAPTURE_RESCUE_TABLE (0.2), or when the utterance looks like an entry (an amount, a quantity, a date, a number, and
 * not a question) and the best table got at least CAPTURE_RESCUE_FLOOR (0.05). Chit-chat ("thank you", "can you hear
 * me?") has no values and near-zero tables, so it still fails.
 */
export function rescue(best: number, parsed: ParsedValues, cfg: Pick<CaptureConfig, "rescueTable" | "rescueFloor">): boolean {
  if (best >= cfg.rescueTable) return true;
  return parsed.looksLikeIngest && best >= cfg.rescueFloor;
}

/**
 * What a capture's decision comes to: "routed" (a table won with CAPTURE_HOLD_BELOW confidence or more: saved there),
 * "held" (no table clearly won, but the best one is worth asking about: a winner under CAPTURE_HOLD_BELOW, or `rescue`)
 * or "none" (fails). `best` is the best real table's score from `tableScores` (0 when there is none).
 */
export function routeOutcome(
  d: { target: boolean; targetConfidence: number; best: number },
  parsed: ParsedValues,
  cfg: Pick<CaptureConfig, "holdBelow" | "rescueTable" | "rescueFloor">,
): "routed" | "held" | "none" {
  const unsure = d.target && d.targetConfidence < cfg.holdBelow && d.best > 0;
  if (d.target && !unsure) return "routed";
  return d.best > 0 && (unsure || rescue(d.best, parsed, cfg)) ? "held" : "none";
}

/**
 * The tables an entry is decided among, in order. Recording inside an app only biases where the entry goes: its app's
 * tables are tried first, then every table of the person's when none of the app's fit (the pipeline asks again only
 * when the first decision would fail). An app with no tables, or one deleted before a queued entry went out, goes
 * straight to all of them. Without `appId` (or when the app holds every table) there is one scope.
 */
export function captureScopes<T extends { appId: string }>(all: T[], appId?: string | null): T[][] {
  const inApp = appId ? all.filter((c) => c.appId === appId) : [];
  return inApp.length > 0 && inApp.length < all.length ? [inApp, all] : [all];
}
