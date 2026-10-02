# Capture pipeline

```
input ─▶ transcript ─▶ DECIDE ─▶ EXTRACT ─▶ VALIDATE ─▶ saved | needs_confirmation | failed
         Qwen3-ASR      Jev       Qwen        Ajv
```

Implementation: `src/lib/ai/pipeline.ts` (`runCapture`, `confirmCapture`, `discardCapture`). Route: `POST /api/capture` (multipart `audio` WAV or JSON `{ text }`, optional `appId` to restrict routing to one app).

## Stages

1. **Transcribe** (voice only). Audio is stored in S3 first (`<tenant>/captures/<timestamp>.wav`), then transcribed through OpenRouter (`OPENROUTER_STT_MODEL`, currently `microsoft/mai-transcribe-2`) when its key is set, otherwise by Qwen3-ASR; an OpenRouter failure falls back to Qwen3-ASR for that capture. No language hint on either route, so Malay/English mixing is auto-detected. Timing recorded as `timings.transcribe`, route and model in `decision.stt`.
2. **Decide.** One Jev request (the AI SDK's `experimental_evaluate`, reached directly with a TypeSafe key or through Vercel AI Gateway) with the transcript as `state` and these Choice questions, all answered in parallel: `app` (one option per app, described by its name, description and tables, plus `none_of_these`; only when several apps are in play), `table:<app>` for every app (its tables plus `none_of_these`; a yes/no gate when the app has one table), and `label:<table>:<field>` for every choice field of every table (its choices plus `not_mentioned`). The answers are walked down the chosen path, app then table then labels; every answer is stored with its full probability distribution (each sums to about 1, rounded to two decimals) in `captures.decision.answers`. Without a Jev route, Qwen answers the same questions in one JSON call with self-reported confidence and no distribution.
3. **Extract.** (Runs concurrently with Decide when there is exactly one candidate table; otherwise after it.) Qwen (`QWEN_MODEL_EXTRACT`) splits the transcript into one entry per item it describes ("ten ringgit nasi lemak and five ringgit coffee" = 2) and fills every field of each, select fields included (enum of the choices or null), with a JSON Schema `{ entries: [row] }` built from the fields, rules for Malay numerals, currency and relative dates, and `now` in Asia/Kuala_Lumpur. Repeated words are not extra rows; details said once ("all cash") apply to every row.
4. **Merge** (per entry). One entry: decision labels win for select fields. Several entries: each keeps its own extracted select values and decision labels only fill gaps. Date fields with `defaultNow` are filled when absent.
5. **Validate.** `validateRecord(fields, row)` for every entry, with coercion.
6. **Save.** There is no confirmation step. Every row that validates is inserted; a value that fails its field's rule is dropped from the row; a row with nothing usable left is skipped. The capture is `saved` (with the confidence recorded for later tuning) or `failed` with the reason (no app matched, nothing heard, no usable values). The route streams NDJSON: `{type:"transcript"}` as soon as speech-to-text returns, then `{type:"result"}`.

## What is logged per capture

`decision` (model, detected language, target with probabilities relabelled as "App › Table", per-label value/confidence/probabilities), `extraction` (raw model output), `entries` (merged, validated rows), `record_ids`, `confidence`, `status`, `error`, `timings` per stage. This is the data set for tuning the threshold and for the STT/Jev evaluation.

## Known limits

- Jev cannot extract free text or numbers; that is why Qwen extraction is a separate step. Jev's Score question is a bounded rubric, not a number.
- Jev is US-hosted; Qwen on Model Studio Singapore is in-region. Expect ~200 ms extra on the Jev hop.
- Latency target under 2 s for a 5 s clip: ASR + Jev + extraction run sequentially today. Extraction could start speculatively in parallel with Jev for the single-app case.
