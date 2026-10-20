/**
 * The routing decision of a turn: pure and synchronous, from the Jev answers (or their absence), the parsed values,
 * the schema and the conversation state to one Route. No I/O and no clock (time comes from the turn), so every branch is
 * unit-tested with synthetic answers and the eval can sweep thresholds over recorded answers.
 *
 * Order of precedence:
 *   1. No answers (Jev failed / timed out / not configured): finish a pending entry deterministically when the reply
 *      fills exactly what was missing; else clarify ingest-looking input, else hand to the LLM.
 *   2. A pending clarification the person is answering (answers_pending = yes): complete it, save or ask again.
 *   3. Low intent confidence: clarify ingest-looking input, else LLM.
 *   4. correction (needs a saved entry): undo / change_value / move_table.
 *   5. query / other: LLM.
 *   6. ingest / ingest_and_query: save when the table is confident (p ≥ T_table, margin ≥ T_margin, not none_fits) and
 *      every required value is present and unambiguous; otherwise clarify naming the likeliest tables or the missing value.
 */
import { NONE_FITS, type Alternative, type ClarifyReason, type DecideInput, type JevAnswer, type ParsedValues, type PendingRecord, type Route, type SchemaSnapshot, type TableCtx, type TurnState } from "../contracts";
import { parseValues } from "../extract/parse";
import { buildRecord, type BuiltRecord, type Clock } from "../extract/record";
import { ASK_MOVE_TABLE, ASK_NEW_VALUE, UNDONE, askField, askTable, askWhichValue, confirmChanged, confirmMoved, confirmSaved } from "./templates";

/** Minimum "yes" probability for treating the utterance as the answer to the pending question. */
export const ANSWERS_PENDING_MIN = 0.5;

const pOf = (a: JevAnswer | undefined, option?: string) => (a ? (a.probabilities[option ?? a.choice] ?? 0) : 0);

type Ranked = { key: string; p: number }[];

/** Table options by probability, highest first; none_fits included (it competes) unless excluded. */
function rankTables(a: JevAnswer | undefined, schema: SchemaSnapshot, withNone = true): Ranked {
  if (!a) return [];
  const known = new Set(schema.tables.map((t) => t.key));
  return Object.entries(a.probabilities)
    .filter(([k]) => known.has(k) || (withNone && k === NONE_FITS))
    .map(([key, p]) => ({ key, p }))
    .sort((x, y) => y.p - x.p);
}

export function alternativesOf(a: JevAnswer | undefined, schema: SchemaSnapshot): Alternative[] {
  return rankTables(a, schema, false)
    .slice(0, 3)
    .map(({ key, p }) => {
      const t = schema.tables.find((x) => x.key === key)!;
      return { table: t.label, tableKey: key, collectionId: t.collectionId, app: t.app.name, probability: p };
    });
}

const tableOf = (schema: SchemaSnapshot, key: string | null | undefined): TableCtx | undefined => (key ? schema.tables.find((t) => t.key === key) : undefined);

function clockOf(turn: TurnState): Clock {
  return { today: turn.today, now: turn.now };
}

function createdAt(turn: TurnState): number {
  const t = Date.parse(turn.now);
  return Number.isFinite(t) ? t : 0;
}

function pendingOf(turn: TurnState, fields: Partial<PendingRecord> & { question: string }): PendingRecord {
  return { turnId: turn.turnId, transcript: turn.transcript, tableKey: null, candidateKeys: [], data: {}, missing: [], createdAt: createdAt(turn), ...fields };
}

/** The question for a record that cannot be saved yet: an ambiguous value first, then the first missing field. */
function recordQuestion(table: TableCtx, built: BuiltRecord, parsed: ParsedValues): { reason: ClarifyReason; say: string } | null {
  if (built.ambiguous.length) {
    const role = built.ambiguous[0];
    const money = table.fields.find((f) => f.type === "currency");
    return { reason: "ambiguous_value", say: askWhichValue(role, parsed.candidates.filter((c) => c.role === role), money?.options.currency) };
  }
  if (built.missing.length) {
    const f = table.fields.find((x) => x.key === built.missing[0]);
    return { reason: "missing_fields", say: f ? askField(f) : "What was it?" };
  }
  return null;
}

/** Save the built record, or clarify what is missing/ambiguous with the table kept. */
function saveOrAsk(
  input: DecideInput,
  table: TableCtx,
  built: BuiltRecord,
  parsed: ParsedValues,
  tableP: number,
  alsoAnswer: boolean,
  pendingBase: { turnId: string; transcript: string; placeSet?: boolean },
): Route {
  const { call, schema, turn } = input;
  const alternatives = alternativesOf(call.answers?.table, schema);
  const ask = recordQuestion(table, built, parsed);
  if (!ask) {
    const record = { table, data: built.data, missing: [], confidence: Math.min(tableP, built.confidence), alternatives };
    return { kind: "save", record, alsoAnswer, say: confirmSaved(record) };
  }
  const missing = [...new Set([...built.missing, ...built.ambiguous.flatMap((r) => (r === "amount" ? table.fields.filter((f) => f.type === "currency").slice(0, 1).map((f) => f.key) : []))])];
  return {
    kind: "clarify",
    reason: ask.reason,
    pending: pendingOf(turn, { ...pendingBase, tableKey: table.key, candidateKeys: [table.key], data: built.data, missing, question: ask.say }),
    alternatives,
    alsoAnswer,
    say: ask.say,
  };
}

/** Binning failed: ask between the one or two likeliest tables (or openly). */
function clarifyTable(input: DecideInput, reason: ClarifyReason, alsoAnswer: boolean): Route {
  const { call, schema, turn } = input;
  const ranked = rankTables(call.answers?.table, schema, false);
  // Only tables with a real share of the vote are named; below that the question is open.
  const candidates = ranked.filter((r) => r.p >= 0.15).slice(0, 2).map((r) => tableOf(schema, r.key)!);
  const say = askTable(candidates);
  return {
    kind: "clarify",
    reason,
    pending: pendingOf(turn, { candidateKeys: candidates.map((t) => t.key), question: say }),
    alternatives: alternativesOf(call.answers?.table, schema),
    alsoAnswer,
    say,
  };
}

/**
 * Merge a reply into the pending entry: values the entry already had win, the reply fills what is still null (never the
 * text field: a reply like "the first one" is not a note), and the original turn id is kept so the eventual write stays
 * idempotent for that entry.
 */
function completePending(input: DecideInput, pending: PendingRecord, table: TableCtx, tableP: number): Route {
  const { call, turn, thresholds } = input;
  const clock = clockOf(turn);
  const original = parseValues(pending.transcript, { ...clock, timeZone: "" });
  const fromOriginal = buildRecord(table, pending.transcript, original, call.answers, thresholds, clock);
  const fromReply = buildRecord(table, turn.transcript, call.parsed, call.answers, thresholds, clock);
  const data: Record<string, unknown> = { ...fromOriginal.data };
  // What is already known for this table: the pending entry's own data, or what the web pipeline built for it.
  const keep = pending.tableKey === table.key ? pending.data : (pending.seeded?.[table.key] ?? {});
  for (const f of table.fields) {
    const had = keep[f.key];
    if (had !== null && had !== undefined) data[f.key] = had;
    // A date that defaulted to today in the original yields to a date said in the reply ("it was yesterday").
    const saidDate = (f.type === "date" || f.type === "datetime") && call.parsed.candidates.some((c) => c.role === "date" || c.role === "datetime");
    if ((data[f.key] === null || data[f.key] === undefined || saidDate) && f.type !== "text" && fromReply.data[f.key] !== null) data[f.key] = fromReply.data[f.key];
  }
  // The original's ambiguity ("12 or 40?") is resolved once the fields of that role have a value; the reply's own counts.
  const roleFields = (r: string) => table.fields.filter((f) => (r === "amount" ? f.type === "currency" : r === "date" || r === "datetime" ? f.type === "date" || f.type === "datetime" : f.type === "number"));
  const ambiguous = fromReply.ambiguous.concat(fromOriginal.ambiguous.filter((r) => roleFields(r).some((f) => data[f.key] === null || data[f.key] === undefined)));
  const built: BuiltRecord = {
    data,
    missing: table.requiredFieldKeys.filter((k) => data[k] === null || data[k] === undefined),
    confidence: Math.min(fromOriginal.confidence, fromReply.confidence),
    ambiguous: [...new Set(ambiguous)],
  };
  // A place the person set, changed or cleared for this table stays theirs through every question that follows.
  return saveOrAsk(input, table, built, call.parsed, tableP, false, {
    turnId: pending.turnId,
    transcript: pending.transcript,
    ...(pending.placeSet === true && pending.tableKey === table.key ? { placeSet: true } : {}),
  });
}

/** Which table the reply to a pending question picks: one of the offered candidates when possible. */
function pendingTable(input: DecideInput, pending: PendingRecord): { table: TableCtx; p: number } | null {
  const { call, schema, thresholds } = input;
  if (pending.tableKey) {
    const t = tableOf(schema, pending.tableKey);
    return t ? { table: t, p: 1 } : null;
  }
  const a = call.answers?.table;
  const offered = pending.candidateKeys.filter((k) => tableOf(schema, k));
  if (offered.length === 1 && (!a || a.choice === offered[0] || a.choice === NONE_FITS || pOf(a) < thresholds.table)) {
    // "Save that to Expenses?" — "yes"
    return { table: tableOf(schema, offered[0])!, p: Math.max(pOf(a, offered[0]), thresholds.table) };
  }
  if (!a) return null;
  if (offered.length >= 2) {
    const best = offered.map((k) => ({ k, p: pOf(a, k) })).sort((x, y) => y.p - x.p);
    if (best[0].p > best[1].p && best[0].p >= 0.2) return { table: tableOf(schema, best[0].k)!, p: best[0].p };
  }
  const ranked = rankTables(a, schema);
  if (ranked[0] && ranked[0].key !== NONE_FITS && ranked[0].p >= thresholds.table) return { table: tableOf(schema, ranked[0].key)!, p: ranked[0].p };
  return null;
}

function repeatPending(input: DecideInput, pending: PendingRecord, reason: ClarifyReason): Route {
  const { call, schema } = input;
  return { kind: "clarify", reason, pending: { ...pending }, alternatives: alternativesOf(call.answers?.table, schema), alsoAnswer: false, say: pending.question };
}

/** Values said in a correction, mapped onto the last entry's table: only fields the utterance actually gives. */
function correctionPatch(input: DecideInput, table: TableCtx): Record<string, unknown> {
  const { call, turn, thresholds } = input;
  const built = buildRecord(table, turn.transcript, call.parsed, call.answers, thresholds, clockOf(turn));
  const saidDate = call.parsed.candidates.some((c) => c.role === "date" || c.role === "datetime");
  const last = turn.last?.data ?? {};
  const patch: Record<string, unknown> = {};
  for (const f of table.fields) {
    const v = built.data[f.key];
    if (v === null || v === undefined || f.type === "text" || f.type === "boolean") continue;
    if ((f.type === "date" || f.type === "datetime") && !saidDate) continue;
    if (v === last[f.key]) continue;
    patch[f.key] = v;
  }
  return patch;
}

function decideCorrection(input: DecideInput): Route {
  const { call, schema, turn, thresholds } = input;
  const last = turn.last!;
  const lastTable = tableOf(schema, last.tableKey);
  const kindA = call.answers?.correction_kind;
  let kind = kindA?.choice as "undo" | "change_value" | "move_table" | undefined;
  if (!kind) kind = call.parsed.candidates.length ? "change_value" : undefined;
  if (!kind) return { kind: "llm", reason: "other" };

  const moveTarget = () => {
    const ranked = rankTables(call.answers?.table, schema).filter((r) => r.key !== last.tableKey);
    const [top, second] = ranked;
    if (!top || top.key === NONE_FITS || top.p < thresholds.table || top.p - (second?.p ?? 0) < thresholds.margin) return null;
    return tableOf(schema, top.key) ?? null;
  };

  if (kind === "undo") return { kind: "correct", action: "undo", say: UNDONE };
  if (kind === "move_table") {
    const target = moveTarget();
    return target ? { kind: "correct", action: "move_table", tableKey: target.key, say: confirmMoved(target) } : { kind: "correct", action: "move_table", say: ASK_MOVE_TABLE };
  }
  if (!lastTable) return { kind: "llm", reason: "other" };
  const patch = correctionPatch(input, lastTable);
  if (Object.keys(patch).length) return { kind: "correct", action: "change_value", patch, say: confirmChanged(lastTable, patch) };
  // "that should be groceries" answered as change_value: nothing to patch but a confident other table → move.
  const target = moveTarget();
  if (target) return { kind: "correct", action: "move_table", tableKey: target.key, say: confirmMoved(target) };
  return { kind: "correct", action: "change_value", say: ASK_NEW_VALUE };
}

export function decideRoute(input: DecideInput): Route {
  const { call, schema, turn, thresholds } = input;
  const A = call.answers;
  const parsed = call.parsed;
  const pending = turn.pending;

  // 1. Jev failed or timed out.
  if (!A) {
    if (pending) {
      // A pending entry with a known table and a reply that fills what was missing needs no model.
      const table = tableOf(schema, pending.tableKey);
      if (table && parsed.candidates.length) {
        const r = completePending(input, pending, table, 1);
        if (r.kind === "save") return r;
      }
      return repeatPending(input, pending, "jev_unavailable");
    }
    if (parsed.looksLikeIngest) return clarifyTable(input, "jev_unavailable", false);
    return { kind: "llm", reason: "jev_failed" };
  }

  const intentA = A.intent;
  const intent = intentA?.choice;
  const intentP = pOf(intentA);

  // 2. Answering the pending question. In a session settling one held entry, anything that is not plainly a question or
  // chat is about that entry ("can you add a category?" must not start a second one).
  const offTopic = !!intentA && (intent === "query" || intent === "other") && intentP >= thresholds.intent;
  const answering = A.answers_pending?.choice === "yes" && pOf(A.answers_pending) >= ANSWERS_PENDING_MIN;
  if (pending && (answering || (turn.focused && !offTopic))) {
    const target = pendingTable(input, pending);
    if (!target) return repeatPending(input, pending, pending.tableKey ? "missing_fields" : "low_confidence");
    return completePending(input, pending, target.table, target.p);
  }

  // 3. Unsure what the person is doing.
  if (!intentA || intentP < thresholds.intent) {
    if (parsed.looksLikeIngest || pending) return pending && !parsed.looksLikeIngest ? repeatPending(input, pending, "low_confidence") : clarifyTable(input, "low_confidence", false);
    return { kind: "llm", reason: "low_intent" };
  }

  // 4. Corrections.
  if (intent === "correction") return turn.last ? decideCorrection(input) : { kind: "llm", reason: "other" };

  // 5. Questions and chatter.
  if (intent === "query") return { kind: "llm", reason: "query" };
  if (intent !== "ingest" && intent !== "ingest_and_query") return { kind: "llm", reason: "other" };

  // 6. A new entry: bin it.
  const alsoAnswer = intent === "ingest_and_query";
  const ranked = rankTables(A.table, schema);
  const [top, second] = ranked;
  if (!top || top.key === NONE_FITS) return clarifyTable(input, "none_fits", alsoAnswer);
  if (top.p < thresholds.table) return clarifyTable(input, "low_confidence", alsoAnswer);
  if (top.p - (second?.p ?? 0) < thresholds.margin) return clarifyTable(input, "close_call", alsoAnswer);
  const table = tableOf(schema, top.key)!;
  const built = buildRecord(table, turn.transcript, parsed, A, thresholds, clockOf(turn));
  return saveOrAsk(input, table, built, parsed, top.p, alsoAnswer, { turnId: turn.turnId, transcript: turn.transcript });
}
