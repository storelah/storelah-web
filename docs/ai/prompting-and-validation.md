# Prompting and validation rules

All prompt text lives under `src/prompts/` (one folder per flow, one subfolder per step, a README per folder with the order). The logic files only import it.

## The validate-and-repair loop (`generateValidatedJson` in `src/lib/ai/qwen.ts`)

1. Send system + prompt + the JSON Schema text, in JSON mode (`Output.json()` from the Vercel AI SDK with `supportsStructuredOutputs: false`).
2. Validate with Ajv against the schema, then run an optional `lint` for semantic checks.
3. On failure, append the assistant's JSON and a user turn listing the errors, ask for the corrected full object, once.
4. Throw after two attempts. Callers surface the message to the UI.

Keep the word "JSON" in every prompt: Model Studio requires it in JSON mode.

## Blueprint generation (`src/lib/ai/blueprint.ts`)

- System prompt lists field types, rules (snake_case keys, one date field with `defaultNow` per collection, currency MYR, 3 to 8 select choices with descriptions, one form per collection) and the registry schemas verbatim.
- `lintBlueprint` checks: unique keys, select fields have >= 2 choices, every collection has a date field and a form, every component config validates against the registry and references existing collections and fields with the right types (chart y over number/currency, date buckets over date fields).
- Temperature 0.3, model `QWEN_MODEL_GENERATE`.

## Extraction (`extractFields` in `src/lib/ai/pipeline.ts`)

- Schema derived from the chosen collection's non-select fields, each nullable, `additionalProperties: false`.
- Rules in the system prompt: digits for numbers including Malay numerals, plain numbers for currency, ISO dates resolved against `now` in Asia/Kuala_Lumpur, null when not mentioned, never invent.
- Temperature 0.

## Confidence

The routing confidence is the winning table's fused probability (Jev's route distribution × fill-ability × memory, `src/lib/ingest/plan.ts` `fuseRoute`), mapped per tenant through a calibration curve learnt from that tenant's capture history (`src/lib/ingest/calibration.ts`: confirmed into the held table = right, confirmed elsewhere or discarded = wrong, except a discarded hold whose reason is not the table; automatic saves not counted; a value under the gate crosses it only on its own bucket's evidence; ten buckets shrunk towards the raw value, monotone; raw with fewer than `CAPTURE_CALIBRATION_MIN` observations). The auto-save gate `CAPTURE_AUTOSAVE_THRESHOLD` (0.6) compares that calibrated value. The Qwen fallback's self-reported confidence is poorly calibrated; calibration corrects it only as history accumulates.
