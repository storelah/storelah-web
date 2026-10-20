/**
 * The capture pipeline.
 *
 *   raw input ─▶ transcript ─▶ PARSE ─▶ DECIDE (Jev) ─▶ BUILD (fast path) ──────────────▶ VALIDATE ─▶ save | hold | fail
 *                                                  └─▶ EXTRACT (Qwen, only when needed) ─┘
 *
 * PARSE reads amounts, numbers, quantities and dates out of the transcript deterministically (src/lib/ingest/parse.ts,
 * shared with the voice agent). DECIDE answers the questions that have a closed set of answers in ONE Jev request:
 * which collection ("bin") the entry belongs to (one joint question over every app's tables plus "none of these"), the
 * value of every select field ("labels"), and which parsed amount or date is THE one when several were said, each with
 * a probability distribution. It reads context the system derives itself: each table's card (from its schema), the
 * newest rows, and the person's similar past entries (src/lib/ingest/memory.ts); its route distribution is fused with
 * fill-ability and memory (plan.ts fuseRoute) and the winner's confidence calibrated per tenant (calibration.ts) before
 * the auto-save gate (CAPTURE_AUTOSAVE_THRESHOLD). BUILD fills one record from those
 * (src/lib/ingest/record.ts); EXTRACT, the Qwen LLM, is called only when the fast path is not good enough: several
 * items in one utterance, text the span cannot fill sensibly, or a value it cannot place (src/lib/ingest/plan.ts).
 * When it is needed it starts speculatively, in parallel with Jev, on the most likely table. VALIDATE applies the
 * collection's record schema. No field is mandatory: whatever the entry did not mention is stored as null.
 *
 * A "none of these" decision for something that still looks like an entry is held for confirmation with the top two
 * tables as suggestions, never silently dropped; "failed" is for chit-chat, silence and nothing usable. Once a table
 * has won with confidence the entry is "routed" there (the card bins it at once), and from then on it is never failed:
 * when its values cannot be filled in (nothing found, nothing valid, the LLM down, the table full) it is held in that
 * table with `decision.unfilled` so the person can add them. A job's retry runs this afresh (and may decide otherwise);
 * should every attempt throw, the job's give-up holds the entry in the last table it was routed to.
 */
import { Type } from "@sinclair/typebox";
import { and, asc, desc, eq, gt, inArray, isNotNull, lt, ne, sql } from "drizzle-orm";
import { withTenant, type Tx } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { env } from "@/lib/env";
import { listCollectionsCached } from "@/lib/apps";
import { isBlankRecord, validateRecord } from "@/lib/registry/validate";
import { captureRowEntries, stripDevicePlaces } from "@storelah/shared/location";
import { currencyName } from "@/lib/registry/fields";
import { editedRows } from "@/lib/form-entry";
import { limitErrorMessage, TableFullError, tableRoomError } from "@/lib/record-limits";
import { captureConfig } from "@/lib/ingest/config";
import { parseValues } from "@/lib/ingest/parse";
import { captureScopes, extractOrHold, fillability, fuseRoute, habitDisagrees, asksWithoutValue, llmReason, namesSubject, nothingToRecord, numericDoubt, routeOutcome, severalItems, subjectGate, subjectWords, thinEntry, withoutProformOnes, type TableScore } from "@/lib/ingest/plan";
import { againstDirection, entryDirection, tableDirection } from "@/lib/ingest/direction";
import { attachCurrency, currencyFit, saidCurrency, withCurrency } from "@/lib/ingest/said-currency";
import { buildRecord, cleanTextSpan, clockAt, ENTRY_TZ, type Clock } from "@/lib/ingest/record";
import { canonicalUnit } from "@/lib/ingest/parse";
import { tenantLocale, type TenantLocale } from "@/lib/ingest/locale";
import { monthFirst } from "@storelah/shared/capture/locale";
import { checkedReading, numberCheck, numberCheckNote } from "@/lib/ingest/verify";
import { decimalSuspects, keepPlaced, oneTake, polishRows, recoverDecimals, sameEntry, type DecimalFix, type TablePast } from "@/lib/ingest/values";
import { nameFields, namesThing } from "@/lib/ingest/names";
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
import type { ParsedValues, RecordTable } from "@/lib/ingest/types";
import { putObject } from "@/lib/storage/s3";
import { amountQuestion, CHECK_AMOUNTS, UNFILLED_PREFIX, type AmountReading, type Unfilled } from "@/lib/held-reason";
import { STT_FAILED_MESSAGE, SttFailedError, sttUsesVocabulary, transcribe, type Transcription } from "./asr";
import { cleanHeard, stripVocabularyEcho } from "@/lib/ingest/vocab-echo";
import { keytermWaitMs, peekKeyterms, RECENT_PER_TABLE, refreshKeyterms, termsFromSchema, type KeytermRecord, type KeytermTable } from "@/lib/ingest/keyterms";
import { numberContext, repairFromPast, repairPhraseEnd } from "@/lib/ingest/homophones";
import { failureCode, logCapture, warnStage, type CaptureObservation } from "@/lib/ingest/capture-log";
import { stageReporter } from "@/lib/ingest/stages";
import { askJev, jevAvailable } from "./jev";
import { traced } from "./tracing";
import { withUsageStep } from "@/lib/usage/context";
import { extractModel, generateValidatedJson } from "./qwen";
import { fallbackUserPrompt, FALLBACK_SYSTEM_PROMPT } from "@/prompts/PROMPTS-INGEST-DATA/DECIDE/fallback";
import { buildQuestions, decideState, NONE, pastEntriesBlock, UNKNOWN, type AppCtx, type DecideContext } from "@/prompts/PROMPTS-INGEST-DATA/DECIDE/questions";
import { extractSystemPrompt } from "@/prompts/PROMPTS-INGEST-DATA/EXTRACT/system";
import { extractUserPrompt } from "@/prompts/PROMPTS-INGEST-DATA/EXTRACT/user";

type CollectionCtx = Awaited<ReturnType<typeof listCollectionsCached>>["collections"][number];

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
  ms: number;
};

export type CaptureInput = {
  tenantId: string;
  kind: "voice" | "text";
  text?: string;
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
   * "Saved to <App>". Only a request's first attempt has one.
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
  /** The entry as it would be saved into this table (fast path, or the LLM for the first suggestion when needed). */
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

/** The table as the record builder sees it: its option key (c0, c1, …) is the key its label questions were asked with. */
function recordTable(apps: AppCtx[], col: CollectionCtx): RecordTable {
  const key = apps.flatMap((a) => a.tables).find((x) => x.col.id === col.id)!.key;
  return { key, fields: col.fields, requiredFieldKeys: col.fields.filter((f) => f.required).map((f) => f.key) };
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
    ms,
  };
}

async function decideWithJev(transcript: string, apps: AppCtx[], parsed: ParsedValues, ctx: DecideContext, ev: Evidence): Promise<Decision> {
  const res = await askJev(decideState(transcript, pastEntriesBlock(apps, ctx.similar, ctx.related, ctx.habits)), buildQuestions(apps, parsed, ctx));
  const answers: Answers = Object.fromEntries(Object.entries(res.answers).map(([k, a]) => [k, { choice: a.choice, probabilities: a.probabilities, confidence: a.confidence }]));
  return resolve(answers, apps, res.model, res.ms, ev);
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
async function decideWithQwen(transcript: string, apps: AppCtx[], parsed: ParsedValues, ctx: DecideContext, ev: Evidence): Promise<Decision> {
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
  return resolve(answers, apps, `qwen-fallback:${env.dashscope().extractModel}`, Date.now() - started, ev);
}

type Extracted = { entries: Record<string, unknown>[]; ms: number; attempts: number };

/**
 * Splits the transcript into one entry per row it describes and fills every
 * field of each. Select fields are included so items in one sentence can
 * differ ("nasi lemak and a Grab ride" = food + transport).
 */
async function extractEntries(
  transcript: string,
  collection: Pick<CollectionCtx, "label" | "description" | "fields">,
  now: string,
  locale: TenantLocale,
  context?: string | null,
  /** A model id other than QWEN_MODEL_EXTRACT: the number re-check's (CaptureConfig.recheckModel). */
  model?: string,
): Promise<Extracted> {
  const started = Date.now();
  const props: Record<string, unknown> = {};
  for (const f of collection.fields) {
    const choices = f.type === "select" ? (f.options.choices ?? []).map((c) => c.value) : [];
    const base =
      f.type === "number" || f.type === "currency"
        ? { type: ["number", "null"] }
        : f.type === "boolean"
          ? { type: ["boolean", "null"] }
          : choices.length
            ? { enum: [...choices, null] }
            : { type: ["string", "null"] };
    // A place is extracted as the words said ("KLCC Park"); validateRecord stores it as { label }, and the device's
    // coordinates are attached afterwards only when it is the same place (src/lib/ingest/locate.ts).
    const place = f.type === "location" ? " The place as the person named it, e.g. KLCC Park; null unless a place was said. Never guess one." : "";
    props[f.key] = { ...base, description: `${f.label}. ${f.description}${place}` };
  }
  const entry = { type: "object", properties: props, required: collection.fields.map((f) => f.key), additionalProperties: false };
  const schema = { type: "object", properties: { entries: { type: "array", minItems: 1, items: entry } }, required: ["entries"], additionalProperties: false };
  const { value, attempts } = await withUsageStep("extract", () => generateValidatedJson<{ entries: Record<string, unknown>[] }>({
    model: extractModel(model),
    system: extractSystemPrompt(now, { timeZone: ENTRY_TZ, currency: locale.currency, currencyName: currencyName(locale.currency, locale.locale), monthFirst: monthFirst(locale.locale) }),
    // The person's own earlier entries in this table (memory.ts extractContext), when there are any.
    prompt: context
      ? `${extractUserPrompt(collection, transcript, { currency: locale.currency, locale: locale.locale })}\n\n${context}`
      : extractUserPrompt(collection, transcript, { currency: locale.currency, locale: locale.locale }),
    schema,
    temperature: 0,
  }), "ingest");
  return { entries: value.entries, ms: Date.now() - started, attempts };
}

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

/** Why the LLM extracted (or would have) when the pre-Jev guess is used: only reasons Jev's labels cannot fix. */
const SPECULATE_ON = new Set(["a value went into no field", "several text fields", "long text", "place said", "a number said in words that needs reading"]);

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
    | { route: string; model?: string; attempts: number; hedged: boolean; keyterms?: number; failures?: string[]; homophones?: string[] }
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
    // knows them); the cleaning that needs the schema this read failed to give (the leaked app and table names, the
    // number homophones) runs when the retry reuses it (clean, below).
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

  // What speech-to-text heard, made readable with the schema (vocab-echo.ts cleanHeard): a leaked list of app and table
  // names in any order is removed, then number homophones ("tree ringgit" → "three ringgit") are repaired where only a
  // number makes sense, when the tenant has a number or currency field to put it in. A homophone that ends the phrase
  // is left to the person's own past wording (repairFromPast, below). Idempotent: a retry that reuses an earlier
  // attempt's transcript runs it again, so one saved before the schema could be read is cleaned the same way.
  const clean = async (text: string) => {
    const out = cleanHeard(text, vocabularyNames(collections), numberContext(all.flatMap((c) => c.fields), await localeRead));
    if (out.echo) console.warn(`[capture] ASR returned its vocabulary hint; ${out.text ? "stripped it" : "nothing else was heard"}`);
    return out;
  };

  if (input.kind === "voice" && input.heard?.trim()) {
    // A retry: the transcript of the earlier attempt is reused (no paid request, and no transcribe timing, which would
    // drag the speech-to-text latency figures toward 0).
    const repaired = await clean(input.heard.trim());
    transcript = repaired.text;
    input.onTranscript?.(transcript);
    sttInfo = { route: "reused", attempts: 0, hedged: false, ...(repaired.fixes.length ? { homophones: repaired.fixes.map((f) => `${f.from}->${f.to}`) } : {}) };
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
      // schema's cleaning (cleanHeard), and a transcript that was nothing else becomes "Nothing was heard." below. The
      // person's own items (the key terms' tail) are never cut as an echo.
      const ordered = stripVocabularyEcho(tr.text, sttTerms, { minRun: 4, ordered: true });
      if (ordered !== tr.text) console.warn(`[capture] ASR returned its vocabulary hint; ${ordered ? "stripped it" : "nothing else was heard"}`);
      const repaired = await clean(ordered);
      transcript = repaired.text;
      language = tr.language;
      input.onTranscript?.(transcript, language);
      sttInfo = {
        route: tr.route,
        model: tr.model,
        attempts: tr.attempts,
        hedged: tr.hedged,
        keyterms: tr.keyterms,
        ...(repaired.fixes.length ? { homophones: repaired.fixes.map((f) => `${f.from}->${f.to}`) } : {}),
      };
    }
  }

  const draft: Draft = { input, persist, stored, timings, total, media: () => mediaKey, report, routed: null };
  // What was heard (or typed), as it is stored and shown; `transcript` below is what is read for the entry.
  let heardText: string | null = null;
  // collectionId: null unless the outcome names its table, so a table an earlier attempt routed to (kept on the row for
  // the job's give-up) never sticks to an outcome without one.
  const base = () => ({ tenantId: input.tenantId, kind: input.kind, mediaKey, transcript: heardText ?? transcript, collectionId: null });

  if (sttFailed) return { capture: await finish(draft, { ...base(), status: "failed", decision: { stt: sttInfo }, error: STT_FAILED_MESSAGE }) };
  if (!transcript) return { capture: await finish(draft, { ...base(), status: "failed", ...(sttInfo ? { decision: { stt: sttInfo } } : {}), error: "Nothing was heard." }) };
  if (collections.length === 0) return { capture: await finish(draft, { ...base(), status: "failed", error: "No app to save into yet." }) };

  // One take said again ("<item> ten, <item> ten") is read as that take, so its number is not taken twice (a second
  // item, a second money field); the transcript is stored as it was heard (values.ts oneTake).
  heardText = transcript;
  transcript = oneTake(transcript);

  // MEMORY: the person's past entries that read like this one (pg_trgm), awaited with the rows above for at most
  // CAPTURE_MEMORY_BUDGET_MS so it never costs a capture more than that; a slower read is dropped for this capture.
  const m0 = Date.now();
  const similarP: Promise<PastEntry[]> = cfg.memory ? similarEntries(input.tenantId, transcript) : Promise.resolve([]);
  const deadline = m0 + cfg.memoryBudgetMs;
  const similar = await within(similarP, deadline - Date.now(), []);
  const recentRowsByTable = await within(recentP, deadline - Date.now(), new Map() as RecentRows);
  stage("memory", Date.now() - m0);
  // A heard phrase that ends in a number's homophone and says no number, which the person saved before with a number in
  // that place ("<words> tree" after "<words> 7"), is read with that number (homophones.ts repairFromPast). Every
  // capture, typed ones too: a typed entry is often dictated by the phone keyboard, and the person's own wording decides.
  const pastFix = repairFromPast(transcript, similar.map((e) => e.transcript));
  if (pastFix.fixes.length) transcript = pastFix.text;
  // An entry that is a bare name and then a number's homophone ("<item> <item> tree") is read with that number when one
  // of the tables takes a money amount and a name (homophones.ts repairPhraseEnd), so it routes and fills as the priced
  // entry it is. Typed or spoken (a dictation keyboard mishears as speech-to-text does), and one reading for both the
  // fast path and the LLM (rowsFor reads `priced(col)`). A table without a money field still reads it as heard (priced,
  // below), and the person's own stored text holding the phrase ("lemon tree") keeps it.
  const priceable = (col: CollectionCtx) => col.fields.some((f) => f.type === "currency") && col.fields.some((f) => namesThing(f));
  const ownText = (rows: Record<string, unknown>[]) => rows.flatMap((r) => Object.values(r).filter((v): v is string => typeof v === "string"));
  const unpriced = transcript;
  const endFix = repairPhraseEnd(transcript, {
    money: collections.some(priceable),
    names: true,
    own: [...ownText(similar.flatMap((e) => e.values)), ...ownText([...recentRowsByTable.values()].flat())],
  });
  if (endFix.fixes.length) transcript = endFix.text;
  const memoryCtx: DecideContext = { similar, recent: recentRowsByTable };
  const contextFor = (col: CollectionCtx) => extractContext(col, similar, recentRowsByTable);
  // The same past entries as values: their wording, for the name fields (values.ts polishRows).
  const pastOf = (col: CollectionCtx): TablePast => ({
    said: similar.filter((e) => e.collectionId === col.id).map((e) => ({ transcript: e.transcript, rows: e.values })),
    recent: recentRowsByTable.get(col.id) ?? [],
  });

  // PARSE: deterministic, well under a millisecond. Its candidates feed Jev's pick questions and the fast path.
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
  const several = severalItems(transcript, parsed);
  let apps = groupByApp(collections);
  stage("parse", Date.now() - p0);

  // Speculative extraction: when the LLM will be needed whatever Jev says about labels, start it now on the most
  // likely table (the only one, else the one this tenant saved into last) so it overlaps the decision. A different
  // decision discards it (its cost is logged; its latency is not on the critical path).
  const r0 = Date.now();
  const guessId = collections.length === 1 ? collections[0].id : await recent;
  stage("recent", Date.now() - r0);
  const guess = collections.find((c) => c.id === guessId) ?? null;
  let speculative: { table: CollectionCtx; result: Promise<Extracted | Error>; reason: string } | null = null;
  if (guess) {
    const pre = several ?? llmReason(recordTable(apps, guess), transcript, parsed, buildRecord(recordTable(apps, guess), transcript, parsed, null, cfg, clock), cfg);
    if (pre && (pre === several || SPECULATE_ON.has(pre))) {
      speculative = { table: guess, reason: pre, result: extractEntries(transcript, guess, clock.now, locale, contextFor(guess)).catch((e: Error) => e) };
    }
  }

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
    withUsageStep("decide", () =>
      jevAvailable()
        ? decideWithJev(transcript, among, parsed, memoryCtx, evidence).catch(async (e: Error) => {
            console.warn(`Jev failed, falling back to Qwen: ${failureCode(e)}`);
            const d = await decideWithQwen(transcript, among, parsed, memoryCtx, evidence);
            // The decision is shown in Notifications: it says that Jev failed, never the provider's message (nor is the log).
            return { ...d, model: `${d.model} (Jev unavailable)` };
          })
        : decideWithQwen(transcript, among, parsed, memoryCtx, evidence),
    "ingest");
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
    ...(transcript !== heardText ? { read: transcript } : {}),
    ...(pastFix.fixes.length ? { pastHomophones: pastFix.fixes.map((f) => `${f.from}->${f.to}`) } : {}),
    ...(endFix.fixes.length ? { phraseEnd: endFix.fixes.map((f) => `${f.from}->${f.to}`) } : {}),
    ...(storageError ? { storageError } : {}),
    ...(widened ? { widenedFrom: input.appId } : {}),
  };

  // A held entry from here on: filed in its closest table (filing), its values filled in (the fast path, or the LLM:
  // extracting) for the question. A confident one is "routed" instead (below).
  const filing = (col: CollectionCtx) => report("filing", { table: col.label, app: col.app.name });

  /** The person's own rows of a table the memory read: its newest rows and those of the similar past entries. */
  const ownRows = (col: CollectionCtx) => {
    const past = pastOf(col);
    return [...(past.recent ?? []), ...(past.said ?? []).flatMap((e) => e.rows)];
  };
  // A phrase-end homophone read as a number (repairPhraseEnd, above) only counts in a table that takes a money amount
  // and a name; any other table reads the entry as heard.
  const priced = (col: CollectionCtx): { text: string; parsed: ParsedValues } =>
    endFix.fixes.length && !priceable(col) ? { text: unpriced, parsed: attachCurrency(withoutProformOnes(unpriced, parseValues(unpriced, parseCtx)), said) } : { text: transcript, parsed };

  /** The rows for one table: the fast path, or the LLM (speculative when it ran on this table) when it is needed. */
  const rowsFor = async (col: CollectionCtx, labels: Record<string, LabelDecision>) => {
    const e0 = Date.now();
    const table = recordTable(apps, col);
    const read = priced(col);
    const text = read.text;
    const values = read.parsed;
    const built = buildRecord(table, text, values, decision.answers, cfg, clock);
    built.data = withCurrency(col.fields, built.data, said?.code ?? null);
    const past = pastOf(col);
    const own = llmReason(table, text, values, built, cfg);
    // Passed to extractOrHold on its own: a text reason found first ("list words", "long text") never hides a doubt
    // about the numbers, so a failed EXTRACT holds the entry whenever its numbers were in doubt.
    const doubt = numericDoubt(table, text, values, built);
    const reason = several ?? own ?? (built.missing.length ? "missing required" : null);
    // A name field holds the noun phrase, not the action said about it (names.ts).
    if (!reason) return { rows: nameFields(col.fields, [built.data], past.said, past.recent, text), built, path: "fast" as const, reason: null, extracted: null, ms: Date.now() - e0, wait: Date.now() - e0, attempts: 0, numbers: null, recheckMs: 0, extractFailed: false };
    report("extracting");
    // The speculative extraction read the entry with the phrase-end number: not this table's reading when it has no money field.
    const spec = speculative?.table.id === col.id && read.text === transcript ? await speculative.result : null;
    const got: { read: Extracted } | { error: Error; hold: boolean } =
      spec && !(spec instanceof Error) ? { read: spec } : await extractOrHold(() => extractEntries(text, col, clock.now, locale, contextFor(col)), [several, own, doubt], col.fields);
    const path = spec && !(spec instanceof Error) ? ("llm-speculative" as const) : ("llm" as const);
    const wait = Date.now() - e0;
    if ("error" in got) {
      // The LLM failed: the fast-path record is still better than nothing when it has anything in it. When the entry
      // went to EXTRACT for its numbers (plan.ts holdsOnExtractFailure), that record is the doubted reading: it is kept
      // as the suggestion and the entry held for the person to check (extractFailed), never saved.
      console.warn(`extraction failed, keeping the fast-path record${got.hold ? " to hold" : ""}: ${failureCode(got.error)}`);
      if (isBlankRecord(built.data)) throw got.error;
      return { rows: polishRows(text, col.fields, [built.data], past), built, path: "fast-fallback" as const, reason, extracted: null, ms: wait, wait, attempts: 0, numbers: null, recheckMs: 0, extractFailed: got.hold };
    }
    const extracted = got.read;
    // The model's rows made right where the transcript can tell (src/lib/ingest/values.ts): text values without filler,
    // a repeated take one row, name fields their noun phrase (its numbers as the model read them), the value the record
    // builder placed kept when the model's one row dropped every number, and the currency the entry named on each row.
    const polish = (entries: Record<string, unknown>[]) =>
      keepPlaced(col.fields, polishRows(text, col.fields, mergeLabels(entries, labels), past), built.data).map((r) => withCurrency(col.fields, r, said?.code ?? null));
    // The model's numbers checked against what the entry said (verify.ts): a reading that looks wrong (a number never
    // said, two said numbers joined into one decimal, a said amount in no row, a row said once kept twice) is asked for
    // once more with a short note, and held for the person when the second reading looks wrong too. No value is ever
    // changed here; the extra call only runs on a flagged reading.
    const again: { read: Extracted | null } = { read: null };
    // The second reading comes from a stronger model (CaptureConfig.recheckModel, QWEN_MODEL_RECHECK), told which values
    // looked wrong; its timeout, retry and repair are EXTRACT's own.
    const direction = tableDirection(col);
    const checked = await checkedReading(
      (rows) => numberCheck(text, values, col.fields, rows, direction),
      polish(extracted.entries),
      async (flags) => {
        const note = [contextFor(col), numberCheckNote(flags)].filter(Boolean).join("\n\n");
        const second = await extractEntries(text, col, clock.now, locale, note, cfg.recheckModel).catch((e: Error) => {
          console.warn(`[capture] number re-check failed: ${failureCode(e)}`);
          return null;
        });
        again.read = second;
        return second ? polish(second.entries) : null;
      },
    );
    const ms = extracted.ms + (again.read?.ms ?? 0);
    const attempts = extracted.attempts + (checked.record ? (again.read?.attempts ?? 1) : 0);
    return { rows: checked.rows, built, path, reason, extracted: again.read ?? extracted, ms, wait: Date.now() - e0, attempts, numbers: checked.record, recheckMs: again.read?.ms ?? 0, extractFailed: false };
  };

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
  const outcome = noSubject || thin || wrongWay ? "held" : routedOutcome;
  const unsure = outcome === "held" && !!decision.target;
  if (outcome !== "routed" || !decision.target) {
    if (outcome === "held") {
      const tableOf = (key: string) => apps.flatMap((a) => a.tables).find((x) => x.key === key)!.col;
      const top = scores.slice(0, 2).filter((s) => s.p > 0);
      filing(tableOf(top[0].tableKey));
      const first = await rowsFor(tableOf(top[0].tableKey), labelsOf(decision.answers, apps, tableOf(top[0].tableKey)));
      stage("extract", first.ms);
      timings.extractWait = Date.now() - decided;
      timings.extractLlm = first.path === "fast" ? 0 : 1;
      if (first.numbers) {
        timings.extractRecheck = 1;
        timings.extractRecheckMs = first.recheckMs;
      }
      const suggestions: CaptureSuggestion[] = top.map((s, i) => {
        const col = tableOf(s.tableKey);
        const read = i === 0 ? null : priced(col);
        const rows = read
          ? [withCurrency(col.fields, buildRecord(recordTable(apps, col), read.text, read.parsed, decision.answers, cfg, clock).data, said?.code ?? null)].filter(usable)
          : first.rows.map((r) => lenient(col.fields, withDefaults(col.fields, r, clock))).filter(usable);
        return { collectionId: col.id, key: col.key, label: col.label, appId: col.app.id, appName: col.app.name, appSlug: col.app.slug, probability: s.p, entries: rows };
      });
      const target = tableOf(top[0].tableKey);
      // "None of these" won and nothing the entry said fits the closest table either (its rows hold only what the table
      // fills in itself, such as today's date): there is nothing to confirm, so it is not an entry. A table that won,
      // under the gate or gated (names nothing, too thin), keeps the entry for the person to settle.
      if (!decision.target && !suggestions[0].entries.some((r) => saysSomething(target.fields, r))) {
        decisionJson.nothingToSave = { collectionId: target.id, extractPath: first.path };
        return { capture: await finish(draft, { ...base(), status: "failed", decision: decisionJson, confidence: decision.targetConfidence, error: "This did not match any of your apps." }) };
      }
      decisionJson.suggestions = suggestions;
      decisionJson.rescued = {
        best: best.p,
        looksLikeEntry: parsed.looksLikeIngest,
        extractPath: first.path,
        ...(first.reason ? { extractReason: first.reason } : {}),
        ...(first.numbers ? { numberCheck: first.numbers } : {}),
        ...(first.extractFailed ? { extractFailed: true } : {}),
        ...(unsure && !noSubject && !thin && !asked && !wrongWay ? { lowConfidence: decision.targetConfidence } : {}),
        ...(wrongWay ? { directionMismatch: true } : {}),
        ...(asked ? { asksWithoutValue: true } : {}),
        ...(noSubject ? { noSubject: true } : {}),
        ...(thin ? { thinEntry: true } : {}),
      };
      const capture = await finish(draft, {
        ...base(),
        status: "needs_confirmation",
        decision: decisionJson,
        extraction: first.extracted ? { entries: first.extracted.entries } : { fast: first.built.data },
        entries: suggestions[0].entries.length ? suggestions[0].entries : [first.built.data],
        confidence: best.p,
        collectionId: target.id,
        error: `Not sure where this goes: ${target.label} looks closest (${Math.round(best.p * 100)}%). Check it and save, or pick another table.`,
      });
      return { capture, collection: ctxOf(target) };
    }
    return {
      capture: await finish(draft, {
        ...base(),
        status: "failed",
        decision: decisionJson,
        confidence: decision.targetConfidence,
        error: "This did not match any of your apps.",
      }),
    };
  }

  // Routed: a table won with confidence, so the entry belongs there whatever happens next. The card says it is saved
  // and bins it now (the job writes collection_id with this step) while the values are filled in and saved; a failure
  // from here on holds the entry in this table for its details (unfilled) instead of dropping it.
  const target = decision.target;
  draft.routed = target;
  if (input.requestStartedAt != null) stage("toRouted", Date.now() - input.requestStartedAt);
  report("routed", { table: target.label, app: target.app.name, appSlug: target.app.slug, collectionId: target.id });
  const out = await rowsFor(target, decision.labels);
  stage("extract", out.ms);
  // The extraction's share of the critical path: from the decision to the rows (≈0 when speculation finished first).
  timings.extractWait = Date.now() - decided;
  timings.extractLlm = out.path === "fast" || out.path === "fast-fallback" ? 0 : 1;
  if (out.path === "llm-speculative") timings.extractOverlapped = 1;
  if (speculative && out.path !== "llm-speculative") timings.extractDiscarded = 1;
  timings.extractAttempts = out.attempts;
  decisionJson.extractPath = out.path;
  if (out.reason) decisionJson.extractReason = out.reason;
  // EXTRACT failed on an entry sent to it for its numbers: the fast path's record is held below, never saved.
  if (out.extractFailed) decisionJson.extractFailed = true;
  // The model's numbers were asked for again (verify.ts); held below when the second reading looked wrong too.
  if (out.numbers) {
    decisionJson.numberCheck = out.numbers;
    timings.extractRecheck = 1;
    timings.extractRecheckMs = out.recheckMs;
  }
  const extraction = out.extracted ? { entries: out.extracted.entries } : { fast: out.built.data };

  // With no mandatory fields a row can come back with nothing in it; that is noise, not an entry.
  const filled = out.rows.filter((row) => !isBlankRecord(row));
  if (filled.length === 0) {
    return {
      capture: await finish(draft, {
        ...base(),
        ...unfilled(decisionJson, "nothing_found", "Nothing to save was found in that entry."),
        extraction,
        entries: [out.built.data],
        confidence: decision.targetConfidence,
        collectionId: target.id,
      }),
      collection: ctxOf(target),
    };
  }

  // No confirmation step: whatever validates is saved. A value that fails its field's rule is dropped
  // (the row keeps its other values) rather than held for a human; a row with nothing left is skipped.
  let entries = filled.map((row) => lenient(target.fields, withDefaults(target.fields, row, clock))).filter(usable);
  // A spoken price whose point speech-to-text may have dropped ("1569" for 15.69), judged against this person's own
  // amounts in that field. Read only when a row holds such a number (a voice entry with a 3-5 digit whole number), so it
  // is off the critical path of almost every capture. "Rent 1850" in a field of small amounts reads the same way as
  // "fifteen sixty nine", so a number that reads both ways is never saved on a guess: the entry is held below.
  let readings: DecimalFix[] = [];
  if (input.kind === "voice" && cfg.decimalRecovery) {
    const suspects = decimalSuspects(target.fields, entries, transcript);
    if (suspects.length) {
      const h0 = Date.now();
      const history = await fieldHistory(input.tenantId, target.id, suspects).catch((e: unknown) => {
        console.warn(`[capture] amount history not read: ${failureCode(e)}`);
        return {};
      });
      stage("history", Date.now() - h0);
      const fixed = recoverDecimals(target.fields, entries, transcript, history, undefined, locale.currency);
      if (fixed.fixes.length) {
        entries = fixed.rows;
        readings = fixed.fixes;
        decisionJson.decimalsRecovered = fixed.fixes satisfies AmountReading[];
      }
    }
  }
  const usedLabels = Object.keys(decision.labels).filter((k) => entries.some((e) => e[k] === decision.labels[k].value));
  const confidence = Math.min(decision.targetConfidence, out.path === "fast" ? out.built.confidence : 1, ...usedLabels.map((k) => decision.labels[k].confidence));

  if (entries.length === 0) {
    const capture = await finish(draft, {
      ...base(),
      ...unfilled(decisionJson, "no_usable_values", "No usable values were found in the entry."),
      extraction,
      entries: filled,
      confidence,
      collectionId: target.id,
    });
    return { capture, collection: ctxOf(target) };
  }

  // Both readings of a number heard without its point: held in this table with the person's usual reading filled in and
  // a question naming both ("Was the amount 12.99 or 1299?", held-reason.ts amountQuestion), never saved on a guess.
  // The model's numbers looked wrong on both readings (verify.ts): kept as it read them, held for the person to check
  // instead of saved. EXTRACT failed on an entry it was asked to read for its numbers (extractFailed): the fast path's
  // record is held the same way, for the person to check.
  if (readings.length || out.numbers?.held || out.extractFailed) {
    const capture = await finish(draft, {
      ...base(),
      status: "needs_confirmation",
      decision: decisionJson,
      extraction,
      entries,
      confidence,
      collectionId: target.id,
      error: readings.length ? amountQuestion(readings, target.fields) : CHECK_AMOUNTS,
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

/** Select labels of a table that was not the decision's target (a suggestion), from the speculative label answers. */
function labelsOf(answers: Answers, apps: AppCtx[], col: CollectionCtx): Record<string, LabelDecision> {
  const key = recordTable(apps, col).key;
  const out: Record<string, LabelDecision> = {};
  for (const f of col.fields) {
    const a = answers[`label:${key}:${f.key}`];
    if (a && a.choice !== UNKNOWN && (f.options.choices ?? []).some((c) => c.value === a.choice)) out[f.key] = { value: a.choice, confidence: a.confidence, probabilities: a.probabilities };
  }
  return out;
}

/**
 * Merge per entry. One entry: the decision model's labels win for select fields (calibrated). Several: each entry
 * keeps its own select values, and the decision labels only fill gaps, which covers details said once for all items
 * ("paid cash").
 */
function mergeLabels(extracted: Record<string, unknown>[], labels: Record<string, LabelDecision>): Record<string, unknown>[] {
  const single = extracted.length === 1;
  return extracted.map((e) => {
    const row: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(e)) if (v !== null && v !== "") row[k] = v;
    for (const [k, l] of Object.entries(labels)) if (single || row[k] == null) row[k] = l.value;
    return row;
  });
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
async function finish(d: Draft, given: Omit<typeof t.captures.$inferInsert, "timings">, records?: Record<string, unknown>[]): Promise<t.Capture> {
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
    capture = await withTenant(d.input.tenantId, (tx) => writeOutcome(tx, d, values, row, records));
  } catch (e) {
    // Settled meanwhile (given up on by a sweep, say): nothing was written (the records rolled back); that outcome stands.
    if (e instanceof NotProcessingError) return e.current;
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
 * A capture row's values with every copy of the rows it keeps (entries, the extraction's entries or fast row, the
 * decision's suggestions) taken through captureRowEntries / stripDevicePlaces: no device place on the capture row,
 * whichever step built the copy.
 */
function withoutDevicePlaces<V extends Omit<typeof t.captures.$inferInsert, "timings">>(v: V): V {
  const out = { ...v };
  if (v.entries) out.entries = captureRowEntries(v.entries);
  const ex = v.extraction;
  if (ex) {
    out.extraction = {
      ...ex,
      ...(Array.isArray(ex.entries) ? { entries: captureRowEntries(ex.entries as Record<string, unknown>[]) } : {}),
      ...(isRow(ex.fast) ? { fast: stripDevicePlaces(ex.fast) } : {}),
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
): Promise<t.Capture> {
  let row = outcome;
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
      ? (
          await tx
            .insert(t.records)
            .values(records.map((data) => ({ tenantId: d.input.tenantId, collectionId: values.collectionId!, data, source: d.input.kind })))
            .returning({ id: t.records.id })
        ).map((r) => r.id)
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
    recordedAt: null,
    userId: null,
    attempts: 0,
    updatedAt: now,
    createdAt: now,
  };
}

/**
 * The person's own earlier values of some numeric fields of one table (the latest 60 records): what decimal recovery
 * compares a spoken whole number with.
 */
async function fieldHistory(tenantId: string, collectionId: string, keys: string[]): Promise<Record<string, number[]>> {
  const rows = await withTenant(tenantId, (tx) =>
    tx
      .select({ data: t.records.data })
      .from(t.records)
      .where(and(eq(t.records.tenantId, tenantId), eq(t.records.collectionId, collectionId)))
      .orderBy(desc(t.records.createdAt))
      .limit(60),
  );
  const out: Record<string, number[]> = Object.fromEntries(keys.map((k) => [k, [] as number[]]));
  for (const r of rows) {
    const data = (r.data ?? {}) as Record<string, unknown>;
    for (const k of keys) {
      const v = typeof data[k] === "number" ? (data[k] as number) : Number(data[k]);
      if (data[k] != null && Number.isFinite(v)) out[k].push(v);
    }
  }
  return out;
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
 * settled meanwhile (by the voice agent, or another tab) is not saved twice.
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
    const fields = await tx.select().from(t.fields).where(and(eq(t.fields.tenantId, tenantId), eq(t.fields.collectionId, row.id))).orderBy(asc(t.fields.position));
    return { cap, col: { ...row, fields } };
  });
  const { cap, col } = read;
  if (col === null) return { ok: false as const, errors: ["Pick an app to save it in"] };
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
      const extracted = await extractEntries(cap.transcript, col, clock.now, locale);
      rows = polishRows(cap.transcript, col.fields, mergeLabels(extracted.entries, {})).map((r) => lenient(col.fields, withDefaults(col.fields, r, clock))).filter(usable);
      via = "extracted";
    }
  }
  if (rows.length === 0) return { ok: false as const, errors: [`Nothing in it fits ${col.label}`] };

  const result = await withTenant(tenantId, async (tx) => {
    const full = await tableRoomError(tx, tenantId, col.id, rows.length);
    if (full) return { ok: false as const, errors: [full] };
    const recs = await tx
      .insert(t.records)
      .values(rows.map((data) => ({ tenantId, collectionId: col.id, data, source: cap.kind })))
      .returning({ id: t.records.id });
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
  });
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
