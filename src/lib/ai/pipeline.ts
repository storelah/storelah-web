/**
 * The capture pipeline.
 *
 *   raw input ─▶ transcript ─▶ PARSE (read-only) ─▶ DECIDE (Jev) ──────────┐
 *                                     └──────────▶ EXTRACT (Qwen, every capture; started on the guess) ─▶ VALIDATE ─▶ save | hold | fail
 *
 * The transcript is what was heard or typed, as it was (only a speech-to-text hint list echoed back is cut, vocab-echo.ts).
 * PARSE reads amounts, numbers, quantities and dates out of it deterministically (src/lib/ingest/parse.ts, shared with
 * the voice agent), for routing only: its readings score and gate the decision and never become a saved value. DECIDE
 * answers the questions that have a closed set of answers in ONE Jev request: which collection ("bin") the entry belongs
 * to (one joint question over every app's tables plus "none of these") and the value of every select field ("labels"),
 * each with a probability distribution. It reads context
 * the system derives itself: each table's card (from its schema), the newest rows, and the person's similar past entries
 * (src/lib/ingest/memory.ts); its route distribution is fused with fill-ability and memory (plan.ts fuseRoute) and the
 * winner's confidence calibrated per tenant (calibration.ts) before the auto-save gate (CAPTURE_AUTOSAVE_THRESHOLD).
 * EXTRACT, the Qwen LLM, reads every capture's values from the raw transcript and each field's context
 * (src/lib/ingest/read-entry.ts). It starts at once on the most likely table, in parallel with DECIDE, and is read
 * again on the winner when DECIDE chose another (or when that early reading failed). Its numbers are checked (verify.ts) and asked for once more when they
 * look wrong; no rule edits its rows. VALIDATE applies the collection's record schema (types only). No field is
 * mandatory: whatever the entry did not mention is stored as null.
 *
 * A "none of these" decision for something that still looks like an entry is held for confirmation with the top two
 * tables as suggestions, never silently dropped; "failed" is for chit-chat, silence and nothing usable. Once a table
 * has won with confidence the entry is "routed" there, and from then on it is never failed:
 * when EXTRACT cannot read it (a model failure: an answer still unusable after its repair turn, every attempt failing)
 * it is held in that table with every field empty and `decision.unfilled: "extract_failed"`; when EXTRACT's valid
 * answer holds nothing usable it is held for its details (`nothing_found`, `no_usable_values`); when the table is full
 * it is held with its rows. Money in that is a source the app adds by itself, in a pay month it comes in ("Salary masuk"
 * or "gaji masuk" on payday), is held as it was read to ask whether to add it too (`decision.repeatsAlready`).
 * A provider error is thrown, so the job retries the capture; should every attempt throw, the job's give-up holds the
 * entry in the last table it was routed to.
 */
import { Type } from "@sinclair/typebox";
import { and, asc, desc, eq, gt, inArray, isNotNull, lt, ne, or, sql } from "drizzle-orm";
import { withTenant, type Tx } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { env } from "@/lib/env";
import { listCollectionsCached } from "@/lib/apps";
import { isBlankRecord, validateRecord } from "@/lib/registry/validate";
import { captureRowEntries } from "@storelah/shared/location";
import { rowName } from "@storelah/shared/capture/held-places";
import { editedRows } from "@/lib/form-entry";
import { limitErrorMessage, TableFullError, tableRoomError } from "@/lib/record-limits";
import { writeRecords, writeRefusal } from "@/lib/record-write";
import { changeRecordIn } from "@/lib/record-change";
import { captureConfig } from "@/lib/ingest/config";
import { parseValues } from "@/lib/ingest/parse";
import { captureScopes, fillability, fuseRoute, habitDisagrees, asksWithoutValue, namesSubject, nothingToRecord, onlyNamesPlace, routeOutcome, subjectGate, subjectWords, thinEntry, withoutProformOnes, type TableScore } from "@/lib/ingest/plan";
import { againstDirection, entryDirection, tableDirection } from "@/lib/ingest/direction";
import { attachCurrency, currencyFit, saidCurrency } from "@/lib/ingest/said-currency";
import { cleanTextSpan, clockAt, ENTRY_TZ, type Clock } from "@/lib/ingest/record";
import { canonicalUnit } from "@/lib/ingest/parse";
import { tenantLocale, type TenantLocale } from "@/lib/ingest/locale";
import { numberCheck } from "@/lib/ingest/verify";
import { sameEntry } from "@/lib/ingest/values";
import { extractRequest, FIELD_CONTEXT_WAIT_MS, readEntry, readOnWinner, speculate, unreadHold, withContexts, type EntryReading, type ExtractRead, type ExtractTable, type Speculation } from "@/lib/ingest/read-entry";
import { calibrate, tenantCalibration, type Calibrated, type CalibrationTable } from "@/lib/ingest/calibration";
import {
  affinityShares,
  entryShape,
  extractContext,
  habitExamples,
  habitShares,
  memoryShares,
  recentRows,
  similarEntries,
  subjectWeighted,
  tenantHabits,
  within,
  type EntryShape,
  type HabitSource,
  type PastEntry,
  type RecentRows,
} from "@/lib/ingest/memory";
import { lastTable, rememberLastTable } from "@/lib/ingest/schema-cache";
import type { ParsedValues } from "@/lib/ingest/types";
import { putObject } from "@/lib/storage/s3";
import { CHANGE_LOCKED, CHANGE_REFUSED, CHECK_AMOUNTS, EDIT_REFUSED, NO_PLACE_ERROR, ONLY_PLACE_ERROR, repeatsQuestion, UNFILLED_PREFIX, type ChangedEntry, type ChangeRefusal, type Unfilled } from "@/lib/held-reason";
import { CHANGE_HISTORY_DAYS, CHANGE_HISTORY_MAX, CHANGE_LOOKUP_DAYS, changeable, changedValues, changeRequest, doneKeys, nameField, PICK_MAX, PICK_PER_TABLE, pickedEntry, pickRequest, renamedOnly, type EntryCandidate } from "@/lib/ingest/change";
import { repeatsAlready } from "@/lib/money/repeats";
import { modelFields } from "@/lib/money/store";
import { STT_FAILED_MESSAGE, SttFailedError, sttUsesVocabulary, transcribe, type Transcription } from "./asr";
import { stripVocabularyEcho } from "@/lib/ingest/vocab-echo";
import { keytermWaitMs, peekKeyterms, RECENT_PER_TABLE, refreshKeyterms, termsFromSchema, type KeytermRecord, type KeytermTable } from "@/lib/ingest/keyterms";
import { failureCode, logCapture, warnStage, type CaptureObservation } from "@/lib/ingest/capture-log";
import { stageReporter } from "@/lib/ingest/stages";
import { askJev, jevAvailable } from "./jev";
import { traced } from "./tracing";
import { withUsageStep } from "@/lib/usage/context";
import { extractModel, generateValidatedJson } from "./qwen";
import { ensureFieldContexts } from "./field-context";
import { askSameIncome } from "./same-income";
import { fallbackUserPrompt, FALLBACK_SYSTEM_PROMPT } from "@/prompts/PROMPTS-INGEST-DATA/DECIDE/fallback";
import { buildQuestions, CHANGES, decideState, NONE, pastEntriesBlock, UNKNOWN, type AppCtx, type DecideContext } from "@/prompts/PROMPTS-INGEST-DATA/DECIDE/questions";

type CollectionCtx = Awaited<ReturnType<typeof listCollectionsCached>>["collections"][number];

/** Who a capture's writes are, for records_write_guard: what somebody said or typed, the actor that may do least. */
const SPEECH = { actor: "speech" } as const;

export type LabelDecision = { value: string; confidence: number; probabilities: Record<string, number> };

/** One answered question: the chosen option, the whole distribution (sums to ~1) and the model's confidence. */
export type Answer = { choice: string; probabilities: Record<string, number>; confidence: number };
export type Answers = Record<string, Answer>;

export type Decision = {
  model: string;
  app: t.App | null;
  /** App name -> probability: the fused route's mass per app (and "none of these"), when more than one app is in play. */
  appProbabilities: Record<string, number>;
  /** Kept for the stored shape; the joint route question has no separate app level (null). */
  appConfidence: number | null;
  /** Table label -> fused probability, within the chosen app. */
  targetProbabilities: Record<string, number>;
  /** Jev's own confidence statistic for the route question. */
  tableConfidence: number | null;
  /**
   * The confidence the auto-save gate compares with CAPTURE_AUTOSAVE_THRESHOLD: the winning table's fused probability
   * (`rawConfidence`) mapped through the tenant's calibration curve (calibration.ts; the raw value with thin history).
   */
  targetConfidence: number;
  /** The winning table's fused probability before calibration (the best real table's when "none of these" won). */
  rawConfidence: number;
  calibration: Calibrated;
  /** Every real table, best first, by fused probability: the held suggestions come from here. */
  scores: TableScore[];
  /**
   * The evidence behind the route: Jev's distribution, fill-ability, memory shares, the person's habits (entries said in
   * the same shape) and their records' words (affinity), what a table cannot store (fit), the fused result.
   */
  route: {
    jev: Record<string, number>;
    fill: Record<string, number | null>;
    memory: Record<string, number>;
    habit?: Record<string, number>;
    affinity?: Record<string, number>;
    fit?: Record<string, number>;
    fused: Record<string, number>;
    noneDiscounted: boolean;
  };
  target: CollectionCtx | null;
  /** fieldKey -> decision, only for the chosen table's select fields. */
  labels: Record<string, LabelDecision>;
  /** Every question answered, keyed as asked, with its full distribution: the audit trail. */
  answers: Answers;
  /** How likely the entry means to change something already saved (the intent question's "change"): the mic only adds. */
  editIntent: number;
  ms: number;
};

export type CaptureInput = {
  tenantId: string;
  kind: "voice" | "text";
  text?: string;
  /**
   * records.source of the entries this capture saves, when it is not the kind: "mcp" for a sentence an AI client sent
   * (log_entry, src/lib/mcp/write-tools.ts). A held entry confirmed later in the app is saved with the capture's kind.
   */
  source?: string;
  audio?: {
    buffer: Buffer;
    mimeType: "audio/wav" | "audio/mpeg";
    mediaKey: string;
    /**
     * The caller started storing the audio and did not wait: the pipeline transcribes at once and awaits this only
     * before it writes the capture row. The caller owns that upload's durability (the capture route answers 500 when
     * it fails, and the browser's retry stores the same bytes under the same key), so a failure is logged (and recorded as
     * decision.storageError on a capture that reaches a decision) but the capture keeps its media key.
     */
    uploaded?: Promise<unknown>;
    /** Store the audio at `mediaKey` from here, in parallel with transcription (instead of the caller doing it first). */
    upload?: boolean;
  };
  /**
   * The app the entry was recorded in: its tables are tried first, and the entry goes to another app's table when none
   * of them fit (captureScopes). An app that no longer exists is ignored.
   */
  appId?: string;
  /**
   * The entry this capture changes (a preview's "Change by voice"): nothing is routed or added; CHANGE reads the new
   * values and the speech writer applies them (changeEntry). An entry that is gone, or not the tenant's, fails in words.
   */
  recordId?: string;
  /**
   * The client makes a spoken change the dock mic hears, and shows it with Undo (captures.may_change: the phone's
   * `x-capture-version`, contracts.ts CHANGES_SINCE). Without it (the web dock, an older phone build, an AI client) a
   * change is refused in words and nothing is written (EDIT_REFUSED), as before round 76. A preview's change
   * (`recordId`) comes only from a build that has it.
   */
  mayChange?: boolean;
  /**
   * A voice capture's transcript from an earlier attempt of the same job (saved on the row as soon as speech-to-text
   * answered): used as is, so a retry after a later step failed does not pay for speech-to-text again.
   */
  heard?: string;
  /** Called as soon as the transcript is known, before deciding and extracting, so the UI can show it. */
  onTranscript?: (transcript: string, language?: string) => void;
  /**
   * An existing captures row (status "processing", created when the entry was accepted) to write the outcome into,
   * instead of inserting a new row. Records are inserted as usual.
   */
  captureId?: string;
  /**
   * When the entry was made (the accepted row's created_at, which the outbox's recordedAt sets): "today", "yesterday"
   * and a date field's default are read from it, not from when this attempt runs (a resumed job, a retry, an entry that
   * waited offline or out of quota), as confirmCapture reads them from cap.createdAt. Default: now.
   */
  recordedAt?: Date;
  /**
   * false: run every model step but write nothing (no records, no capture row, no upload) and return the capture that
   * would have been saved, with a placeholder id. For the benchmark and evals. Default true.
   */
  persist?: boolean;
  /** Called with each stage's duration as it is measured (the keys of captures.timings). */
  onStage?: (name: string, ms: number) => void;
  /**
   * Called when a step STARTS, in the order of src/lib/ingest/stages.ts: transcribing, understanding, then routed (a
   * confident table: table, app, app slug and table id) or filing (held: the closest table), extracting (only when the
   * LLM runs) and saving. The job shows it on the row (captures.stage, captures.stage_detail) and to live followers for
   * the capture card. Never awaited.
   */
  onStageStart?: (stage: t.CaptureStage, detail: t.CaptureStageDetail | null) => void;
  /** How long the job waited from being accepted to starting (timings.queued), when a job runs it. */
  queuedMs?: number;
  /** How long the capture route took to read the upload's body (timings.receive), on a request's first attempt. */
  receiveMs?: number;
  /**
   * When the request that brought this entry started (the handler's first line), for timings.toRouted: request →
   * routed to its table. Only a request's first attempt has one.
   */
  requestStartedAt?: number;
};

export type CaptureResult = {
  capture: t.Capture;
  /** `appIcon` / `appIconColor`: the app's home-screen icon, when the reader loaded it (GET /api/captures/:id does). */
  collection?: { id: string; key: string; label: string; appSlug: string; appName: string; appIcon?: string | null; appIconColor?: string | null; fields: t.Field[] };
};

/** A table offered when the capture is held because no table clearly fit: stored as `decision.suggestions`. */
export type CaptureSuggestion = {
  collectionId: string;
  key: string;
  label: string;
  appId: string;
  appName: string;
  appSlug: string;
  /** P(app) × P(table) from Jev's answers. */
  probability: number;
  /** The entry as EXTRACT read it for this table (the first suggestion; empty for the second, read when it is confirmed). */
  entries: Record<string, unknown>[];
};

/** Groups the candidate tables under their apps; keys are short so the decision model reads descriptions, not ids. */
function groupByApp(collections: CollectionCtx[]): AppCtx[] {
  const apps: AppCtx[] = [];
  collections.forEach((col, i) => {
    let entry = apps.find((a) => a.app.id === col.app.id);
    if (!entry) {
      entry = { key: `a${apps.length}`, app: col.app, tables: [] };
      apps.push(entry);
    }
    entry.tables.push({ key: `c${i}`, col });
  });
  return apps;
}

/**
 * What resolve() weighs besides Jev's answers: the utterance, the person's memory, the tenant's calibration, and (keyed
 * by collection id) the shares of their habits and of their records' words, and the currency the entry named.
 */
type Evidence = {
  transcript: string;
  parsed: ParsedValues;
  similar: PastEntry[];
  calibration: CalibrationTable | null;
  habit?: Record<string, number>;
  affinity?: Record<string, number>;
  currency?: { code: string; tenant: string } | null;
};

/**
 * From the answered questions to the decision: the route question's distribution fused with fill-ability and memory
 * (plan.ts fuseRoute), the winner (a table, or none), its calibrated confidence, then the winner's labels.
 */
function resolve(answers: Answers, apps: AppCtx[], model: string, ms: number, ev: Evidence): Decision {
  const cfg = captureConfig();
  const tables = apps.flatMap((a) => a.tables.map((x) => ({ ...x, app: a })));
  const span = cleanTextSpan(ev.transcript, ev.parsed);
  const jev: Record<string, number> = {};
  for (const x of tables) jev[x.key] = answers.route?.probabilities[x.key] ?? 0;
  jev[NONE] = answers.route?.probabilities[NONE] ?? (answers.route ? 0 : 1);
  const fill = Object.fromEntries(tables.map((x) => [x.key, fillability(x.col.fields, ev.parsed, span)]));
  const memory = memoryShares(ev.similar, (id) => tables.find((x) => x.col.id === id)?.key);
  const byKey = (shares: Record<string, number> | undefined) =>
    Object.fromEntries(tables.flatMap((x) => (shares?.[x.col.id] ? [[x.key, shares[x.col.id]] as const] : [])));
  const habit = byKey(ev.habit);
  const affinity = byKey(ev.affinity);
  const cur = ev.currency;
  // What a table cannot take: money in another currency it does not record, or money going the other way than the
  // entry's grammar says, read from the table's schema (direction.ts), when another table goes the entry's way.
  const way = entryDirection(ev.transcript);
  const ways = way ? tables.filter((x) => tableDirection(x.col) === way).length : 0;
  const against = (col: CollectionCtx) => (ways > 0 && againstDirection(way, tableDirection(col)) ? cfg.directionMismatch : 1);
  const fit = Object.fromEntries(tables.map((x) => [x.key, (cur ? currencyFit(x.col.fields, cur.code, cur.tenant, cfg.currencyMismatch) : 1) * against(x.col)]));
  const fused = fuseRoute({ jev, fill, memory, habit, affinity, fit, entryLike: ev.parsed.looksLikeIngest }, cfg);

  const scores: TableScore[] = tables
    .map((x) => ({ appKey: x.app.key, tableKey: x.key, p: Math.round((fused.probabilities[x.key] ?? 0) * 100) / 100 }))
    .sort((a, b) => b.p - a.p);
  const winnerKey = Object.keys(fused.probabilities)[0];
  const winner = winnerKey && winnerKey !== NONE && (fused.probabilities[winnerKey] ?? 0) > 0 ? tables.find((x) => x.key === winnerKey) ?? null : null;
  const bestTable = tables.find((x) => x.key === scores[0]?.tableKey);
  const raw = bestTable ? (fused.probabilities[bestTable.key] ?? 0) : 0;
  // Calibrated only for a decision that would be saved; a "none" win is held or failed by the rescue rule on raw scores.
  const calibration = winner ? calibrate(raw, ev.calibration, cfg) : { raw, value: raw, n: 0, applied: false };

  const app = winner?.app ?? null;
  const target = winner?.col ?? null;
  const appProbabilities: Record<string, number> = {};
  if (apps.length > 1) {
    for (const x of tables) appProbabilities[x.app.app.name] = Math.round(((appProbabilities[x.app.app.name] ?? 0) + (fused.probabilities[x.key] ?? 0)) * 1000) / 1000;
    appProbabilities["none of these"] = fused.probabilities[NONE] ?? 0;
  }
  const inApp = app ?? bestTable?.app ?? null;
  const targetProbabilities: Record<string, number> = {};
  for (const x of inApp?.tables ?? []) targetProbabilities[x.col.label] = fused.probabilities[x.key] ?? 0;
  targetProbabilities["none of these"] = fused.probabilities[NONE] ?? 0;

  const labels: Record<string, LabelDecision> = {};
  if (winner) {
    for (const f of winner.col.fields) {
      const a = answers[`label:${winner.key}:${f.key}`];
      const allowed = new Set((f.options.choices ?? []).map((c) => c.value));
      if (a && a.choice !== UNKNOWN && allowed.has(a.choice)) labels[f.key] = { value: a.choice, confidence: a.confidence, probabilities: a.probabilities };
    }
  }

  return {
    model,
    app: app?.app ?? null,
    appProbabilities,
    appConfidence: null,
    targetProbabilities,
    tableConfidence: answers.route?.confidence ?? null,
    targetConfidence: calibration.value,
    rawConfidence: raw,
    calibration,
    scores,
    route: {
      jev,
      fill,
      memory,
      ...(Object.keys(habit).length ? { habit } : {}),
      ...(Object.keys(affinity).length ? { affinity } : {}),
      ...(Object.values(fit).some((f) => f !== 1) ? { fit } : {}),
      fused: fused.probabilities,
      noneDiscounted: fused.noneDiscounted,
    },
    target,
    labels,
    answers,
    editIntent: answers.intent?.probabilities[CHANGES] ?? (answers.intent?.choice === CHANGES ? answers.intent.confidence : 0),
    ms,
  };
}

/** DECIDE's answers before they are weighed: every question's choice and distribution, the model that answered, how long it took. */
export type DecideAnswers = { answers: Answers; model: string; ms: number };

async function answerWithJev(transcript: string, apps: AppCtx[], parsed: ParsedValues, ctx: DecideContext): Promise<DecideAnswers> {
  const res = await askJev(decideState(transcript, pastEntriesBlock(apps, ctx.similar, ctx.related, ctx.habits)), buildQuestions(apps, parsed, ctx));
  const answers: Answers = Object.fromEntries(Object.entries(res.answers).map(([k, a]) => [k, { choice: a.choice, probabilities: a.probabilities, confidence: a.confidence }]));
  return { answers, model: res.model, ms: res.ms };
}

const FallbackSchema = Type.Object(
  {
    answers: Type.Record(Type.String(), Type.Object({ choice: Type.String(), confidence: Type.Number({ minimum: 0, maximum: 1 }) }, { additionalProperties: false })),
  },
  { additionalProperties: false },
);

/**
 * The same questions answered by Qwen when no Jev route is configured. Self-reported confidence: less calibrated, no
 * distribution, so the route question's distribution is the choice at its confidence and the rest spread evenly over
 * the other options (the fusion then has something to weigh).
 */
async function answerWithQwen(transcript: string, apps: AppCtx[], parsed: ParsedValues, ctx: DecideContext): Promise<DecideAnswers> {
  const started = Date.now();
  const questions = buildQuestions(apps, parsed, ctx);
  const { value } = await generateValidatedJson<{ answers: Record<string, { choice: string; confidence: number }> }>({
    model: extractModel(),
    system: FALLBACK_SYSTEM_PROMPT,
    prompt: fallbackUserPrompt(transcript, questions, pastEntriesBlock(apps, ctx.similar, ctx.related, ctx.habits)),
    schema: FallbackSchema,
    temperature: 0,
    lint: (v) => Object.entries(v.answers).flatMap(([k, a]) => (questions[k] && !(a.choice in questions[k].criteria) ? [`answers.${k}.choice must be one of ${Object.keys(questions[k].criteria).join(", ")}`] : [])),
  });
  const answers: Answers = Object.fromEntries(
    Object.entries(value.answers).map(([k, a]) => {
      const options = Object.keys(questions[k]?.criteria ?? {}).filter((o) => o !== a.choice);
      const probabilities =
        k === "route" && options.length ? { [a.choice]: a.confidence, ...Object.fromEntries(options.map((o) => [o, (1 - a.confidence) / options.length])) } : { [a.choice]: a.confidence };
      return [k, { choice: a.choice, probabilities, confidence: a.confidence }];
    }),
  );
  return { answers, model: `qwen-fallback:${env.dashscope().extractModel}`, ms: Date.now() - started };
}

/** Jev when a route is configured; when that call fails (no credits, outage, timeout) the Qwen fallback, which the decision records. */
async function answerQuestions(transcript: string, apps: AppCtx[], parsed: ParsedValues, ctx: DecideContext): Promise<DecideAnswers> {
  if (!jevAvailable()) return answerWithQwen(transcript, apps, parsed, ctx);
  return answerWithJev(transcript, apps, parsed, ctx).catch(async (e: Error) => {
    console.warn(`Jev failed, falling back to Qwen: ${failureCode(e)}`);
    const d = await answerWithQwen(transcript, apps, parsed, ctx);
    // The decision is shown in Notifications: it says that Jev failed, never the provider's message (nor is the log).
    return { ...d, model: `${d.model} (Jev unavailable)` };
  });
}

/**
 * EXTRACT for one table: the transcript as it is, the table's fields with their contexts, and `context` (the person's
 * earlier entries there, or the number re-check's note), read by QWEN_MODEL_EXTRACT (the first reading and the re-check
 * alike). Splits the entry into one row per thing it records and fills every field of each; select fields are included
 * so items in one sentence can differ. Throws InvalidModelOutputError for an answer that failed its schema after the
 * repair turn, and the provider's error otherwise.
 */
async function extractEntries(transcript: string, collection: Pick<ExtractTable, "label" | "description" | "fields">, now: string, locale: TenantLocale, context?: string | null): Promise<ExtractRead> {
  const started = Date.now();
  const req = extractRequest(transcript, collection, now, locale, context);
  const { value, attempts } = await withUsageStep("extract", () => generateValidatedJson<{ entries: Record<string, unknown>[] }>({
    model: extractModel(),
    system: req.system,
    prompt: req.prompt,
    schema: req.schema,
    temperature: 0,
  }), "ingest");
  return { entries: value.entries, ms: Date.now() - started, attempts };
}

/**
 * CHANGE for one entry: only the fields the words ask to change, and with `name` (the field it is called by) whether they
 * ask to rename it (src/lib/ingest/change.ts changeRequest).
 */
async function readChange(transcript: string, table: ExtractTable, values: Record<string, unknown>, said: readonly string[], now: string, locale: TenantLocale, name: string | null = null): Promise<{ changes: Record<string, unknown>; rename?: boolean }> {
  const req = changeRequest(table, values, said, transcript, now, locale, name);
  const { value } = await withUsageStep("change", () => generateValidatedJson<{ changes: Record<string, unknown>; rename?: boolean }>({ model: extractModel(), system: req.system, prompt: req.prompt, schema: req.schema, temperature: 0 }), "ingest");
  return value;
}

/** PICK: the keys of the candidates the words are about (src/lib/ingest/change.ts pickRequest). */
async function pickEntries(transcript: string, candidates: readonly EntryCandidate[]): Promise<{ matches: string[] }> {
  const req = pickRequest(candidates, transcript);
  const { value } = await withUsageStep("pick", () => generateValidatedJson<{ matches: string[] }>({ model: extractModel(), system: req.system, prompt: req.prompt, schema: req.schema, temperature: 0 }), "ingest");
  return value;
}

/**
 * The model calls a capture makes and the field-context writer, in one place so a test can stand in for them
 * (agent/tests/capture-extract.test.ts): DECIDE's answers, EXTRACT's reading, ensureFieldContexts, and whether Money in
 * is the same income as a repeating source (src/lib/money/repeats.ts).
 */
export const captureModels = {
  decide: answerQuestions,
  extract: extractEntries,
  change: readChange,
  pick: pickEntries,
  fieldContexts: (tenantId: string, collectionId: string) => ensureFieldContexts(tenantId, collectionId),
  sameIncome: askSameIncome,
};

/** One capture, end to end, as one LangSmith run in STORELAH-INGEST-DATA-AND-BIN. */
export const runCapture = traced("ingest-capture", observedCapture, { project: "ingest" });

/**
 * runCaptureInner with its outcome logged: one structured line per capture (src/lib/ingest/capture-log.ts), with the
 * stage it reached and its timings, also when the attempt throws (the job retries it).
 */
async function observedCapture(input: CaptureInput): Promise<CaptureResult> {
  const began = Date.now();
  const obs: CaptureObservation = { tenantId: input.tenantId, captureId: input.captureId, kind: input.kind, stage: null, timings: {}, ms: 0, dryRun: input.persist === false };
  const watched: CaptureInput = {
    ...input,
    onStage: (name, ms) => {
      obs.timings[name] = ms;
      input.onStage?.(name, ms);
    },
    onStageStart: (stage, detail) => {
      obs.stage = stage;
      input.onStageStart?.(stage, detail);
    },
  };
  try {
    const result = await runCaptureInner(watched);
    obs.ms = Date.now() - began;
    logCapture(obs, result.capture);
    return result;
  } catch (e) {
    obs.ms = Date.now() - began;
    logCapture(obs, null, e);
    throw e;
  }
}

async function runCaptureInner(input: CaptureInput): Promise<CaptureResult> {
  const cfg = captureConfig();
  const persist = input.persist !== false;
  const timings: Record<string, number> = {};
  const stage = (name: string, ms: number) => {
    timings[name] = ms;
    input.onStage?.(name, ms);
  };
  const total = Date.now();
  if (input.queuedMs != null) stage("queued", input.queuedMs);
  if (input.receiveMs != null) stage("receive", input.receiveMs);
  const onStageStart = input.onStageStart;
  const report = stageReporter(onStageStart ? (s) => onStageStart(s.stage, s.detail) : undefined);
  let transcript = input.text?.trim() ?? "";
  let language: string | undefined;
  let sttInfo:
    | { route: string; model?: string; attempts: number; hedged: boolean; keyterms?: number; failures?: string[] }
    | undefined;
  let sttFailed = false;

  // The tenant's currency, time zone and locale (cached per process; on a cold one it overlaps the schema read).
  const localeRead = tenantLocale(input.tenantId);

  // The table this tenant saved into last: the guess a speculative extraction starts on. Read once per process.
  const recent = lastTable(input.tenantId) ? Promise.resolve(lastTable(input.tenantId)) : loadLastTable(input.tenantId).catch(() => null);

  // Speech-to-text starts at once. With the key-term hint (on unless OPENROUTER_STT_KEYTERMS=false) it carries the
  // tenant's terms (src/lib/ingest/keyterms.ts), cached per process, fresh or stale; only the first capture of a tenant
  // in this process waits for the apps and tables, at most CAPTURE_KEYTERMS_WAIT_MS, then starts with what it has.
  // Hedged and bounded (asr.ts): at most 3 paid requests per attempt, ~2.2 s each on a short clip. A clip that came back empty fails the capture below with a plain reason
  // (decision.stt.failures keeps internal codes only; the provider's text stays in the server log and the usage log).
  // Any other failure is thrown, so the job retries the capture with backoff (src/lib/ingest/jobs.ts).
  const fresh = input.kind === "voice" && !input.heard?.trim() ? input.audio : undefined;
  if (input.kind === "voice" && !input.heard?.trim() && !input.audio) throw new Error("voice capture needs audio");
  let t0 = Date.now();
  const startStt = (audio: NonNullable<CaptureInput["audio"]>, terms: string[]) => {
    report("transcribing");
    t0 = Date.now();
    return withUsageStep("asr", () => transcribe(audio.buffer, audio.mimeType, terms), "ingest").catch((e: unknown) => e as Error);
  };
  const hintOn = sttUsesVocabulary();
  let sttTerms: string[] = fresh && hintOn ? (peekKeyterms(input.tenantId, input.appId) ?? []) : [];
  let stt: Promise<Transcription | Error> | null = fresh && (!hintOn || sttTerms.length > 0) ? startStt(fresh, sttTerms) : null;

  // The apps' and tables' names: the speaker's own vocabulary and the tables to file into. Cached per tenant for
  // CAPTURE_SCHEMA_CACHE_MS and dropped by every schema write, so this is ~0 ms on a warm process; on a cold one it
  // overlaps speech-to-text.
  const lc = Date.now();
  // Every table of the tenant's (recording inside an app only biases where the entry goes: captureScopes below).
  const listing = listCollectionsCached(input.tenantId);
  if (fresh && !stt) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The tenant's profile is read alongside (it names a money field's currency when the field stores none).
    const early = await Promise.race([
      Promise.all([listing, localeRead]).then(
        ([r, loc]) => ({ collections: captureScopes(r.collections, input.appId)[0], loc }),
        () => null,
      ),
      new Promise<null>((ok) => (timer = setTimeout(() => ok(null), keytermWaitMs()))),
    ]);
    clearTimeout(timer);
    sttTerms = early ? termsFromSchema(early.collections, early.loc) : [];
    stt = startStt(fresh, sttTerms);
  }
  const { collections: all, hit } = await listing.catch(async (e: unknown) => {
    // Speech-to-text is not left running unobserved: its answer is saved on the row first (onTranscript), so the job's
    // retry reuses it instead of paying for it again. The key terms it was sent are stripped here (only this attempt
    // knows them); the leaked app and table names, which need the schema this read failed to give, are stripped when
    // the retry reuses it (clean, below).
    const tr = await stt;
    const text = tr && !(tr instanceof Error) ? stripVocabularyEcho(tr.text, sttTerms, { minRun: 4, ordered: true }) : "";
    if (text) input.onTranscript?.(text, tr && !(tr instanceof Error) ? tr.language : undefined);
    throw e;
  });
  stage("listCollections", Date.now() - lc);
  timings.listCollectionsCached = hit ? 1 : 0;
  // Inside an app: its tables first, then all of them when none fit (below).
  const scopes = captureScopes(all, input.appId);
  let collections = scopes[0];
  // The next capture's hint: the schema's terms now, the person's frequent words read in the background (cached).
  if (hintOn && collections.length > 0) {
    const hinted = collections;
    void localeRead.then((loc) => refreshKeyterms(input.tenantId, input.appId, hinted, (tables) => loadRecentTexts(input.tenantId, tables), Date.now, loc));
  }

  // Context from the person's own data, read while speech-to-text runs: the newest rows of every table (memory.ts) and
  // the tenant's calibration curve (calibration.ts, cached in process). Neither is on the critical path; the similar-
  // entry lookup needs the transcript and starts once it is known (below).
  const rowsPerTable = (n: number) => (n <= 8 ? 2 : n <= 20 ? 1 : 0);
  const recentP: Promise<RecentRows> = cfg.memory ? recentRows(input.tenantId, collections.map((c) => c.id), rowsPerTable(collections.length)) : Promise.resolve(new Map());
  const calibrationP = tenantCalibration(input.tenantId, cfg);
  // The person's habits: how they said past entries and the words their records hold (memory.ts, cached in process).
  const habitsP = tenantHabits(input.tenantId, cfg);

  // The audio is stored in parallel with transcription; the capture row waits for it (storage timing = upload time
  // when the pipeline uploads, else the time spent waiting for the caller's upload).
  let mediaKey: string | null = input.audio?.mediaKey ?? null;
  let storageError: string | undefined;
  const storing: Promise<void> | null = (() => {
    const audio = input.audio;
    if (!audio || !persist) return null;
    const began = Date.now();
    const pending = audio.upload ? putObject(audio.mediaKey, audio.buffer, audio.mimeType) : audio.uploaded;
    if (!pending) return null;
    return Promise.resolve(pending).then(
      () => {
        if (audio.upload) stage("storage", Date.now() - began);
      },
      (e: Error) => {
        console.warn(`capture audio not stored (${audio.mediaKey}): ${e.message}`);
        // Stored with the decision, which Notifications shows: a plain reason; the storage error itself only in the log above.
        storageError = "The recording could not be stored.";
        // The caller's upload is retried by the caller under the same key (see CaptureInput.audio.uploaded).
        if (audio.upload) mediaKey = null;
      },
    );
  })();
  const stored = async () => {
    if (!storing) return;
    const w = Date.now();
    await storing;
    if (!input.audio?.upload) stage("storage", Date.now() - w);
  };

  // What speech-to-text heard, as it was, without a leaked list that the ASR returned as if it had been said
  // (vocab-echo.ts): the app and table names (≥ 3 in a row, any order), or those names and the select labels sent as
  // key terms (≥ 4 in a row in any order, written as a list, or ≥ 3 that are the whole transcript). Currency names, units and the person's
  // frequent words are not in that list (a price said before a list of things keeps its currency word): they are cut
  // only as the hint replayed in order (below). Nothing else is rewritten: EXTRACT reads the words as heard.
  // Idempotent: a retry that reuses an earlier attempt's transcript runs it again, so one saved before the schema could
  // be read is cleaned the same way.
  const names = vocabularyNames(collections);
  const labels = [...names, ...selectLabels(collections)];
  // What else the hint holds of the schema (currency names, units): left alone once a list was cut, it was the hint too.
  const echoTail = input.kind === "voice" ? termsFromSchema(collections, await localeRead) : [];
  const clean = (text: string) => {
    const out = stripVocabularyEcho(stripVocabularyEcho(text, names), labels, { minRun: 4, whole: 3, listed: true, leftover: echoTail });
    if (out !== text) console.warn(`[capture] ASR returned its vocabulary hint; ${out ? "stripped it" : "nothing else was heard"}`);
    return out;
  };

  if (input.kind === "voice" && input.heard?.trim()) {
    // A retry: the transcript of the earlier attempt is reused (no paid request, and no transcribe timing, which would
    // drag the speech-to-text latency figures toward 0).
    transcript = clean(input.heard.trim());
    input.onTranscript?.(transcript);
    sttInfo = { route: "reused", attempts: 0, hedged: false };
  } else if (fresh) {
    stt ??= startStt(fresh, sttTerms);
    const tr = await stt;
    // The whole wait, from the first request to the winning answer (hedge and retries included).
    stage("transcribe", Date.now() - t0);
    if (tr instanceof Error) {
      // A rate-limit burst, an outage, timeouts or a missing key: the job retries with backoff from the stored audio.
      if (!(tr instanceof SttFailedError && tr.unheard)) {
        warnStage("transcribe", { tenantId: input.tenantId, captureId: input.captureId }, { reason: failureCode(tr), ms: timings.transcribe });
        throw tr;
      }
      warnStage("transcribe", { tenantId: input.tenantId, captureId: input.captureId }, { reason: "unheard", failures: tr.failures, attempts: tr.attempts, ms: timings.transcribe });
      sttFailed = true;
      sttInfo = { route: "openrouter", attempts: tr.attempts, hedged: tr.hedged, failures: tr.failures };
    } else {
      // The ASR sometimes returns its own vocabulary hint as the transcript (on noise or a near-silent clip): the key
      // terms replayed from their head in the order they were sent (first, while the head is still whole), then the
      // app and table names in any order (clean); a transcript that was nothing else becomes "Nothing was heard." below. The
      // person's own items (the key terms' tail) are never cut as an echo.
      const ordered = stripVocabularyEcho(tr.text, sttTerms, { minRun: 4, ordered: true });
      if (ordered !== tr.text) console.warn(`[capture] ASR returned its vocabulary hint; ${ordered ? "stripped it" : "nothing else was heard"}`);
      transcript = clean(ordered);
      language = tr.language;
      input.onTranscript?.(transcript, language);
      sttInfo = {
        route: tr.route,
        model: tr.model,
        attempts: tr.attempts,
        hedged: tr.hedged,
        keyterms: tr.keyterms,
      };
    }
  }

  const draft: Draft = { input, persist, stored, timings, total, media: () => mediaKey, report, routed: null };
  // collectionId: null unless the outcome names its table, so a table an earlier attempt routed to (kept on the row for
  // the job's give-up) never sticks to an outcome without one.
  const base = () => ({ tenantId: input.tenantId, kind: input.kind, mediaKey, transcript, collectionId: null });

  if (sttFailed) return { capture: await finish(draft, { ...base(), status: "failed", decision: { stt: sttInfo }, error: STT_FAILED_MESSAGE }) };
  if (!transcript) return { capture: await finish(draft, { ...base(), status: "failed", ...(sttInfo ? { decision: { stt: sttInfo } } : {}), error: "Nothing was heard." }) };
  // A preview's "Change by voice": the entry is known, so nothing is routed or added (changeEntry).
  if (input.recordId) return changeEntry({ input, draft, transcript, all, base, decision: { ...(sttInfo ? { stt: sttInfo } : {}), ...(language ? { language } : {}) } }, input.recordId);
  if (collections.length === 0) return { capture: await finish(draft, { ...base(), status: "failed", error: "No app to save into yet." }) };

  // MEMORY: the person's past entries that read like this one (pg_trgm), awaited with the rows above for at most
  // CAPTURE_MEMORY_BUDGET_MS so it never costs a capture more than that; a slower read is dropped for this capture.
  const m0 = Date.now();
  const similarP: Promise<PastEntry[]> = cfg.memory ? similarEntries(input.tenantId, transcript) : Promise.resolve([]);
  const deadline = m0 + cfg.memoryBudgetMs;
  const similar = await within(similarP, deadline - Date.now(), []);
  const recentRowsByTable = await within(recentP, deadline - Date.now(), new Map() as RecentRows);
  stage("memory", Date.now() - m0);
  const memoryCtx: DecideContext = { similar, recent: recentRowsByTable };
  const contextFor = (col: CollectionCtx) => extractContext(col, similar, recentRowsByTable);
  /** The person's own rows of a table the memory read: its newest rows and those of the similar past entries. */
  const ownRows = (col: CollectionCtx) => [...(recentRowsByTable.get(col.id) ?? []), ...similar.filter((e) => e.collectionId === col.id).flatMap((e) => e.values)];

  // PARSE: deterministic, well under a millisecond, read-only. Its candidates feed the routing scores and gates
  // (fill-ability, habits, the subject gate) and the number check; no value it reads is saved.
  const locale = await localeRead;
  const p0 = Date.now();
  const clock = clockAt(ENTRY_TZ, input.recordedAt);
  const parseCtx = { ...clock, timeZone: ENTRY_TZ, currency: locale.currency, locale: locale.locale };
  // "the blue one" names a thing, it does not count one; "20 US dollars" is money in that currency, whatever the
  // tenant's own currency is (plan.ts withoutProformOnes, said-currency.ts).
  const values = withoutProformOnes(transcript, parseValues(transcript, parseCtx));
  const said = saidCurrency(transcript, values, locale.locale, locale.currency);
  const parsed = attachCurrency(values, said);
  const span = cleanTextSpan(transcript, parsed);
  let apps = groupByApp(collections);
  stage("parse", Date.now() - p0);

  // EXTRACT for one table: its fields with a context for every one (ensureFieldContexts only when one is blank, waited
  // for at most FIELD_CONTEXT_WAIT_MS, past which a blank one reads as its label), the transcript as it is, and the
  // person's earlier entries there; `note` is the number re-check's.
  const readTable = async (col: CollectionCtx, note?: string) => {
    const table = await withContexts(col, (id) => captureModels.fieldContexts(input.tenantId, id), FIELD_CONTEXT_WAIT_MS);
    return captureModels.extract(transcript, table, clock.now, locale, [contextFor(col), note].filter(Boolean).join("\n\n") || null);
  };

  // Speculative extraction: EXTRACT starts now on the most likely table (the only one, which is the app's own when the
  // entry was recorded in an app with one table, else the one this tenant saved into last, else the table of the most
  // similar past entry, else the table whose fields take the most of what was said), so it always overlaps the
  // decision. A different decision discards it (its cost is logged; its latency is not on the critical path) and
  // EXTRACT reads the winner.
  const r0 = Date.now();
  const lastId = collections.length === 1 ? collections[0].id : await recent;
  stage("recent", Date.now() - r0);
  const guess =
    collections.find((c) => c.id === lastId) ?? collections.find((c) => c.id === similar[0]?.collectionId) ?? bestFilled(collections, parsed, span);
  const speculative: Speculation<CollectionCtx> | null = speculate(guess, (col) => readTable(col));

  // DECIDE ("understanding"): the one Jev request answers the table and the labels together, with the tables' cards
  // and the person's memory as context; its route distribution is then fused with fill-ability and memory and the
  // winner's confidence calibrated (resolve). Jev when a route is configured; if that call fails (no credits, outage,
  // timeout) the capture still completes on the Qwen fallback and the decision records why.
  report("understanding");
  // Loading since the schema arrived (cached per tenant after that); a read that failed or is still running when the
  // memory budget is spent means raw confidence for this capture.
  const calibrationTable = await within(calibrationP, Math.max(0, deadline - Date.now()), null);
  // Habits: where the person's entries said in this shape went, and which tables' records share its words (also shown
  // to the decision model). A read still running when the memory budget is spent is skipped for this capture.
  const habitSource = await within(habitsP, Math.max(0, deadline - Date.now()), null);
  const self = (id: string) => id;
  const affinity = habitSource ? affinityShares(subjectWords(span), habitSource.texts, self) : { shares: {}, related: [] };
  // Habits say what a bare number means for this person (a price, a count): read only when one was said. A number said
  // with its currency or unit already says what it is, and its habit would only pull towards the busiest table.
  const bare = parsed.candidates.some((c) => c.role === "number");
  const shape = shapeOf(parsed, span);
  const shaped = habitSource && bare ? pastShapes(habitSource, parseCtx) : [];
  const habit = habitShares(shape, shaped, self);
  memoryCtx.related = affinity.related;
  memoryCtx.habits = habitExamples(shape, shaped);
  const evidence: Evidence = {
    transcript,
    parsed,
    // Past entries count for what they share with this one's subject, not for its numbers and currency words.
    similar: subjectWeighted(similar, subjectWords(span)),
    calibration: calibrationTable,
    habit,
    affinity: affinity.shares,
    currency: said ? { code: said.code, tenant: locale.currency } : null,
  };
  const decide = (among: AppCtx[]) =>
    withUsageStep("decide", async () => {
      const a = await captureModels.decide(transcript, among, parsed, memoryCtx);
      return resolve(a.answers, among, a.model, a.ms, evidence);
    }, "ingest");
  // Routed, held or none from the fused scores and the calibrated confidence (plan.ts routeOutcome).
  const outcomeOf = (d: Decision) => routeOutcome({ target: !!d.target, targetConfidence: d.targetConfidence, best: d.scores[0]?.p ?? 0 }, parsed, cfg, transcript);
  let decision = await decide(apps);
  let decideMs = decision.ms;
  // Recorded inside an app, but none of its tables fit (it would fail): asked again among all of the person's tables,
  // so an entry said on the wrong app goes to the table it fits instead of failing as matching none of their apps.
  // Not for what gives nothing to record: no table would take it.
  const widened = scopes.length > 1 && outcomeOf(decision) === "none" && !nothingToRecord(transcript, parsed);
  if (widened) {
    collections = scopes[1];
    apps = groupByApp(collections);
    // The other tables' newest rows join the memory context, within the same budget as the first read.
    const seen = new Set(scopes[0].map((c) => c.id));
    const others = collections.filter((c) => !seen.has(c.id)).map((c) => c.id);
    if (cfg.memory && others.length > 0) {
      const m1 = Date.now();
      const more = await within(recentRows(input.tenantId, others, rowsPerTable(collections.length)), cfg.memoryBudgetMs, new Map() as RecentRows);
      for (const [id, rows] of more) recentRowsByTable.set(id, rows);
      timings.memoryWidened = Date.now() - m1;
    }
    decision = await decide(apps);
    decideMs += decision.ms;
    timings.decideWidened = 1;
  }
  stage("decide", decideMs);
  const decided = Date.now();
  // Stored with the capture: the chosen path and every distribution Jev returned (each sums to ~1).
  const decisionJson: Record<string, unknown> = {
    model: decision.model,
    language,
    stt: sttInfo,
    locale: { currency: locale.currency, timeZone: locale.timeZone, locale: locale.locale, ...(locale.seen ? {} : { default: true }) },
    app: decision.app ? { id: decision.app.id, name: decision.app.name } : null,
    appProbabilities: decision.appProbabilities,
    appConfidence: decision.appConfidence,
    target: decision.target ? { collectionId: decision.target.id, key: decision.target.key, label: decision.target.label } : null,
    targetProbabilities: decision.targetProbabilities,
    tableConfidence: decision.tableConfidence,
    targetConfidence: decision.targetConfidence,
    rawConfidence: decision.rawConfidence,
    calibration: decision.calibration,
    route: decision.route,
    ...(similar.length
      ? { memory: similar.map((e) => ({ transcript: e.transcript.slice(0, 80), collectionId: e.collectionId, similarity: Math.round(e.similarity * 100) / 100, strong: e.strong })) }
      : {}),
    labels: decision.labels,
    answers: decision.answers,
    parsed: parsed.candidates.map(({ role, value, text, unit }) => ({ role, value, text, ...(unit ? { unit } : {}) })),
    ...(said ? { currency: said.code } : {}),
    ...(storageError ? { storageError } : {}),
    ...(widened ? { widenedFrom: input.appId } : {}),
  };

  // A held entry from here on: filed in its closest table (filing), its values read by EXTRACT (extracting) for the
  // question. A confident one is "routed" instead (below).
  const filing = (col: CollectionCtx) => report("filing", { table: col.label, app: col.app.name });

  /**
   * EXTRACT's reading for one table: the speculative one when it ran on that table, else a fresh one, checked for its
   * numbers and asked once more when they look wrong (read-entry.ts readEntry). A provider error is thrown (the job
   * retries the capture); an unusable answer comes back as no reading.
   */
  const rowsFor = async (col: CollectionCtx) => {
    const e0 = Date.now();
    report("extracting");
    const { first, path, discarded, retried } = await readOnWinner(col, speculative, (c) => readTable(c));
    const direction = tableDirection(col);
    const reading = await readEntry(
      first,
      (rows) => numberCheck(transcript, parsed, col.fields, rows, direction),
      (note) => readTable(col, note),
    );
    if (!reading.read) console.warn(`[capture] EXTRACT's answer was unusable after its repair turn (${path})`);
    const ms = reading.read ? reading.ms : Date.now() - e0;
    return { reading, path, discarded, retried, ms };
  };
  /** The rows as they are stored: EXTRACT's own, without the empty ones, dated now where a date field says so, validated. */
  const storable = (col: CollectionCtx, reading: EntryReading) =>
    reading.read ? reading.rows.map(compact).filter((r) => !isBlankRecord(r)).map((r) => lenient(col.fields, withDefaults(col.fields, r, clock))).filter(usable) : [];
  const extractionOf = (reading: EntryReading) => (reading.read ? { entries: reading.extracted.entries } : { unread: true });
  const timed = (out: Awaited<ReturnType<typeof rowsFor>>) => {
    stage("extract", out.ms);
    // The extraction's share of the critical path: from the decision to the rows (≈0 when speculation finished first).
    timings.extractWait = Date.now() - decided;
    timings.extractLlm = 1;
    if (out.path === "llm-speculative") timings.extractOverlapped = 1;
    if (out.discarded) timings.extractDiscarded = 1;
    if (out.retried) timings.extractRetried = 1;
    timings.extractAttempts = out.reading.read ? out.reading.attempts : 0;
    if (out.reading.read && out.reading.numbers) {
      timings.extractRecheck = 1;
      timings.extractRecheckMs = out.reading.recheckMs;
    }
  };

  // A change to something already saved (round 76; founder, 1 Dec): nothing is added. The entry is found among the
  // person's recent ones (findEntry: the tables DECIDE ranked first and the entries sharing the words, PICK choosing,
  // the newest of several), then CHANGE changes its values as a preview's mic does (changeEntry). Values only: done and
  // delete are refused in words. Nothing found: refused in words, nothing written.
  if (decision.editIntent >= cfg.editRefuseAt) {
    // An AI client's log_entry still only adds (it has update_entry), and so does a client that can't show a change
    // with its Undo (the web dock, an older phone build): refused in words, nothing written, as before.
    if (input.source || !input.mayChange) {
      decisionJson.editRefused = { p: Math.round(decision.editIntent * 100) / 100 };
      return { capture: await finish(draft, { ...base(), status: "failed", decision: decisionJson, confidence: decision.targetConfidence, error: EDIT_REFUSED }) };
    }
    decisionJson.changeIntent = { p: Math.round(decision.editIntent * 100) / 100 };
    const found = await findEntry(input.tenantId, transcript, all, decision.scores.slice(0, 2).map((x) => apps.flatMap((a) => a.tables).find((tb) => tb.key === x.tableKey)?.col.id).filter((id): id is string => !!id), span);
    if (!found) return { capture: await finish(draft, { ...base(), status: "failed", decision: { ...decisionJson, changeRefused: { reason: "notFound" } }, confidence: decision.targetConfidence, error: CHANGE_REFUSED.notFound }) };
    return changeEntry({ input, draft, transcript, all, base, decision: decisionJson }, found.id, found);
  }

  // Held for confirmation (the record button opens a drawer to settle it by voice): "none of these" won but it is
  // probably an entry anyway, or a table won without enough calibrated confidence (under CAPTURE_AUTOSAVE_THRESHOLD).
  const scores = decision.scores;
  const best = scores[0];
  // An entry that names nothing ("three", "the blue one") is never saved without a question, however sure the table
  // is: it is held there for the person to say what it was (plan.ts subjectGate). Naming only the place it goes counts
  // as naming nothing, unless the person's own rows there hold that word as an entry's name.
  const routedOutcome = outcomeOf(decision);
  const noSubject = routedOutcome === "routed" && decision.target ? subjectGate(decision.target.fields, span, parsed, [], [decision.target.app.name, decision.target.label], ownRows(decision.target)) : null;
  // One word the person's data has never seen and a bare number ("<name> 300"): what the number is depends on what the
  // word is, so it is saved only when the decision model itself was sure and the person's habits do not point to another
  // table for entries said this way (plan.ts thinEntry, habitDisagrees).
  const winnerKey = Object.keys(decision.route.fused)[0];
  const winnerJev = decision.target ? (decision.route.jev[winnerKey] ?? 0) : 0;
  const thin =
    routedOutcome === "routed" &&
    !noSubject &&
    thinEntry(parsed, span, { affinity: affinity.shares, similar }) &&
    (winnerJev < cfg.thinSure || habitDisagrees(decision.route.habit, winnerKey));
  // A question with no value in it is held in the table that won, never saved without asking (plan.ts asksWithoutValue).
  const asked = routedOutcome === "held" && !!decision.target && asksWithoutValue(transcript, parsed);
  // Money the entry's grammar says goes one way ("<someone> owes me") is never auto-saved into a table whose schema says
  // its money goes the other way (direction.ts): held there for the person to confirm or move.
  const wrongWay =
    routedOutcome === "routed" && !noSubject && !thin && !!decision.target && againstDirection(entryDirection(transcript), tableDirection(decision.target));
  // Only the name of its app or table and no value ("To-dos", "Money"): nothing to record, failed like an entry that
  // names nothing, however sure the table (plan.ts onlyNamesPlace). Not saved, not held.
  const placeOnly =
    routedOutcome !== "none" && !!decision.target && onlyNamesPlace(decision.target.fields, span, parsed, [decision.target.app.name, decision.target.label], ownRows(decision.target));
  if (placeOnly) decisionJson.onlyPlace = true;
  const outcome = placeOnly ? "none" : noSubject || thin || wrongWay ? "held" : routedOutcome;
  const unsure = outcome === "held" && !!decision.target;
  if (outcome !== "routed" || !decision.target) {
    if (outcome === "held") {
      const tableOf = (key: string) => apps.flatMap((a) => a.tables).find((x) => x.key === key)!.col;
      const top = scores.slice(0, 2).filter((s) => s.p > 0);
      const target = tableOf(top[0].tableKey);
      filing(target);
      const first = await rowsFor(target);
      timed(first);
      const rows = storable(target, first.reading);
      // The second table is read by EXTRACT only when the person confirms it (confirmCapture).
      const suggestions: CaptureSuggestion[] = top.map((s, i) => {
        const col = tableOf(s.tableKey);
        return { collectionId: col.id, key: col.key, label: col.label, appId: col.app.id, appName: col.app.name, appSlug: col.app.slug, probability: s.p, entries: i === 0 ? rows : [] };
      });
      // "None of these" won and nothing the entry said fits the closest table either (its rows hold only what the table
      // fills in itself, such as today's date): there is nothing to confirm, so it is not an entry. A table that won,
      // under the gate or gated (names nothing, too thin), keeps the entry for the person to settle.
      if (!decision.target && first.reading.read && !rows.some((r) => saysSomething(target.fields, r))) {
        decisionJson.nothingToSave = { collectionId: target.id, extractPath: first.path };
        // Words that fit none of the person's apps: the phone asks where they go (held-reason.ts `no_place`).
        decisionJson.noPlace = true;
        return { capture: await finish(draft, { ...base(), status: "failed", decision: decisionJson, confidence: decision.targetConfidence, error: NO_PLACE_ERROR }) };
      }
      decisionJson.suggestions = suggestions;
      decisionJson.extractPath = first.path;
      decisionJson.rescued = {
        best: best.p,
        looksLikeEntry: parsed.looksLikeIngest,
        extractPath: first.path,
        ...(first.reading.read && first.reading.numbers ? { numberCheck: first.reading.numbers } : {}),
        ...(unsure && !noSubject && !thin && !asked && !wrongWay ? { lowConfidence: decision.targetConfidence } : {}),
        ...(wrongWay ? { directionMismatch: true } : {}),
        ...(asked ? { asksWithoutValue: true } : {}),
        ...(noSubject ? { noSubject: true } : {}),
        ...(thin ? { thinEntry: true } : {}),
      };
      const held = {
        ...base(),
        status: "needs_confirmation" as const,
        decision: decisionJson,
        extraction: extractionOf(first.reading),
        entries: rows,
        confidence: best.p,
        collectionId: target.id,
        error: `Not sure where this goes: ${target.label} looks closest (${Math.round(best.p * 100)}%). Check it and save, or pick another table.`,
      };
      // EXTRACT could not read it (a model failure): a table that won holds it there with every field empty, the place
      // still offered to change; when "none of these" won the question stays which table it goes in, with nothing
      // filled in. A valid answer with nothing usable in it keeps this hold and its reason.
      const capture = await finish(draft, first.reading.read || !decision.target ? held : { ...held, ...unreadHold(decisionJson) });
      return { capture, collection: ctxOf(target) };
    }
    // Words that fit none of the person's apps (`no_place`: the phone asks where they go), unless they only named an app
    // (ONLY_PLACE_ERROR) or give nothing to record at all ("uh", chit-chat: plan.ts nothingToRecord).
    if (!placeOnly && !nothingToRecord(transcript, parsed) && !asksWithoutValue(transcript, parsed)) decisionJson.noPlace = true;
    return {
      capture: await finish(draft, {
        ...base(),
        status: "failed",
        decision: decisionJson,
        confidence: decision.targetConfidence,
        error: placeOnly ? ONLY_PLACE_ERROR : NO_PLACE_ERROR,
      }),
    };
  }

  // Routed: a table won with confidence, so the entry belongs there whatever happens next (the job writes
  // collection_id with this step) while EXTRACT's reading is awaited and saved. The card says saved only once it is; from
  // here on an entry EXTRACT cannot read is held in this table with every field empty instead of dropped.
  const target = decision.target;
  draft.routed = target;
  if (input.requestStartedAt != null) stage("toRouted", Date.now() - input.requestStartedAt);
  report("routed", { table: target.label, app: target.app.name, appSlug: target.app.slug, collectionId: target.id });
  const out = await rowsFor(target);
  timed(out);
  decisionJson.extractPath = out.path;
  // The model's numbers were asked for again (verify.ts); held below when the second reading looked wrong too.
  if (out.reading.read && out.reading.numbers) decisionJson.numberCheck = out.reading.numbers;
  const extraction = extractionOf(out.reading);

  // No confirmation step: EXTRACT's rows are saved as it returned them. A value that fails its field's type is dropped
  // (the row keeps its other values); a row with nothing left is skipped. None left: held in this table, never a
  // guessed row. EXTRACT failed (an answer still unusable after its repair turn): every field empty, "Couldn't read
  // this one" (unreadHold). EXTRACT answered with nothing usable in it: held for its details, as it said them.
  const entries = storable(target, out.reading);
  if (entries.length === 0) {
    const kept = { ...base(), extraction, confidence: decision.targetConfidence, collectionId: target.id };
    if (!out.reading.read) return { capture: await finish(draft, { ...kept, ...unreadHold(decisionJson) }), collection: ctxOf(target) };
    const said = out.reading.rows.map(compact).some((r) => !isBlankRecord(r));
    const why = said ? unfilled(decisionJson, "no_usable_values", "No usable values were found in the entry.") : unfilled(decisionJson, "nothing_found", "Nothing to save was found in that entry.");
    return { capture: await finish(draft, { ...kept, ...why, entries: [] }), collection: ctxOf(target) };
  }
  const usedLabels = Object.keys(decision.labels).filter((k) => entries.some((e) => e[k] === decision.labels[k].value));
  const confidence = Math.min(decision.targetConfidence, ...usedLabels.map((k) => decision.labels[k].confidence));

  // The model's numbers looked wrong on both readings (verify.ts): kept as it read them, held for the person to check
  // instead of saved.
  if (out.reading.read && out.reading.numbers?.held) {
    const capture = await finish(draft, { ...base(), status: "needs_confirmation", decision: decisionJson, extraction, entries, confidence, collectionId: target.id, error: CHECK_AMOUNTS });
    return { capture, collection: ctxOf(target) };
  }

  // Money in that is a source the app adds by itself, in a pay month it comes in ("Salary masuk" or "gaji masuk" on top
  // of the salary): held to ask whether to add this one too, as it was read (src/lib/money/repeats.ts). May make one small
  // model call per row; no transaction is open here.
  const repeats = await repeatsAlready(input.tenantId, target.id, entries, clock.today, captureModels.sameIncome, input.captureId);
  if (repeats) {
    const capture = await finish(draft, {
      ...base(),
      status: "needs_confirmation",
      decision: { ...decisionJson, repeatsAlready: repeats },
      extraction,
      entries,
      confidence,
      collectionId: target.id,
      error: repeatsQuestion(repeats),
    });
    return { capture, collection: ctxOf(target) };
  }

  const capture = await finish(draft, { ...base(), status: "saved", decision: decisionJson, extraction, entries, confidence, collectionId: target.id }, entries);
  return { capture, collection: ctxOf(target) };
}

/**
 * A routed entry whose values could not be filled in: held in its table (needs_confirmation, collection_id kept) with
 * `decision.unfilled`, so Notifications lists it as "Add details" and its card asks for them (src/lib/held-reason.ts).
 */
function unfilled(decision: Record<string, unknown>, why: Unfilled, detail: string) {
  return { status: "needs_confirmation" as const, decision: { ...decision, unfilled: why }, error: `${UNFILLED_PREFIX} ${detail}` };
}

/** What changeEntry needs of the capture it runs in: its input, its draft, what was said, every table, its row's base. */
type ChangeCtx = {
  input: CaptureInput;
  draft: Draft;
  transcript: string;
  all: CollectionCtx[];
  base: () => { tenantId: string; kind: CaptureInput["kind"]; mediaKey: string | null; transcript: string; collectionId: null };
  decision: Record<string, unknown>;
};

/** An entry as the change path reads it. */
type EntryRow = { id: string; collectionId: string; data: Record<string, unknown>; source: string; createdAt: Date };

/**
 * Changes one entry's values by voice (round 76; founder, 1 Dec): a preview's "Change by voice" (the capture carries
 * the entry) or the dock mic hearing a change (findEntry found it). CHANGE reads only the fields to change from the
 * words, given the entry's values and what was said about it in the last CHANGE_HISTORY_DAYS (its own captures:
 * context, never values). Values only (src/lib/ingest/change.ts changeable): a change that asks for nothing they hold
 * (done, delete, a move) is refused in words. A new number the words never said is held back, never rewritten. The
 * write goes through changeRecord as "speech", so an app's own row is refused by the write policy. A locked table's
 * row (Expenses' commitments, the plan) is never changed here: the capture ends `change_locked` with the values it
 * would have, and the phone opens that number's own Change step with them filled in.
 *
 * The capture ends `saved` with `decision.changed` (before and after, the changed fields only) and `record_id`, and no
 * collection_id or record_ids: memory, habits, calibration, the last-table guess and the double-tap check read only
 * captures with a table, so a change never teaches them that its words were an entry. Undo is the phone's PATCH of
 * `before`.
 */
async function changeEntry(c: ChangeCtx, recordId: string, known?: EntryRow): Promise<CaptureResult> {
  const { input, draft, transcript } = c;
  if (!known) draft.report("understanding");
  // The entry's app owns the capture once it is known (app_id), so deleting that app takes the capture, its words and
  // its values before and after with it (apps.ts deleteApp: a capture with no table is its app_id's).
  const owner: { appId?: string } = {};
  const end = async (fields: Partial<typeof t.captures.$inferInsert>, change?: InTxChange) => ({
    capture: await finish(draft, { ...c.base(), recordId, ...(owner.appId ? { appId: owner.appId } : {}), ...fields } as Omit<typeof t.captures.$inferInsert, "timings">, undefined, change),
  });
  const refused = (reason: ChangeRefusal, extra: Record<string, unknown> = {}) => ({
    status: "failed" as const,
    decision: { ...c.decision, ...extra, changeRefused: { reason } },
    error: CHANGE_REFUSED[reason],
    confidence: 0,
  });
  const refuse = (reason: ChangeRefusal, extra: Record<string, unknown> = {}) => end(refused(reason, extra));
  const read = await withTenant(input.tenantId, async (tx) => {
    const [row] = known
      ? [known]
      : await tx
          .select({ id: t.records.id, collectionId: t.records.collectionId, data: t.records.data, source: t.records.source, createdAt: t.records.createdAt })
          .from(t.records)
          .where(and(eq(t.records.tenantId, input.tenantId), eq(t.records.id, recordId)))
          .limit(1);
    if (!row) return null;
    // What was said about this entry lately: the capture that saved it and earlier changes to it, oldest first.
    const said = await tx
      .select({ transcript: t.captures.transcript })
      .from(t.captures)
      .where(
        and(
          eq(t.captures.tenantId, input.tenantId),
          or(sql`${recordId}::uuid = any(${t.captures.recordIds})`, eq(t.captures.recordId, recordId)),
          gt(t.captures.createdAt, sql`now() - make_interval(days => ${CHANGE_HISTORY_DAYS})`),
          ...(input.captureId ? [ne(t.captures.id, input.captureId)] : []),
        ),
      )
      .orderBy(desc(t.captures.createdAt))
      .limit(CHANGE_HISTORY_MAX);
    // Its app's cards: the fields that say it is done (doneKeys) are never changed by voice.
    const app = c.all.find((x) => x.id === row.collectionId)?.app.id;
    const cards = app ? await tx.select({ config: t.components.config }).from(t.components).where(and(eq(t.components.tenantId, input.tenantId), eq(t.components.appId, app))) : [];
    return { row, said: said.map((x) => x.transcript.trim()).filter(Boolean).reverse(), cards };
  });
  const col = read ? c.all.find((x) => x.id === read.row.collectionId) : undefined;
  if (!read || !col) return refuse("gone");
  owner.appId = col.app.id;
  const entry = read.row.data as Record<string, unknown>;
  const where = { table: col.label, app: col.app.name };
  const locale = await tenantLocale(input.tenantId);
  const clock = clockAt(ENTRY_TZ, input.recordedAt);
  const withContext = await withContexts(col, (id) => captureModels.fieldContexts(input.tenantId, id), FIELD_CONTEXT_WAIT_MS);
  // Values only, and never an upgraded Plan's old percent (`keep`): a change of the plan sets its amount (`save`). Never
  // what says it is done either, whatever its type (an Upcoming card's status select, a to-do's done-at).
  const shown = new Set(modelFields(col).map((f) => f.key));
  const done = doneKeys(read.cards, col.app.config, col.key);
  const table = { ...withContext, fields: withContext.fields.filter((f) => changeable(f) && shown.has(f.key) && !done.has(f.key)) };
  const c0 = Date.now();
  // Its name changes only when the words ask to rename it (founder, 6 Dec): words that only point at it never do.
  const name = nameField(col.app.config, col.key);
  const changes = renamedOnly(await captureModels.change(transcript, table, entry, read.said, clock.now, locale, name), name);
  draft.timings.change = Date.now() - c0;
  const parseCtx = { ...clock, timeZone: ENTRY_TZ, currency: locale.currency, locale: locale.locale };
  const parsed = withoutProformOnes(transcript, parseValues(transcript, parseCtx));
  // Found by its words (the dock mic): a number the entry holds already pointed at it, and is no new value.
  const { before, after, unsaid } = changedValues(table.fields, entry, changes, transcript, parsed, !!known);
  const decision = { ...c.decision, changeOf: { recordId, collectionId: col.id, fields: Object.keys(after) } };
  if (Object.keys(after).length === 0) return refuse("valuesOnly", decision);
  if (unsaid.length) return refuse("unsaid", { ...decision, numberCheck: { kinds: ["unsaid"], held: true } });
  const changed: ChangedEntry = { recordId, name: rowName(col.fields, entry), collectionId: col.id, table: col.label, app: col.app.name, appSlug: col.app.slug, before, after, applied: false };
  // A locked table's row: proposed, never written here (the phone opens its Change step, filled in).
  if (col.writePolicy === "locked") return end({ status: "failed", decision: { ...decision, changed }, error: CHANGE_LOCKED });
  draft.report("saving", where);
  // The entry's change and the capture's final row in one transaction (finish's): a failure between them leaves
  // neither, so a retried job finds the entry as it was and reads the same `before` again (the Undo's only copy). A
  // refusal (the write policy, the table's rules) writes nothing and says why in fixed words, never the validator's.
  return end(
    { status: "saved", decision: { ...decision, changed: { ...changed, applied: true } }, confidence: 1 },
    {
      write: async (tx) => {
        const done = await changeRecordIn(tx, input.tenantId, recordId, after, SPEECH.actor);
        if (!done) return refused("gone", decision);
        if (!done.ok) return refused("policy" in done ? "policy" : "invalid", decision);
        // As it was written (validation may store a value its own way).
        const [now] = await tx.select({ data: t.records.data }).from(t.records).where(and(eq(t.records.tenantId, input.tenantId), eq(t.records.id, recordId))).limit(1);
        const stored = (now?.data ?? {}) as Record<string, unknown>;
        const written = Object.fromEntries(Object.keys(after).map((k) => [k, stored[k] ?? after[k]]));
        return { decision: { ...decision, changed: { ...changed, after: written, applied: true } } };
      },
      // The guard refused it in the database (a limit, a negative): rolled back, and said in the same fixed words.
      refused: () => refused("invalid", decision),
    },
  );
}

/**
 * A write finish() makes in its own transaction, before the capture's row: the row's fields it returns go over the
 * given ones (a refusal's, when the write was refused). A guard's refusal thrown there (a limit) rolls both back, and
 * the capture ends with `refused`'s fields instead.
 */
type InTxChange = {
  write: (tx: Tx) => Promise<Partial<typeof t.captures.$inferInsert>>;
  refused: (message: string) => Partial<typeof t.captures.$inferInsert>;
};

/**
 * The entry a change heard by the dock mic is about: among the newest entries (CHANGE_LOOKUP_DAYS) of the tables
 * DECIDE ranked first (`top`) and the entries of any table sharing the words (PICK_MAX of them at most), and the newest
 * PICK_PER_TABLE rows of every locked table whatever their age or words, PICK chooses; only an entry from that list is
 * taken, the newest when several match (founder, 1 Dec). Null when none matches.
 *
 * DECIDE never ranks a locked table (captureScopes: the mic never adds to one), and a commitment or the plan is set
 * once and changed later in other words than it was saved in ("my house payment" for Rent), so neither the ranking nor
 * the words would find it: a change aimed at a locked number is offered its rows, and ends in that number's Change step
 * (changeEntry: `change_locked`). They come after the others, never in their place.
 */
async function findEntry(tenantId: string, transcript: string, all: CollectionCtx[], top: string[], span: string): Promise<EntryRow | null> {
  const words = subjectWords(span).filter((w) => w.length >= 3).slice(0, 6);
  const tables = all.map((x) => x.id);
  if (!tables.length) return null;
  const locked = all.filter((x) => x.writePolicy === "locked").map((x) => x.id);
  const { open, fixed } = await withTenant(tenantId, async (tx) => {
    const cols = { id: t.records.id, collectionId: t.records.collectionId, data: t.records.data, source: t.records.source, createdAt: t.records.createdAt };
    const recent = sql`${t.records.createdAt} > now() - make_interval(days => ${CHANGE_LOOKUP_DAYS})`;
    const newest = top.length
      ? await tx.select(cols).from(t.records).where(and(eq(t.records.tenantId, tenantId), inArray(t.records.collectionId, top), recent)).orderBy(desc(t.records.createdAt)).limit(PICK_PER_TABLE * top.length)
      : [];
    const like = words.map((w) => sql`${t.records.data}::text ilike ${`%${w.replace(/[%_\\]/g, (ch) => `\\${ch}`)}%`}`);
    const said = like.length
      ? await tx
          .select(cols)
          .from(t.records)
          .where(and(eq(t.records.tenantId, tenantId), inArray(t.records.collectionId, tables), locked.length ? or(recent, inArray(t.records.collectionId, locked)) : recent, or(...like)))
          .orderBy(desc(t.records.createdAt))
          .limit(PICK_MAX)
      : [];
    // Each locked table's own newest rows, a table at a time, so one with many rows never crowds out another.
    const fixed: typeof newest = [];
    for (const id of locked)
      fixed.push(...(await tx.select(cols).from(t.records).where(and(eq(t.records.tenantId, tenantId), eq(t.records.collectionId, id))).orderBy(desc(t.records.createdAt)).limit(PICK_PER_TABLE)));
    return { open: [...said, ...newest], fixed };
  });
  const shown = [...new Map(open.map((r) => [r.id, r])).values()].slice(0, PICK_MAX);
  // A locked row the words found is among `shown` already; one that fell past PICK_MAX there comes back here.
  const ids = new Set(shown.map((r) => r.id));
  const candidates = [...shown, ...fixed.filter((r) => !ids.has(r.id))].flatMap((r) => {
    const col = all.find((x) => x.id === r.collectionId);
    return col ? [{ ...r, data: r.data as Record<string, unknown>, table: col.label, app: col.app.name, fields: modelFields(col) }] : [];
  });
  if (!candidates.length) return null;
  const { matches } = await captureModels.pick(transcript, candidates);
  return pickedEntry(candidates, matches ?? []);
}

/** A row without its null and empty values (a value the model left out is stored as null anyway). Nothing is rewritten. */
function compact(row: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(row).filter(([, v]) => v !== null && v !== ""));
}

/** Date fields that default to now are filled when the entry did not say when. */
function withDefaults(fields: t.Field[], row: Record<string, unknown>, clock: Clock): Record<string, unknown> {
  const out = { ...row };
  for (const f of fields) {
    if ((f.type === "date" || f.type === "datetime") && out[f.key] == null && f.options.defaultNow) out[f.key] = f.type === "date" ? clock.today : clock.now;
  }
  return out;
}

/** validateRecord, dropping the values their field rejects instead of the whole row; null when nothing validates. */
function lenient(fields: t.Field[], row: Record<string, unknown>): Record<string, unknown> | null {
  const first = validateRecord(fields, row);
  if (first.ok) return first.value;
  const bad = new Set(first.errors.map((e) => e.replace(/^\/([^ ]*).*/, "$1")).filter(Boolean));
  const trimmed = Object.fromEntries(Object.entries(row).filter(([k]) => !bad.has(k)));
  const second = validateRecord(fields, trimmed);
  return second.ok ? second.value : null;
}

const usable = (row: Record<string, unknown> | null): row is Record<string, unknown> => row !== null && !isBlankRecord(row);

/** Whether a row holds anything the entry said: a value besides a date the table fills in itself (defaultNow). */
function saysSomething(fields: t.Field[], row: Record<string, unknown>): boolean {
  const own = new Set(fields.filter((f) => (f.type === "date" || f.type === "datetime") && f.options.defaultNow).map((f) => f.key));
  return !isBlankRecord(Object.fromEntries(Object.entries(row).filter(([k]) => !own.has(k))));
}

function ctxOf(col: CollectionCtx): NonNullable<CaptureResult["collection"]> {
  return { id: col.id, key: col.key, label: col.label, appSlug: col.app.slug, appName: col.app.name, fields: col.fields };
}

type Draft = {
  input: CaptureInput;
  persist: boolean;
  stored: () => Promise<void>;
  timings: Record<string, number>;
  total: number;
  media: () => string | null;
  report: ReturnType<typeof stageReporter>;
  /** The table the entry was routed to (a confident decision); a failure after that holds it there instead. */
  routed: CollectionCtx | null;
};

/**
 * Writes the outcome: the records (when `records` is given) and the capture row, in one transaction, into the accepted
 * row when `captureId` was given, else a new row. With persist: false nothing is written and the would-be capture is
 * returned with a placeholder id.
 */
async function finish(d: Draft, given: Omit<typeof t.captures.$inferInsert, "timings">, records?: Record<string, unknown>[], change?: InTxChange): Promise<t.Capture> {
  // The capture row never holds a device place (captureRowEntries): only the records do.
  const values = withoutDevicePlaces(given);
  if (records?.length) d.report("saving");
  await d.stored();
  // A final row has no current step (its status says the rest).
  const row = { ...values, stage: null, stageDetail: null, mediaKey: d.media(), timings: { ...d.timings, total: Date.now() - d.total } };
  d.input.onStage?.("total", row.timings.total);
  if (!d.persist) return dryRun(d.input, row);
  let capture: t.Capture;
  try {
    capture = await withTenant(d.input.tenantId, (tx) => writeOutcome(tx, d, values, row, records, change), SPEECH);
  } catch (e) {
    // Settled meanwhile (given up on by a sweep, say): nothing was written (the records rolled back); that outcome stands.
    if (e instanceof NotProcessingError) return e.current;
    // A spoken change the database refused (a guard, a limit): rolled back with the row; the capture says so instead.
    const refusedChange = change ? limitErrorMessage(e) : null;
    if (change && refusedChange) return finish(d, { ...values, ...change.refused(refusedChange) } as typeof values);
    // The table is full (MAX_ROWS_PER_TABLE): nothing is saved, and the capture says why instead of being retried. A
    // routed entry is held in its table (with its rows) so it can be saved once there is room.
    const full = records?.length ? limitErrorMessage(e) : null;
    if (!full) throw e;
    if (d.routed) return finish(d, { ...values, ...unfilled(values.decision ?? {}, "table_full", full) });
    return finish(d, { ...values, status: "failed", error: full });
  }
  if (records?.length && values.collectionId) rememberLastTable(d.input.tenantId, values.collectionId);
  return capture;
}

const isRow = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * A capture row's values with every copy of the rows it keeps (entries, the extraction's entries, the decision's
 * suggestions) taken through captureRowEntries: no device place on the capture row, whichever step built the copy.
 */
function withoutDevicePlaces<V extends Omit<typeof t.captures.$inferInsert, "timings">>(v: V): V {
  const out = { ...v };
  if (v.entries) out.entries = captureRowEntries(v.entries);
  const ex = v.extraction;
  if (ex) {
    out.extraction = {
      ...ex,
      ...(Array.isArray(ex.entries) ? { entries: captureRowEntries(ex.entries as Record<string, unknown>[]) } : {}),
    };
  }
  const suggestions = v.decision?.suggestions;
  if (v.decision && Array.isArray(suggestions)) {
    out.decision = {
      ...v.decision,
      suggestions: suggestions.map((sg: unknown) => (isRow(sg) && Array.isArray(sg.entries) ? { ...sg, entries: captureRowEntries(sg.entries as Record<string, unknown>[]) } : sg)),
    };
  }
  return out;
}

/** finish()'s transaction: the records, then the capture row (the accepted one when `captureId` was given). */
async function writeOutcome(
  tx: Tx,
  d: Draft,
  values: Omit<typeof t.captures.$inferInsert, "timings">,
  outcome: typeof t.captures.$inferInsert,
  records?: Record<string, unknown>[],
  change?: InTxChange,
): Promise<t.Capture> {
  // A spoken change, written first in this same transaction: its outcome (changed, or refused) is the row's.
  let row = change ? { ...outcome, ...(await change.write(tx)) } : outcome;
  // The identical entry accepted again seconds apart (a double tap): settled to the earlier capture (saved, pointing at
  // its records and table) instead of saving the rows twice. A similar entry outside that is saved as its own.
  const twin = records?.length && values.status === "saved" ? await recentResend(tx, d.input.tenantId, values.collectionId!, d.input.kind, values.transcript ?? "", d.input.captureId) : null;
  if (twin) {
    console.info(`[capture] the same entry as capture ${twin.id}, accepted seconds apart; not saved twice`);
    row = { ...row, collectionId: twin.collectionId, entries: captureRowEntries(twin.entries), decision: { ...(values.decision ?? {}), duplicateOf: twin.id } };
  } else if (records?.length) {
    const full = await tableRoomError(tx, d.input.tenantId, values.collectionId!, records.length);
    if (full) throw new TableFullError(full);
  }
  const recordIds = twin
    ? twin.recordIds
    : records?.length
      ? (await writeRecords(tx, { tenantId: d.input.tenantId }, { op: "insert", rows: records.map((data) => ({ collectionId: values.collectionId!, data, source: d.input.source ?? d.input.kind })) })).map((r) => r.id)
      : [];
  if (d.input.captureId) {
    // Only a row still being processed: one given up on or settled meanwhile keeps its outcome, and throwing rolls the
    // records above back (as confirmCapture's guarded update does).
    const [cap] = await tx
      .update(t.captures)
      .set({ ...row, recordIds, updatedAt: sql`now()` })
      .where(and(eq(t.captures.tenantId, d.input.tenantId), eq(t.captures.id, d.input.captureId), eq(t.captures.status, "processing")))
      .returning();
    if (cap) return cap;
    const [current] = await tx.select().from(t.captures).where(and(eq(t.captures.tenantId, d.input.tenantId), eq(t.captures.id, d.input.captureId))).limit(1);
    if (current) throw new NotProcessingError(current);
  }
  const [cap] = await tx.insert(t.captures).values({ ...row, recordIds }).returning();
  return cap;
}

/** finish()'s write found the accepted row no longer "processing"; `current` is that row as it is. */
class NotProcessingError extends Error {
  constructor(readonly current: t.Capture) {
    super(`capture ${current.id} is ${current.status}, not processing`);
  }
}

/** The capture that would have been saved, for persist: false. */
function dryRun(input: CaptureInput, v: typeof t.captures.$inferInsert): t.Capture {
  const now = new Date();
  return {
    id: input.captureId ?? `dry-run-${crypto.randomUUID()}`,
    tenantId: v.tenantId,
    kind: v.kind,
    mediaKey: v.mediaKey ?? null,
    transcript: v.transcript ?? "",
    decision: v.decision ?? {},
    extraction: v.extraction ?? {},
    entries: v.entries ?? [],
    confidence: v.confidence ?? 0,
    status: v.status,
    stage: v.stage ?? null,
    stageDetail: v.stageDetail ?? null,
    collectionId: v.collectionId ?? null,
    recordIds: [],
    error: v.error ?? null,
    timings: v.timings ?? {},
    clientKey: null,
    appId: input.appId ?? null,
    recordId: input.recordId ?? null,
    mayChange: input.mayChange ?? false,
    recordedAt: null,
    userId: null,
    attempts: 0,
    updatedAt: now,
    createdAt: now,
  };
}

/**
 * The same entry sent twice: a capture of the same kind, saved into the same table by the same tenant (one person per
 * tenant), accepted within CAPTURE_DEDUP_WINDOW_MS (10 s) of this one, with the same transcript (src/lib/ingest/values.ts
 * sameEntry). A double tap on Send, say; a retransmit of one entry already shares its client key (POST /api/capture).
 * Measured between the two acceptances, not to now, so a slow transcription does not stretch the window. Anything
 * looser (a near-identical entry, a minute later) is a second entry the person may well mean, and is saved. Read under a
 * per-tenant transaction lock, so two copies processed at once take turns and the second sees the first.
 */
export async function recentResend(tx: Tx, tenantId: string, collectionId: string, kind: CaptureInput["kind"], transcript: string, captureId: string | undefined) {
  const windowMs = captureConfig().dedupWindowMs;
  if (windowMs <= 0 || !transcript.trim()) return null;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`capture-dedup:${tenantId}`}))`);
  // When this capture was accepted (its row's created_at, by the database's clock); now for one without a row.
  const at = captureId ? sql`coalesce((select c.created_at from captures c where c.tenant_id = ${tenantId} and c.id = ${captureId}), now())` : sql`now()`;
  const span = sql`make_interval(secs => ${windowMs / 1000})`;
  const recent = await tx
    .select({ id: t.captures.id, transcript: t.captures.transcript, recordIds: t.captures.recordIds, collectionId: t.captures.collectionId, entries: t.captures.entries })
    .from(t.captures)
    .where(
      and(
        eq(t.captures.tenantId, tenantId),
        eq(t.captures.collectionId, collectionId),
        eq(t.captures.kind, kind),
        inArray(t.captures.status, ["saved", "confirmed"]),
        gt(t.captures.createdAt, sql`${at} - ${span}`),
        lt(t.captures.createdAt, sql`${at} + ${span}`),
        ...(captureId ? [ne(t.captures.id, captureId)] : []),
      ),
    )
    .orderBy(desc(t.captures.createdAt))
    .limit(20);
  return recent.find((r) => r.recordIds.length > 0 && r.collectionId && sameEntry(r.transcript, transcript)) ?? null;
}

/**
 * The newest records of each table with a text field (RECENT_PER_TABLE each), for the key terms' frequent words.
 * Runs in the background (refreshKeyterms), never on a capture's critical path; uses records_collection_occurred.
 */
async function loadRecentTexts(tenantId: string, tables: readonly KeytermTable[]): Promise<KeytermRecord[]> {
  if (tables.length === 0) return [];
  return withTenant(tenantId, async (tx) => {
    const out: KeytermRecord[] = [];
    for (const table of tables) {
      const rows = await tx
        .select({ data: t.records.data })
        .from(t.records)
        .where(and(eq(t.records.tenantId, tenantId), eq(t.records.collectionId, table.id)))
        .orderBy(desc(t.records.occurredAt))
        .limit(RECENT_PER_TABLE);
      for (const r of rows) out.push({ collectionId: table.id, data: r.data });
    }
    return out;
  });
}

/** The table this tenant last saved a capture into, from the database (once per process; then kept in memory). */
async function loadLastTable(tenantId: string): Promise<string | null> {
  const [row] = await withTenant(tenantId, (tx) =>
    tx
      .select({ collectionId: t.captures.collectionId })
      .from(t.captures)
      .where(and(eq(t.captures.tenantId, tenantId), inArray(t.captures.status, ["saved", "confirmed"]), isNotNull(t.captures.collectionId)))
      .orderBy(desc(t.captures.createdAt))
      .limit(1),
  );
  if (row?.collectionId) rememberLastTable(tenantId, row.collectionId);
  return row?.collectionId ?? null;
}

/**
 * The person settled a held capture: its entry is saved into `collectionId` (default: the table it was held under),
 * which can be any of their tables, not only one the pipeline suggested ("Another app…"). Holds from the voice agent
 * settle the same way, including one that never had a table (it asked "Expenses or Workouts?").
 *
 * The rows saved are, in order: `entries` as the person saw and edited them (validated strictly; errors are returned;
 * rows sent that give no value for any of the table's fields are refused as blank), else the rows already built for
 * that table (its suggestion's, or the held rows when it is the table they were built for), else a fresh EXTRACT of the transcript for that table, dated from when it was said and validated leniently as
 * the pipeline does. The capture then reads "confirmed" with its records and table, like any capture saved after a
 * question. The extraction runs outside the transaction; the write re-checks the capture is still held, so a capture
 * settled meanwhile (by the voice agent, or another tab) is not saved twice. A locked table is refused in words before
 * anything is read or written, as speech can't write one.
 */
export async function confirmCapture(
  tenantId: string,
  captureId: string,
  entries: Record<string, unknown>[],
  collectionId?: string,
  /** `placeSet`: the person set, changed or cleared a place before saving; the device's position is never attached. */
  { placeSet = false }: { placeSet?: boolean } = {},
) {
  const read = await withTenant(tenantId, async (tx) => {
    const [cap] = await tx.select().from(t.captures).where(and(eq(t.captures.tenantId, tenantId), eq(t.captures.id, captureId))).limit(1);
    if (!cap || cap.status !== "needs_confirmation") throw new Error(NOT_HELD);
    const targetId = collectionId ?? cap.collectionId;
    if (!targetId) return { cap, col: null };
    // The table must be found here, within the tenant, before anything is inserted: the foreign key ignores RLS, and
    // although records' policy now refuses a row under another tenant's table too (tenantPolicy parents), this
    // says so in words ("That table no longer exists") instead of failing the insert.
    // Read fresh (not the schema cache), so a table deleted or changed a moment ago is seen as it is now.
    const [row] = await tx.select().from(t.collections).where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.id, targetId))).limit(1);
    if (!row) return { cap, col: undefined };
    // A locked table is the app's to write: said in words here, before any model call, not left to the guard.
    const refused = await writeRefusal(tx, tenantId, row.id, SPEECH.actor, "insert", [cap.kind]);
    if (refused) return { cap, col: undefined, refused };
    const fields = await tx.select().from(t.fields).where(and(eq(t.fields.tenantId, tenantId), eq(t.fields.collectionId, row.id))).orderBy(asc(t.fields.position));
    return { cap, col: { ...row, fields } };
  });
  const { cap, col } = read;
  if (col === null) return { ok: false as const, errors: ["Pick an app to save it in"] };
  if ("refused" in read && read.refused) return { ok: false as const, errors: [read.refused] };
  if (!col) return { ok: false as const, errors: ["That table no longer exists"] };

  let rows: Record<string, unknown>[];
  let via: "edited" | "built" | "extracted";
  // Only the table's own values count: a row of unknown keys gives nothing, as an all-blank row does.
  const sent = editedRows(col.fields, entries);
  if (!sent) return { ok: false as const, errors: ["Fill in at least one field."] };
  if (sent.length) {
    const results = sent.map((data) => validateRecord(col.fields, data));
    const errors = results.flatMap((v, n) => (v.ok ? [] : v.errors.map((e) => (sent.length > 1 ? `row ${n + 1}: ${e}` : e))));
    if (errors.length > 0) return { ok: false as const, errors };
    rows = results.map((v) => (v.ok ? v.value : {}));
    via = "edited";
  } else {
    const suggested = ((cap.decision as { suggestions?: CaptureSuggestion[] }).suggestions ?? []).find((sg) => sg.collectionId === col.id)?.entries ?? [];
    // The held table's own rows first (what the held picker showed for it), else the suggestion's copy.
    const held = col.id === cap.collectionId ? (cap.entries ?? []) : [];
    const built = (held.length ? held : suggested).filter((r) => !isBlankRecord(r));
    if (built.length) {
      rows = built.map((r) => lenient(col.fields, r)).filter(usable);
      via = "built";
    } else {
      if (!cap.transcript.trim()) return { ok: false as const, errors: ["Nothing to save"] };
      const locale = await tenantLocale(tenantId);
      const clock = clockAt(ENTRY_TZ, cap.createdAt);
      // The table's fields with a context for every one (ensureFieldContexts only when one is blank), as a capture reads them.
      const table = await withContexts(col, (id) => captureModels.fieldContexts(tenantId, id));
      const extracted = await captureModels.extract(cap.transcript, table, clock.now, locale);
      rows = extracted.entries.map(compact).filter((r) => !isBlankRecord(r)).map((r) => lenient(col.fields, withDefaults(col.fields, r, clock))).filter(usable);
      via = "extracted";
    }
  }
  if (rows.length === 0) return { ok: false as const, errors: [`Nothing in it fits ${col.label}`] };

  const result = await withTenant(tenantId, async (tx) => {
    const full = await tableRoomError(tx, tenantId, col.id, rows.length);
    if (full) return { ok: false as const, errors: [full] };
    const recs = await writeRecords(tx, { tenantId }, { op: "insert", rows: rows.map((data) => ({ collectionId: col.id, data, source: cap.kind })) });
    const recordIds = recs.map((r) => r.id);
    const [done] = await tx
      .update(t.captures)
      // The capture row keeps no device place: it lives in the records only (Notifications reads it from there).
      .set({ status: "confirmed", entries: captureRowEntries(rows), recordIds, collectionId: col.id, error: null, decision: { ...cap.decision, settled: { collectionId: col.id, via }, ...(placeSet ? { placeSet: true } : {}) }, updatedAt: sql`now()` })
      .where(and(eq(t.captures.tenantId, tenantId), eq(t.captures.id, captureId), eq(t.captures.status, "needs_confirmation")))
      .returning({ id: t.captures.id });
    // Settled meanwhile: throwing rolls the records back.
    if (!done) throw new Error(NOT_HELD);
    return { ok: true as const, recordIds, collectionId: col.id, entries: rows, fields: col.fields };
  }, SPEECH);
  if (result.ok) rememberLastTable(tenantId, result.collectionId);
  return result;
}

/** Sets a held capture aside. Only a held one: a capture saved meanwhile (in another tab) keeps its records. */
export async function discardCapture(tenantId: string, captureId: string) {
  const done = await withTenant(tenantId, async (tx) => {
    const [cap] = await tx.select({ entries: t.captures.entries }).from(t.captures).where(and(eq(t.captures.tenantId, tenantId), eq(t.captures.id, captureId))).limit(1);
    return tx
      .update(t.captures)
      // Rewritten through captureRowEntries like every capture-row write, so no device place can stay behind.
      .set({ status: "discarded", entries: captureRowEntries(cap?.entries), updatedAt: sql`now()` })
      .where(and(eq(t.captures.tenantId, tenantId), eq(t.captures.id, captureId), eq(t.captures.status, "needs_confirmation")))
      .returning({ id: t.captures.id });
  });
  if (done.length === 0) throw new Error(NOT_HELD);
}

/** The error for a capture that is no longer held (saved, discarded or never held): shown to the person as it is. */
export const NOT_HELD = "Capture is not awaiting confirmation";

/**
 * Whether a capture of this workspace is held: "held" (needs_confirmation), "settled" (saved, discarded, still being
 * worked on or failed) or null when the workspace has no such capture (another workspace's id finds nothing, RLS).
 * POST /api/captures/[id] reads it before counting a confirm against the weekly Ingest quota, so a request that would
 * be refused anyway (not found: 404; not held: 400 NOT_HELD) uses none of it. confirmCapture and discardCapture still
 * re-check, for a capture settled in between.
 */
export async function heldCaptureState(tenantId: string, captureId: string): Promise<"held" | "settled" | null> {
  const [cap] = await withTenant(tenantId, (tx) =>
    tx
      .select({ status: t.captures.status })
      .from(t.captures)
      .where(and(eq(t.captures.tenantId, tenantId), eq(t.captures.id, captureId)))
      .limit(1),
  );
  if (!cap) return null;
  return cap.status === "needs_confirmation" ? "held" : "settled";
}

/**
 * The table whose fields take the most of what was said (plan.ts fillability), the first one on a tie: the speculative
 * reading's table when nothing else points to one. Null without tables.
 */
function bestFilled(collections: CollectionCtx[], parsed: ParsedValues, span: string): CollectionCtx | null {
  let best: CollectionCtx | null = null;
  let top = -1;
  for (const c of collections) {
    const f = fillability(c.fields, parsed, span) ?? 0;
    if (f > top) [best, top] = [c, f];
  }
  return best;
}

/** Every select field's choice labels, as the key terms carry them (keyterms.ts). */
function selectLabels(collections: CollectionCtx[]): string[] {
  return collections.flatMap((c) => c.fields.flatMap((f) => (f.type === "select" ? (f.options.choices ?? []).map((ch) => ch.label) : [])));
}

/** The names a speaker uses for their own apps and tables (the speech-to-text hint). Empty when there are none. */
function vocabularyNames(collections: CollectionCtx[]): string[] {
  const apps = [...new Set(collections.map((c) => c.app.name))];
  const tables = [...new Set(collections.map((c) => c.label))].filter((t) => !apps.includes(t));
  return [...apps, ...tables];
}


/** The shape of an entry for the habit reading (memory.ts entryShape): its kinds of values, and whether its words name something. */
function shapeOf(parsed: ParsedValues, span: string): EntryShape {
  return entryShape(parsed.candidates, namesSubject(span), canonicalUnit);
}

/** The person's past entries with their shapes, each parsed once per cached habit source (the tenant's locale applies). */
function pastShapes(source: HabitSource, ctx: Parameters<typeof parseValues>[1]): { transcript: string; collectionId: string; strong: boolean; shape: EntryShape }[] {
  return source.past.map((p) => {
    let shape = source.shapes.get(p.transcript);
    if (!shape) {
      const v = withoutProformOnes(p.transcript, parseValues(p.transcript, ctx));
      const parsed = attachCurrency(v, saidCurrency(p.transcript, v, ctx.locale, ctx.currency));
      shape = shapeOf(parsed, cleanTextSpan(p.transcript, parsed));
      source.shapes.set(p.transcript, shape);
    }
    return { transcript: p.transcript, collectionId: p.collectionId, strong: p.strong, shape };
  });
}
