/**
 * The capture pipeline.
 *
 *   raw input ─▶ transcript ─▶ DECIDE (Jev) ─▶ EXTRACT (Qwen) ─▶ VALIDATE (Ajv) ─▶ save | ask
 *
 * DECIDE answers the questions that have a closed set of answers: which
 * collection ("bin") the entry belongs to, and the value of every select
 * field ("labels"), each with a probability distribution and a confidence.
 * EXTRACT splits the entry into one row per item and fills each row's fields
 * (amounts, names, dates, and per-item choices). VALIDATE applies the
 * collection's record schema to every row. No field is mandatory: whatever the
 * entry did not mention is stored as null. The entry is saved automatically when
 * the decision confidence clears the threshold and validation passes; otherwise
 * it is held for a one-tap confirmation.
 */
import { Type } from "@sinclair/typebox";
import { eq } from "drizzle-orm";
import { withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { env } from "@/lib/env";
import { listCollections } from "@/lib/apps";
import { isBlankRecord, validateRecord } from "@/lib/registry/validate";
import { transcribe } from "./asr";
import { askJev, jevAvailable } from "./jev";
import { traced } from "./tracing";
import { withUsageStep } from "@/lib/usage/context";
import { extractModel, generateValidatedJson } from "./qwen";
import { fallbackUserPrompt, FALLBACK_SYSTEM_PROMPT } from "@/prompts/PROMPTS-INGEST-DATA/DECIDE/fallback";
import { buildQuestions, NONE, UNKNOWN, type AppCtx } from "@/prompts/PROMPTS-INGEST-DATA/DECIDE/questions";
import { extractSystemPrompt } from "@/prompts/PROMPTS-INGEST-DATA/EXTRACT/system";
import { extractUserPrompt } from "@/prompts/PROMPTS-INGEST-DATA/EXTRACT/user";

type CollectionCtx = Awaited<ReturnType<typeof listCollections>>[number];

export type LabelDecision = { value: string; confidence: number; probabilities: Record<string, number> };

/** One answered question: the chosen option, the whole distribution (sums to ~1) and the model's confidence. */
export type Answer = { choice: string; probabilities: Record<string, number>; confidence: number };
export type Answers = Record<string, Answer>;

export type Decision = {
  model: string;
  app: t.App | null;
  /** App name -> probability. Asked only when more than one app is in play. */
  appProbabilities: Record<string, number>;
  appConfidence: number | null;
  /** Table label -> probability, within the chosen app. */
  targetProbabilities: Record<string, number>;
  tableConfidence: number | null;
  /** The lower of the app and table confidences (1 when a level did not need asking). */
  targetConfidence: number;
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
  audio?: { buffer: Buffer; mimeType: "audio/wav" | "audio/mpeg"; mediaKey: string };
  /** Restrict routing to one app (when capturing from inside an app page). */
  appId?: string;
  /** Called as soon as the transcript is known, before deciding and extracting, so the UI can show it. */
  onTranscript?: (transcript: string, language?: string) => void;
};

export type CaptureResult = {
  capture: t.Capture;
  collection?: { id: string; key: string; label: string; appSlug: string; appName: string; fields: t.Field[] };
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

/** Walks the answered questions down the chosen path: app -> table -> labels. */
function resolve(answers: Answers, apps: AppCtx[], model: string, ms: number): Decision {
  const relabel = (probs: Record<string, number>, name: (key: string) => string | undefined) =>
    Object.fromEntries(Object.entries(probs).map(([k, p]) => [name(k) ?? (k === NONE ? "none of these" : k), p]));

  let app: AppCtx | null = apps[0] ?? null;
  let appConfidence: number | null = null;
  let appProbabilities: Record<string, number> = {};
  if (apps.length > 1) {
    const a = answers.app;
    app = a ? (apps.find((x) => x.key === a.choice) ?? null) : null;
    appConfidence = a?.confidence ?? 0;
    appProbabilities = relabel(a?.probabilities ?? {}, (k) => apps.find((x) => x.key === k)?.app.name);
  }

  let target: CollectionCtx | null = null;
  let tableConfidence: number | null = null;
  let targetProbabilities: Record<string, number> = {};
  if (app) {
    const a = answers[`table:${app.key}`];
    target = a ? (app.tables.find((x) => x.key === a.choice)?.col ?? null) : null;
    tableConfidence = a?.confidence ?? 0;
    targetProbabilities = relabel(a?.probabilities ?? {}, (k) => app!.tables.find((x) => x.key === k)?.col.label);
  }

  const labels: Record<string, LabelDecision> = {};
  if (app && target) {
    const tkey = app.tables.find((x) => x.col.id === target!.id)!.key;
    for (const f of target.fields) {
      const a = answers[`label:${tkey}:${f.key}`];
      const allowed = new Set((f.options.choices ?? []).map((c) => c.value));
      if (a && a.choice !== UNKNOWN && allowed.has(a.choice)) labels[f.key] = { value: a.choice, confidence: a.confidence, probabilities: a.probabilities };
    }
  }

  return {
    model,
    app: app?.app ?? null,
    appProbabilities,
    appConfidence,
    targetProbabilities,
    tableConfidence,
    targetConfidence: Math.min(appConfidence ?? 1, tableConfidence ?? 1),
    target,
    labels,
    answers,
    ms,
  };
}

async function decideWithJev(transcript: string, collections: CollectionCtx[]): Promise<Decision> {
  const apps = groupByApp(collections);
  const res = await askJev(transcript, buildQuestions(apps));
  const answers: Answers = Object.fromEntries(Object.entries(res.answers).map(([k, a]) => [k, { choice: a.choice, probabilities: a.probabilities, confidence: a.confidence }]));
  return resolve(answers, apps, res.model, res.ms);
}

const FallbackSchema = Type.Object(
  {
    answers: Type.Record(Type.String(), Type.Object({ choice: Type.String(), confidence: Type.Number({ minimum: 0, maximum: 1 }) }, { additionalProperties: false })),
  },
  { additionalProperties: false },
);

/** The same questions answered by Qwen when no Jev route is configured. Self-reported confidence: less calibrated, no distribution. */
async function decideWithQwen(transcript: string, collections: CollectionCtx[]): Promise<Decision> {
  const started = Date.now();
  const apps = groupByApp(collections);
  const questions = buildQuestions(apps);
  const { value } = await generateValidatedJson<{ answers: Record<string, { choice: string; confidence: number }> }>({
    model: extractModel(),
    system: FALLBACK_SYSTEM_PROMPT,
    prompt: fallbackUserPrompt(transcript, questions),
    schema: FallbackSchema,
    temperature: 0,
    lint: (v) => Object.entries(v.answers).flatMap(([k, a]) => (questions[k] && !(a.choice in questions[k].criteria) ? [`answers.${k}.choice must be one of ${Object.keys(questions[k].criteria).join(", ")}`] : [])),
  });
  const answers: Answers = Object.fromEntries(Object.entries(value.answers).map(([k, a]) => [k, { choice: a.choice, probabilities: { [a.choice]: a.confidence }, confidence: a.confidence }]));
  return resolve(answers, apps, `qwen-fallback:${env.dashscope().extractModel}`, Date.now() - started);
}

/**
 * Splits the transcript into one entry per row it describes and fills every
 * field of each. Select fields are included so items in one sentence can
 * differ ("nasi lemak and a Grab ride" = food + transport).
 */
async function extractEntries(transcript: string, collection: CollectionCtx): Promise<{ entries: Record<string, unknown>[]; ms: number; attempts: number }> {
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
    props[f.key] = { ...base, description: `${f.label}. ${f.description}` };
  }
  const entry = { type: "object", properties: props, required: collection.fields.map((f) => f.key), additionalProperties: false };
  const schema = { type: "object", properties: { entries: { type: "array", minItems: 1, items: entry } }, required: ["entries"], additionalProperties: false };
  const now = localIso(new Date());
  const { value, attempts } = await withUsageStep("extract", () => generateValidatedJson<{ entries: Record<string, unknown>[] }>({
    model: extractModel(),
    system: extractSystemPrompt(now),
    prompt: extractUserPrompt(collection, transcript),
    schema,
    temperature: 0,
  }), "ingest");
  return { entries: value.entries, ms: Date.now() - started, attempts };
}

/** One capture, end to end, as one LangSmith run in STORELAH-INGEST-DATA-AND-BIN. */
export const runCapture = traced("ingest-capture", runCaptureInner, { project: "ingest" });

async function runCaptureInner(input: CaptureInput): Promise<CaptureResult> {
  const timings: Record<string, number> = {};
  const total = Date.now();
  let transcript = input.text?.trim() ?? "";
  let language: string | undefined;
  let sttInfo: { route: string; model: string; fallbackReason?: string } | undefined;

  // Loaded before transcribing: the apps' and tables' names are the speaker's own vocabulary, and the speech model
  // mishears them without a hint ("For Work Tasks…" came back as "For WorkPass…").
  const collections = await listCollections(input.tenantId, input.appId);

  if (input.kind === "voice") {
    if (!input.audio) throw new Error("voice capture needs audio");
    const audio = input.audio;
    const context = vocabulary(collections);
    const tr = await withUsageStep("asr", () => transcribe(audio.buffer, audio.mimeType, context), "ingest");
    transcript = tr.text;
    language = tr.language;
    timings.transcribe = tr.ms;
    input.onTranscript?.(transcript, language);
    sttInfo = { route: tr.route, model: tr.model, fallbackReason: tr.fallbackReason };
  }

  const base = {
    tenantId: input.tenantId,
    kind: input.kind,
    mediaKey: input.audio?.mediaKey ?? null,
    transcript,
  };

  if (!transcript) {
    return { capture: await saveCapture({ ...base, status: "failed", error: "Nothing was heard.", timings }) };
  }

  if (collections.length === 0) {
    return { capture: await saveCapture({ ...base, status: "failed", error: "No app to save into yet.", timings }) };
  }

  // Deciding and extracting are independent calls. With one candidate table (inside a single-table
  // app) extraction starts at once and overlaps the decision, which on the Qwen fallback is the
  // slowest step; measured captures went from ~7 s to ~4 s. A "none of these" decision discards it.
  // Jev when a route is configured; if that call fails (no credits, outage, timeout) the capture still
  // completes on the Qwen fallback and the decision records why.
  const deciding = withUsageStep("decide", () =>
    jevAvailable()
      ? decideWithJev(transcript, collections).catch(async (e: Error) => {
          console.warn(`Jev failed, falling back to Qwen: ${e.message}`);
          const d = await decideWithQwen(transcript, collections);
          return { ...d, model: `${d.model} (jev failed: ${e.message.slice(0, 120)})` };
        })
      : decideWithQwen(transcript, collections),
  "ingest");
  const earlyExtract = collections.length === 1 ? extractEntries(transcript, collections[0]).catch((e: Error) => e) : null;
  const decision = await deciding;
  timings.decide = decision.ms;
  // Stored with the capture: the chosen path and every distribution Jev returned (each sums to ~1).
  const decisionJson = {
    model: decision.model,
    language,
    stt: sttInfo,
    app: decision.app ? { id: decision.app.id, name: decision.app.name } : null,
    appProbabilities: decision.appProbabilities,
    appConfidence: decision.appConfidence,
    target: decision.target ? { collectionId: decision.target.id, key: decision.target.key, label: decision.target.label } : null,
    targetProbabilities: decision.targetProbabilities,
    tableConfidence: decision.tableConfidence,
    targetConfidence: decision.targetConfidence,
    labels: decision.labels,
    answers: decision.answers,
  };

  if (!decision.target) {
    return {
      capture: await saveCapture({
        ...base,
        status: "failed",
        decision: decisionJson,
        confidence: decision.targetConfidence,
        error: "This did not match any of your apps.",
        timings,
      }),
    };
  }

  const target = decision.target;
  const early = earlyExtract ? await earlyExtract : null;
  const extracted = early && !(early instanceof Error) ? early : await extractEntries(transcript, target);
  timings.extract = extracted.ms;
  if (early && !(early instanceof Error)) timings.extractOverlapped = 1;
  timings.extractAttempts = extracted.attempts;

  // Merge per entry. One entry: the decision model's labels win for select fields (calibrated).
  // Several: each entry keeps its own select values, and the decision labels only fill gaps,
  // which covers details said once for all items ("paid cash").
  const single = extracted.entries.length === 1;
  const usedLabels = new Set<string>();
  const merged = extracted.entries.map((e) => {
    const row: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(e)) if (v !== null && v !== "") row[k] = v;
    for (const [k, l] of Object.entries(decision.labels)) {
      if (single || row[k] == null) {
        row[k] = l.value;
        usedLabels.add(k);
      }
    }
    return row;
  });
  // With no mandatory fields a row can come back with nothing in it; that is noise, not an entry.
  const filled = merged.filter((row) => !isBlankRecord(row));
  if (filled.length === 0) {
    timings.total = Date.now() - total;
    return {
      capture: await saveCapture({
        ...base,
        status: "failed",
        decision: decisionJson,
        extraction: { entries: extracted.entries },
        confidence: decision.targetConfidence,
        collectionId: target.id,
        error: "Nothing to save was found in that entry.",
        timings,
      }),
    };
  }
  const proposed = filled.map((row) => {
    for (const f of target.fields) {
      if ((f.type === "date" || f.type === "datetime") && row[f.key] == null && f.options.defaultNow) {
        row[f.key] = f.type === "date" ? localDate() : new Date().toISOString();
      }
    }
    return row;
  });

  // No confirmation step: whatever validates is saved. A value that fails its field's rule is dropped
  // (the row keeps its other values) rather than held for a human; a row with nothing left is skipped.
  const lenient = (row: Record<string, unknown>) => {
    const first = validateRecord(target.fields, row);
    if (first.ok) return first.value;
    const bad = new Set(first.errors.map((e) => e.replace(/^\/([^ ]*).*/, "$1")).filter(Boolean));
    const trimmed = Object.fromEntries(Object.entries(row).filter(([k]) => !bad.has(k)));
    const second = validateRecord(target.fields, trimmed);
    return second.ok ? second.value : null;
  };
  const kept = proposed.map(lenient).filter((row): row is Record<string, unknown> => row !== null && !isBlankRecord(row));
  const invalid: string[] = kept.length === 0 ? ["no usable values were found in the entry"] : [];
  const labelConfidences = [...usedLabels].map((k) => decision.labels[k].confidence);
  const confidence = Math.min(decision.targetConfidence, ...labelConfidences);
  const autosave = invalid.length === 0;
  const entries = kept;

  const ctx = {
    id: target.id,
    key: target.key,
    label: target.label,
    appSlug: target.app.slug,
    appName: target.app.name,
    fields: target.fields,
  };

  if (autosave) {
    const capture = await withTenant(input.tenantId, async (tx) => {
      const recs = await tx
        .insert(t.records)
        .values(entries.map((data) => ({ tenantId: input.tenantId, collectionId: target.id, data, source: input.kind })))
        .returning({ id: t.records.id });
      timings.total = Date.now() - total;
      const [cap] = await tx
        .insert(t.captures)
        .values({
          ...base,
          status: "saved",
          decision: decisionJson,
          extraction: { entries: extracted.entries },
          entries,
          confidence,
          collectionId: target.id,
          recordIds: recs.map((r) => r.id),
          timings,
        })
        .returning();
      return cap;
    });
    return { capture, collection: ctx };
  }

  timings.total = Date.now() - total;
  const capture = await saveCapture({
    ...base,
    status: "failed",
    decision: decisionJson,
    extraction: { entries: extracted.entries },
    entries,
    confidence,
    collectionId: target.id,
    error: `Not saved: ${invalid.join("; ")}.`,
    timings,
  });
  return { capture, collection: ctx };
}

/** User confirmed (possibly edited) a held capture: validate every entry again and save them together. */
export async function confirmCapture(tenantId: string, captureId: string, entries: Record<string, unknown>[]) {
  return withTenant(tenantId, async (tx) => {
    const [cap] = await tx.select().from(t.captures).where(eq(t.captures.id, captureId)).limit(1);
    if (!cap || cap.status !== "needs_confirmation" || !cap.collectionId) throw new Error("Capture is not awaiting confirmation");
    if (entries.length === 0 || entries.every(isBlankRecord)) return { ok: false as const, errors: ["Nothing to save"] };
    const fieldRows = await tx.select().from(t.fields).where(eq(t.fields.collectionId, cap.collectionId));
    const results = entries.map((data) => validateRecord(fieldRows, data));
    const errors = results.flatMap((v, n) => (v.ok ? [] : v.errors.map((e) => (entries.length > 1 ? `row ${n + 1}: ${e}` : e))));
    if (errors.length > 0) return { ok: false as const, errors };
    const values = results.map((v) => (v.ok ? v.value : {}));
    const recs = await tx
      .insert(t.records)
      .values(values.map((data) => ({ tenantId, collectionId: cap.collectionId!, data, source: cap.kind })))
      .returning({ id: t.records.id });
    const recordIds = recs.map((r) => r.id);
    await tx.update(t.captures).set({ status: "confirmed", entries: values, recordIds, error: null }).where(eq(t.captures.id, captureId));
    return { ok: true as const, recordIds };
  });
}

export async function discardCapture(tenantId: string, captureId: string) {
  return withTenant(tenantId, (tx) => tx.update(t.captures).set({ status: "discarded" }).where(eq(t.captures.id, captureId)));
}

async function saveCapture(values: typeof t.captures.$inferInsert) {
  return withTenant(values.tenantId, async (tx) => {
    const [cap] = await tx.insert(t.captures).values(values).returning();
    return cap;
  });
}

/** The names a speaker uses for their own apps and tables, as a hint for speech-to-text. Empty when there are none. */
function vocabulary(collections: CollectionCtx[]): string | undefined {
  const apps = [...new Set(collections.map((c) => c.app.name))];
  const tables = [...new Set(collections.map((c) => c.label))].filter((t) => !apps.includes(t));
  if (apps.length === 0) return undefined;
  return `Names the speaker may say: ${[...apps, ...tables].join(", ")}.`;
}

function localDate() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(new Date());
}

/** ISO 8601 with the Kuala Lumpur offset, e.g. 2026-10-01T01:38:00+08:00, so the model never converts time zones. */
function localIso(d: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kuala_Lumpur", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}+08:00`;
}
