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
import { describeFields } from "@/lib/registry/fields";
import { isBlankRecord, validateRecord } from "@/lib/registry/validate";
import { transcribe } from "./asr";
import { askJev, jevAvailable, type ChoiceQuestion } from "./jev";
import { extractModel, generateValidatedJson } from "./qwen";

type CollectionCtx = Awaited<ReturnType<typeof listCollections>>[number];

export type LabelDecision = { value: string; confidence: number; probabilities: Record<string, number> };

export type Decision = {
  model: string;
  /** Option key -> probability for the routing question. */
  targetProbabilities: Record<string, number>;
  targetConfidence: number;
  target: CollectionCtx | null;
  /** fieldKey -> decision, only for the chosen collection's select fields. */
  labels: Record<string, LabelDecision>;
  ms: number;
};

export type CaptureInput = {
  tenantId: string;
  kind: "voice" | "text";
  text?: string;
  audio?: { buffer: Buffer; mimeType: "audio/wav" | "audio/mpeg"; mediaKey: string };
  /** Restrict routing to one app (when capturing from inside an app page). */
  appId?: string;
};

export type CaptureResult = {
  capture: t.Capture;
  collection?: { id: string; key: string; label: string; appSlug: string; appName: string; fields: t.Field[] };
};

const NONE = "none_of_these";
const UNKNOWN = "not_mentioned";

function targetKey(i: number) {
  return `c${i}`;
}

/** Builds the Jev questions for routing + every select field of every candidate collection. */
function buildQuestions(collections: CollectionCtx[]): Record<string, ChoiceQuestion> {
  const questions: Record<string, ChoiceQuestion> = {};
  const criteria: Record<string, Record<string, unknown>> = {};
  collections.forEach((c, i) => {
    criteria[targetKey(i)] = {
      what: `${c.app.name} › ${c.label}: ${c.description}`,
      fields: c.fields.map((f) => f.label).join(", "),
    };
  });
  criteria[NONE] = { what: "The entry does not belong to any of the listed tables, or is not a data entry at all." };
  questions.target = {
    type: "choice",
    instructions: "Which table should this spoken or typed entry be saved into?",
    criteria,
  };
  collections.forEach((c, i) => {
    for (const f of c.fields) {
      if (f.type !== "select" || !f.options.choices?.length) continue;
      const opts: Record<string, string> = {};
      for (const ch of f.options.choices) opts[ch.value] = ch.description ? `${ch.label}: ${ch.description}` : ch.label;
      opts[UNKNOWN] = "The entry gives no information about this.";
      questions[`label:${targetKey(i)}:${f.key}`] = {
        type: "choice",
        instructions: `If this entry is a "${c.label}" entry, what is its ${f.label}?${f.description ? ` (${f.description})` : ""}`,
        criteria: opts,
      };
    }
  });
  return questions;
}

async function decideWithJev(transcript: string, collections: CollectionCtx[]): Promise<Decision> {
  const questions = buildQuestions(collections);
  const res = await askJev(transcript, questions);
  const target = res.answers.target;
  const idx = collections.findIndex((_, i) => targetKey(i) === target.choice);
  const chosen = idx >= 0 ? collections[idx] : null;
  const labels: Record<string, LabelDecision> = {};
  if (chosen) {
    for (const f of chosen.fields) {
      const a = res.answers[`label:${targetKey(idx)}:${f.key}`];
      if (a && a.choice !== UNKNOWN) labels[f.key] = { value: a.choice, confidence: a.confidence, probabilities: a.probabilities };
    }
  }
  return {
    model: res.model,
    targetProbabilities: target.probabilities,
    targetConfidence: target.confidence,
    target: chosen,
    labels,
    ms: res.ms,
  };
}

const FallbackSchema = Type.Object(
  {
    target: Type.String(),
    target_confidence: Type.Number({ minimum: 0, maximum: 1 }),
    labels: Type.Record(Type.String(), Type.Object({ value: Type.String(), confidence: Type.Number({ minimum: 0, maximum: 1 }) })),
  },
  { additionalProperties: false },
);

/** Same questions answered by Qwen when no Jev key is configured. Self-reported confidence: less calibrated. */
async function decideWithQwen(transcript: string, collections: CollectionCtx[]): Promise<Decision> {
  const started = Date.now();
  const questions = buildQuestions(collections);
  const { value } = await generateValidatedJson<{
    target: string;
    target_confidence: number;
    labels: Record<string, { value: string; confidence: number }>;
  }>({
    model: extractModel(),
    system:
      "You classify short personal data entries. Answer every question by choosing exactly one option key from its criteria. Report a calibrated confidence between 0 and 1 for each answer.",
    prompt: `Entry: """${transcript}"""\n\nQuestions (answer key -> option keys):\n${JSON.stringify(questions, null, 1)}\n\nReturn {"target": <option key of question target>, "target_confidence": n, "labels": { "<question key starting with label:>": {"value": <option key>, "confidence": n} }}. Include every label question.`,
    schema: FallbackSchema,
    temperature: 0,
  });
  const idx = collections.findIndex((_, i) => targetKey(i) === value.target);
  const chosen = idx >= 0 ? collections[idx] : null;
  const labels: Record<string, LabelDecision> = {};
  if (chosen) {
    for (const f of chosen.fields) {
      const a = value.labels[`label:${targetKey(idx)}:${f.key}`];
      const allowed = new Set((f.options.choices ?? []).map((c) => c.value));
      if (a && allowed.has(a.value)) labels[f.key] = { value: a.value, confidence: a.confidence, probabilities: { [a.value]: a.confidence } };
    }
  }
  return {
    model: `qwen-fallback:${env.dashscope().extractModel}`,
    targetProbabilities: { [value.target]: value.target_confidence },
    targetConfidence: value.target_confidence,
    target: chosen,
    labels,
    ms: Date.now() - started,
  };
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
  const { value, attempts } = await generateValidatedJson<{ entries: Record<string, unknown>[] }>({
    model: extractModel(),
    system: `You extract structured rows from one short spoken or typed entry, which may mix Malay and English (Manglish).
One row per distinct item, purchase, workout set or event the entry describes: "ten ringgit nasi lemak and five ringgit coffee" is 2 rows. Words repeated by the speaker ("coffee. Coffee.") are not extra rows. One item = one row.
Details said once for all items ("all paid cash", "yesterday") apply to every row.
Rules: numbers as digits (lima puluh = 50, "two fifty" for a price = 2.50, "60 kilos" = 60); currency amounts as plain numbers without symbols;
dates as ISO 8601 (date: YYYY-MM-DD, datetime: YYYY-MM-DDTHH:mm:ss+08:00) resolved relative to now = ${now} (already Asia/Kuala_Lumpur local time; "esok" = tomorrow, "semalam" = yesterday, "tadi" = earlier today);
if the entry does not say when, return null for date fields (the system fills in now); for a choice field pick one of the allowed values or null; use null for any field the entry does not mention; never invent values. For a free-text "item" or "name" field, use the words from the entry as spoken.`,
    prompt: `Table: ${collection.label} (${collection.description})\nFields:\n${describeFields(collection.fields)}\n\nEntry: """${transcript}"""\n\nReturn {"entries": [ ...one object per row... ]}.`,
    schema,
    temperature: 0,
  });
  return { entries: value.entries, ms: Date.now() - started, attempts };
}

export async function runCapture(input: CaptureInput): Promise<CaptureResult> {
  const timings: Record<string, number> = {};
  const total = Date.now();
  let transcript = input.text?.trim() ?? "";
  let language: string | undefined;

  if (input.kind === "voice") {
    if (!input.audio) throw new Error("voice capture needs audio");
    const tr = await transcribe(input.audio.buffer, input.audio.mimeType);
    transcript = tr.text;
    language = tr.language;
    timings.transcribe = tr.ms;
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

  const collections = await listCollections(input.tenantId, input.appId);
  if (collections.length === 0) {
    return { capture: await saveCapture({ ...base, status: "failed", error: "No app to save into yet.", timings }) };
  }

  const decision = jevAvailable() ? await decideWithJev(transcript, collections) : await decideWithQwen(transcript, collections);
  timings.decide = decision.ms;
  const decisionJson = {
    model: decision.model,
    language,
    target: decision.target ? { collectionId: decision.target.id, key: decision.target.key, label: decision.target.label } : null,
    targetConfidence: decision.targetConfidence,
    targetProbabilities: labelProbabilities(decision.targetProbabilities, collections),
    labels: decision.labels,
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
  const extracted = await extractEntries(transcript, target);
  timings.extract = extracted.ms;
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

  const validations = proposed.map((row) => validateRecord(target.fields, row));
  const tidy = (e: string) => e.replace(/^\//, "").replace("must have required property", "needs").replace(/'/g, "");
  const invalid = validations.flatMap((v, n) => (v.ok ? [] : v.errors.map((e) => (single ? tidy(e) : `row ${n + 1}: ${tidy(e)}`))));
  const labelConfidences = [...usedLabels].map((k) => decision.labels[k].confidence);
  const confidence = Math.min(decision.targetConfidence, ...labelConfidences);
  const autosave = invalid.length === 0 && confidence >= env.captureAutosaveThreshold();
  const entries = validations.map((v, n) => (v.ok ? v.value : proposed[n]));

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
    status: "needs_confirmation",
    decision: decisionJson,
    extraction: { entries: extracted.entries },
    entries,
    confidence,
    collectionId: target.id,
    error:
      invalid.length === 0
        ? `Confidence ${(confidence * 100).toFixed(0)}% is below the auto-save threshold of ${(env.captureAutosaveThreshold() * 100).toFixed(0)}%.`
        : `Invalid: ${invalid.join("; ")}.`,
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

/** Replace opaque option keys (c0, c1) with "App › Table" labels for the audit trail. */
function labelProbabilities(probs: Record<string, number>, collections: CollectionCtx[]) {
  const out: Record<string, number> = {};
  for (const [k, p] of Object.entries(probs)) {
    const i = collections.findIndex((_, idx) => targetKey(idx) === k);
    out[i >= 0 ? `${collections[i].app.name} › ${collections[i].label}` : k] = p;
  }
  return out;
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
