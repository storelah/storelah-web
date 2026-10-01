# Capture pipeline

```
input ─▶ transcript ─▶ DECIDE ─▶ EXTRACT ─▶ VALIDATE ─▶ saved | needs_confirmation | failed
         Qwen3-ASR      Jev       Qwen        Ajv
```

Implementation: `src/lib/ai/pipeline.ts` (`runCapture`, `confirmCapture`, `discardCapture`). Route: `POST /api/capture` (multipart `audio` WAV or JSON `{ text }`, optional `appId` to restrict routing to one app).

## Stages

1. **Transcribe** (voice only). Audio is stored in S3 first (`<tenant>/captures/<timestamp>.wav`), then sent to Qwen3-ASR as a base64 data URL with `enable_itn: true` and no language hint (auto-detect handles Malay/English mixing). Timing recorded as `timings.transcribe`.
2. **Decide.** One Jev request with the transcript as `state` and these Choice questions: `target` (one option per candidate collection, described as "App › Table: description", plus `none_of_these`) and `label:<c>:<fieldKey>` for every select field of every candidate collection (options = the field's choices plus `not_mentioned`). Jev evaluates all questions in parallel, so this is one round trip. Only the chosen collection's label answers are used. Without `TYPESAFE_API_KEY`, `decideWithQwen` answers the same questions in one JSON call with self-reported confidence (less calibrated).
3. **Extract.** Qwen (`QWEN_MODEL_EXTRACT`) splits the transcript into one entry per item it describes ("ten ringgit nasi lemak and five ringgit coffee" = 2) and fills every field of each, select fields included (enum of the choices or null), with a JSON Schema `{ entries: [row] }` built from the fields, rules for Malay numerals, currency and relative dates, and `now` in Asia/Kuala_Lumpur. Repeated words are not extra rows; details said once ("all cash") apply to every row.
4. **Merge** (per entry). One entry: decision labels win for select fields. Several entries: each keeps its own extracted select values and decision labels only fill gaps. Date fields with `defaultNow` are filled when absent.
5. **Validate.** `validateRecord(fields, row)` for every entry, with coercion.
6. **Gate.** `confidence = min(targetConfidence, ...confidences of the decision labels actually used)`. If validation passes and confidence >= `CAPTURE_AUTOSAVE_THRESHOLD` (default 0.8) all records are inserted in the same transaction as the capture row (`status: saved`, `record_ids`). Otherwise the capture is stored as `needs_confirmation` with its `entries` and the UI shows a confirm card with one editable row per entry; `POST /api/captures/:id` with `{ action: "confirm", entries }` validates every row again and inserts them together.

## What is logged per capture

`decision` (model, detected language, target with probabilities relabelled as "App › Table", per-label value/confidence/probabilities), `extraction` (raw model output), `entries` (merged, validated rows), `record_ids`, `confidence`, `status`, `error`, `timings` per stage. This is the data set for tuning the threshold and for the STT/Jev evaluation.

## Known limits

- Jev cannot extract free text or numbers; that is why Qwen extraction is a separate step. Jev's Score question is a bounded rubric, not a number.
- Jev is US-hosted; Qwen on Model Studio Singapore is in-region. Expect ~200 ms extra on the Jev hop.
- Latency target under 2 s for a 5 s clip: ASR + Jev + extraction run sequentially today. Extraction could start speculatively in parallel with Jev for the single-app case.
