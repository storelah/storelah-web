# Capture pipeline

```text
input ─▶ transcript ─▶ PARSE ─▶ DECIDE ─▶ BUILD (fast path) ─────────────┐
         STT           rules    Jev      parsers + Jev labels            ├─▶ VALIDATE ─▶ saved | needs_confirmation | failed
                                  └────▶ EXTRACT (Qwen, only if needed) ─┘    Ajv
```

Implementation: `src/lib/ai/pipeline.ts` (`runCapture`, `confirmCapture`, `discardCapture`), with the model-free parts in `src/lib/ingest/` (shared with the voice agent). Route: `POST /api/capture` (multipart `audio` WAV or JSON `{ text }`, optional `appId` to restrict routing to one app), processed in the background (see [Background processing](#background-processing)).

## `runCapture(input)`

Required: `tenantId`, `kind`, `text` or `audio { buffer, mimeType, mediaKey }`. Optional:

| field | meaning |
| --- | --- |
| `appId` | route only into this app's tables |
| `onTranscript(text, language)` | called as soon as speech-to-text returns |
| `captureId` | write the outcome into this existing `captures` row (status `processing`) instead of inserting one |
| `audio.upload` | store the audio at `mediaKey` from inside the pipeline, in parallel with transcription |
| `audio.uploaded` | a caller-started upload promise; awaited only before the capture row is written |
| `persist: false` | run every model step, write nothing (no records, no capture row, no upload) and return the would-be capture with a `dry-run-…` id (benchmarks, evals) |
| `onStage(name, ms)` | each stage's duration as it is measured (same names as `timings`) |
| `onStageStart(stage, detail)` | each step as it STARTS (see [Current step](#current-step)); the job writes it to the row |
| `sttRoute` | `qwen` / `openrouter` / `auto` for this capture (overrides `STT_ROUTE`) |

## Stages

0. **Schema.** `listCollectionsCached` (`src/lib/apps.ts`) keeps each tenant's apps, tables and fields in process for `CAPTURE_SCHEMA_CACHE_MS` (45 s). Every write path in this process drops it at once (`invalidateTenantSchema` in `apps.ts` deleteApp/updateAppAppearance, `schema-edit.ts` addField/removeField, `blueprint.ts` applyBlueprint); writes from other processes are picked up when it expires. Timing `listCollections` (0 ms when warm), `listCollectionsCached` 1/0.
1. **Transcribe** (voice only), in parallel with storing the audio when the pipeline uploads it (`timings.storage`). `STT_ROUTE=auto` (default): OpenRouter (`OPENROUTER_STT_MODEL`, e.g. `microsoft/mai-transcribe-2`) when its key is set, else Qwen3-ASR; an OpenRouter failure falls back to Qwen3-ASR. `STT_ROUTE=qwen` forces Qwen3-ASR, `STT_ROUTE=openrouter` forces OpenRouter (still with the fallback). The apps' and tables' names go to either route as vocabulary ("Names the speaker may say: …"). **Vocabulary echo:** on noise or a near-silent clip the ASR can return that hint as the transcript; `stripVocabularyEcho` (`src/lib/ingest/vocab-echo.ts`) removes any run of ≥ 3 of the names in list form (any order, case and punctuation ignored) from the transcript, and one that was nothing else (or only filler) fails as "Nothing was heard." The voice agent applies the same function to every realtime STT transcript (`agent/speech/qwen-stt.ts`; see `agent/README.md`, "Echo and noise"). No language hint, so Malay/English mixing is auto-detected. Route and model in `decision.stt`.
2. **Parse.** `src/lib/ingest/parse.ts` (the voice agent's parsers, one module for both): amounts (RM15, "twelve bucks", "lima ringgit", "45 hinggit"), numbers, quantities with units, dates and times in English and Malay ("semalam", "esok", "isnin lepas"). Stored as `decision.parsed`. Timing `parse`.
3. **Decide.** One Jev request with the transcript as `state` and these Choice questions, answered in parallel: `intent` (see [Intent & handoff](#intent--handoff)), `app` (only when several apps are in play), `table:<app>` for every app (its tables plus `none_of_these`), `label:<table>:<field>` for every select field of every table (plus `not_mentioned`), and `pick:amount` / `pick:date` when the parser found several amounts or dates. "None of these" is worded narrowly: never for a wish, a to-do or a plain money statement ("Jeff owes me 1000 ringgit", "invoice for the logo"). Without a Jev route (or when Jev fails) Qwen answers the same questions. Timing `decide`.
4. **Build or extract** (`src/lib/ingest/record.ts`, `plan.ts`). For one item the fast path builds the row without a model: currency/number/date fields from the parsed values (Jev's pick when several), select fields from the label answers (≥ `CAPTURE_T_LABEL`), the first text field from the cleaned transcript span (values, fillers, the leading command and "bayar cash"-style label phrases cut out), date fields with `defaultNow` filled. The Qwen extraction LLM runs only when the fast path is not good enough (`decision.extractReason`):
   - several items: two or more amounts, two quantities in one unit, or a list word ("and", "dan", "also", "each") outside the values;
   - an amount Jev could not confidently pick (`CAPTURE_T_PICK`), two dates likewise;
   - the table has two or more money fields, or two or more text fields with more than a name left over;
   - the leftover words are longer than `CAPTURE_SPAN_WORDS` (8) for an item/title field, `CAPTURE_NOTE_WORDS` (40) for a notes-like field;
   - a value went into no field while a numeric field is still empty; nothing at all was filled; a required field is missing.
   When the reason does not depend on Jev's answers (several items, text, an unplaced value) the extraction starts **speculatively** before Jev, on the only table or the table this tenant saved into last; it is used when Jev picks that table and discarded otherwise. `decision.extractPath`: `fast`, `llm-speculative`, `llm`, or `fast-fallback` (the LLM failed and the fast-path row was kept). With several rows each keeps its own select values and Jev's labels fill gaps; with one row Jev's labels win. Timings: `extract` (build or LLM ms), `extractWait` (decision → rows, the critical-path share), `extractLlm`, `extractOverlapped`, `extractDiscarded`, `extractAttempts`.
5. **Validate.** `validateRecord(fields, row)` with coercion; a value its field rejects is dropped, a row with nothing usable is skipped.
6. **Outcome.**
   - The intent is a question, a correction or chit-chat and Jev is sure: **handed_off** before step 4 (see [Intent & handoff](#intent--handoff)).
   - A table was chosen and rows validate: **saved** (no confirmation step), records and capture in one transaction.
   - "None of these" won but the entry is probably real: the best real table (P(app) × P(table)) got ≥ `CAPTURE_RESCUE_TABLE` (0.2), or the utterance looks like an entry (an amount, a quantity, a date or a number, and not a question) and the best table got ≥ `CAPTURE_RESCUE_FLOOR` (0.05): **needs_confirmation**, with `collectionId` and `entries` set for the top table and `decision.suggestions` holding the top two tables (see below).
   - Otherwise **failed**: nothing heard, chit-chat, no app yet, nothing usable.

## Intent & handoff

The web capture keeps its fast path for data, and hands everything else to the voice agent, which replies by voice as on `/voice`.

- **Question.** `intent` is asked in the same Jev request as routing (no extra latency), with the voice agent's own options and criteria, shared in `src/lib/ingest/intent.ts` (`ingest | query | ingest_and_query | correction | other`; the agent's router asks the identical question).
- **Rule** (`captureIntent`). `decision.intent = { choice, probabilities (every intent), confidence, handoff }`, `handoff` = `choice ≠ ingest` AND P(choice) ≥ `CAPTURE_T_HANDOFF` (0.6). Unsure means normal ingestion, so data never loses the fast path. Without Jev the Qwen fallback answers it too (P = its confidence).
- **Early write.** The pipeline calls `onIntent` as soon as Jev answers, before building or extracting; the job writes `decision = { intent }` to the row (only while it is `processing`), so a poll sees it about as soon as the transcript. The full decision replaces it at the end.
- **Per intent, when `handoff` is true** (`handoffAction`):
  - `query`, `other`, `correction`: status **`handed_off`**, `error` null, nothing written, no extraction (a speculative extraction already running is discarded, `timings.extractDiscarded`). The voice agent answers, or for a correction undoes / changes / moves the user's most recent saved entry itself.
  - `ingest_and_query`: ingested exactly as before (saved / needs_confirmation / failed) and `handoff` stays true, so the dock also opens the voice reply for the question.
  - `handoff` false: unchanged behaviour.
- **Status.** `handed_off` is final (the outbox stops polling: `isFinal` is "not processing"). `captures.status` has no check constraint, so no migration.
- **GET `/api/captures/:id`** returns a top-level `intent` (the object above, null until Jev answered), `stage` and `stageDetail` (see [Current step](#current-step)) and `transcript` (what was heard, as soon as speech-to-text returned it; null before) next to `capture` (status, transcript) and `collection`.
- **No choice to make.** When a poll brings `intent.handoff: true` the dock opens the voice channel at once (`handoffPlan` in `src/lib/audio/handoff.ts`): no countdown, no menu, nothing to tap. An entry plus a question still being saved connects the channel now and is sent once its final status says whether it was saved. The only control is **End** on the voice panel. Captures reported on a later visit are not handed over on their own; their card offers "Answer by voice".
- **Force ingest (unused by the dock)**: `POST /api/captures/:id { action: "ingest" }` re-runs the pipeline on the transcript with the intent ignored (`ignoreIntent`: stored as `{ …, handoff: false, forced: true }`), into the same row, and answers with the capture view. Idempotent: only a `handed_off` row runs; the claim `handed_off → processing` lets one of two taps run it, the other gets the view as it is; a run that throws puts the row back to `handed_off` (rule in `src/lib/ingest/jobs.ts` `forceIngest`, Postgres in `capture-jobs.ts`). A voice capture keeps its `media_key` and is not transcribed again.
- **Voice agent.** The dock calls the agent's `ingest.submit_text` RPC with `{ text, capture_id, intent, already_saved }`; the agent checks the capture is the caller's, speaks an acknowledgement at once, then answers (no Jev call) or runs the correction (`agent/README.md`, "Handed-off web captures").
- **Activity ring** (`src/components/ActivityRing.tsx`, rules in `src/lib/audio/activity.ts`). The Animate UI radial menu as a read-only status display (`interactive={false}`: no menu, no focus, pointer-events off, `role="status"`) stacked above the record button (above the voice panel when it is open, clear of the capture cards and the waveform). Wedges: Listening, Thinking, Reading your data, Saving, Replying, Fixing; every activity going on is lit with a gentle pulse; the centre shows one live line and the intent split ("Question 82% · Entry 14%"). Sources: recording (after the 250 ms tap threshold) → Listening; the job's `captures.stage` → Thinking (transcribing, deciding) or Saving (extracting, saving); filed → "Saved to X" steady for 1.2 s, then it fades. A hand-off follows the voice agent's `agent.activity` stream (falling back to `lk.agent.state`, plus the page's own speech with the browser voice) until it has replied and gone quiet for 1.2 s, or the channel ends. It is shown for every capture (one consistent place to see what the agent does) and delays nothing: it only reads state the capture already has. Dev only: `?activity-demo` cycles every state, `?activity-demo=thinking,reading` holds one.
- **Current step**: see [Current step](#current-step). The dock polls a just-recorded capture every 450 ms for its first 6 s (then 700 ms →, as before) so the ring keeps up.
- **Latency.** `handoff.web`: POST /api/capture handler entry → the intent with `handoff` written to the row (server side). `voice.capture_reply` (agent): RPC received → first audio. A handed-off capture is not counted as `ingest.web_*`.

## Current step

What the server is doing on a `processing` capture, true and specific, so the card never says "Deciding which app" while it is still transcribing. The pipeline reports each step when it STARTS (`onStageStart(stage, detail)`), in the order of `src/lib/ingest/stages.ts` (`stagePlan`, the pure planner, tested in `agent/tests/capture-stages.test.ts`):

```
voice:  transcribing ─▶ understanding ─┬─▶ filing {table, app} ─▶ [extracting] ─▶ saving
text:                   understanding ─┤
                                       └─▶ handing_off
```

| stage | what runs | `stageDetail` |
| --- | --- | --- |
| `uploading` | the browser sending the recording (client-side only: the job does not exist yet) | |
| `transcribing` | speech-to-text (voice only, not on a forced re-run) | |
| `understanding` | the single Jev request: intent, table and labels together | |
| `filing` | the table is chosen (or, for a held capture, the closest one); the entry is built | `{ table: "Expenses", app: "Money" }` |
| `extracting` | only when the LLM fills the entry in (the fast path skips it) | same table |
| `saving` | the records and the capture row are written | same table |
| `handing_off` | the intent is not plain ingestion: nothing is written, the voice agent replies | |

A capture that ends without saving stops where it was (nothing heard: after `transcribing`; no table: after `understanding`; held for confirmation: after `filing`/`extracting`); its final status says the rest. Storage: `captures.stage` (migration `0020_capture_stage`) and `captures.stage_detail` jsonb (`0021_capture_stage_detail`), written by the job with one UPDATE by id per step, guarded on `processing`, fire-and-forget and chained per capture so a step never lands before the one it follows; the final write sets both back to null. Rows written by an older job may hold `deciding` / `handed_off`; the view reads them as `understanding` / `handing_off`. The timing keys (`timings.decide`, latency step `capture.decide`, shown as "Capture · understand (Jev)") are unchanged so the latency history stays continuous.

## Held captures (`needs_confirmation`)

`decision.suggestions: CaptureSuggestion[]` (at most two, best first): `{ collectionId, key, label, appId, appName, appSlug, probability, entries }`, where `entries` is the entry as it would be saved into that table (the first one with the LLM when needed). `decision.rescued: { best, looksLikeEntry, extractPath, extractReason? }`. `capture.collectionId` / `capture.entries` / the result's `collection` are the first suggestion, so the existing confirm card works unchanged. To file it in the other table: `POST /api/captures/:id { action: "confirm", entries, collectionId }`, where `collectionId` must be one of the suggestions.

## Background processing

Sending an entry never waits for transcription or filing, and the entry is processed even if the tab is closed or the browser is killed right after.

```text
browser                                         server
───────                                         ──────
record / type
  └▶ outbox (IndexedDB, idempotency key) ─────┐
     card "sending" at once                   │  POST /api/capture  (keepalive when ≤ 60 KB; retried with backoff)
                                              └▶ audio → S3, captures row status "processing" (client_key unique)
                                                 ◀── 202 { captureId }       (ack.web_capture timed here)
     card "thinking", outbox item = uploaded     after(): capture job queue (in process, CAPTURE_JOB_CONCURRENCY)
     poll GET /api/captures/:id                    claim (attempts+1) → runCapture({ captureId }) → row updated
       700 ms → 1.5 s → 3 s → 10 s, paused           saved | needs_confirmation | failed
       while the tab is hidden                     (ingest.web_voice / ingest.web_text timed here)
     result → card filed / failed, outbox item deleted, `capture:changed` → Logs refreshes
```

**Server** (`src/app/api/capture/route.ts`, `src/lib/ingest/jobs.ts` queue and rules, `src/lib/ingest/capture-jobs.ts` Postgres store and processing step).

- The route stores the audio in S3 *before* acknowledging (once the browser hears 202 it drops its copy), inserts the `captures` row with status `processing`, `client_key`, `app_id` and `user_id`, and returns `202 { captureId }`. A second upload with the same `key` gets `200` and the same `captureId`; nothing is stored twice (unique index on `(tenant_id, client_key)`).
- The job runs in an in-process queue, not in the request, so a client disconnect cannot cancel it. The route registers the job's promise with `after()` only so that a graceful shutdown (`SIGTERM` on a Railway deploy) waits for running jobs, which `next start` does for pending `after()` work.
- A job **claims** the row (`attempts = attempts + 1`, `updated_at = now()` where `status = 'processing' and attempts = <expected>`), so two instances or two sweeps never start the same attempt. A thrown attempt (network, provider outage) is retried in place after 2 s, 4 s … up to `CAPTURE_JOB_MAX_ATTEMPTS` (3), then the row is `failed` with the reason. A capture the pipeline could not file (nothing heard, no app) is not an error: it is a finished `failed` capture.
- **Resume.** `src/instrumentation.ts` (`register`, Node.js runtime only, not during `next build`) starts a sweep 5 s after boot and every minute after: every `processing` row untouched for `CAPTURE_JOB_STALE_MS` (3 min) is scheduled again (the audio is read back from S3), or failed once it has used every attempt. `CAPTURE_JOBS_DISABLED=true` turns the sweep off.
- `runCapture` is called with `captureId` and writes its outcome into that row (one row per entry, the id the browser already has). Stage timings become latency steps: `capture.list_collections`, `capture.transcribe`, `capture.storage`, `capture.parse`, `capture.decide`, `capture.extract`, `capture.extract_wait`.
- A held capture (`needs_confirmation`) opens in the Logs entry card as the confirm card (`CaptureResult`): with two `decision.suggestions` it shows both tables with their probability, the first selected; one tap switches to the second (its rows from `suggestions[1].entries`, its fields from `GET /api/captures/:id` → `suggestionFields`), and Save posts `{ action: "confirm", entries, collectionId }`.
- The transcript is written to the row as soon as speech-to-text returns, so a poll shows what was heard before the result.
- Usage: the job runs inside the request's usage context (a resumed job gets a fresh one with the row's `user_id`), so model calls are billed to the user as before.

**Browser** (`src/lib/audio/outbox-core.ts` rules, `outbox.ts` IndexedDB and service worker registration, `capture-queue.ts` the controller, `CaptureDock.tsx` the cards, `public/capture-sw.js`).

- Every entry is written to the outbox (IndexedDB `storelah-capture` / `outbox`, the WAV as an ArrayBuffer) before any network. Its random key is the idempotency key.
- Upload answers: 200/202 → `uploaded` (audio dropped, `captureId` kept); network error, 408, 429, 5xx → retried after 1 s, 2 s, 4 s … 60 s, and at once when `online` fires; 401/403 → kept, sent on the next open once signed in; other 4xx → shown as not saved and dropped.
- `resume()` runs when the dock mounts, when the connection returns and when the tab becomes visible: unsent items are sent, uploaded-but-unfinished items get their card back and are polled. That is how captures that finished while the person was away are reported (card marked "While you were away"). The Logs page and an app's Recordings view refresh on `capture:changed`, on becoming visible, and every 3 s while any row is `processing`.
- Items older than 7 days are dropped from the outbox.

**What survives what**

| Failure | Outcome |
| --- | --- |
| Tab closed or browser killed **during** the upload | The entry is in IndexedDB. Chromium: Background Sync wakes the service worker (even with no tab open, while the browser runs) and it sends the item once the page's 30 s lease has run out. Safari, iOS, Firefox: sent the next time the app is opened. Small bodies (typed entries, up to ~1.8 s of audio) use `keepalive` and usually complete anyway. The idempotency key prevents a duplicate if the first upload did land. |
| Tab closed **after** the 202 | Nothing lost: the server processes it regardless. On the next open the dock shows its result; Logs shows the row. |
| Offline when recording | Kept in the outbox, the card says "Waiting for a connection"; sent on `online`, by Background Sync, or on the next open. |
| Server restart or deploy mid-processing | Graceful `SIGTERM`: `next start` drains pending `after()` work. Hard crash: the row stays `processing`; the boot sweep reprocesses it from the S3 audio (3 attempts in total, then `failed` with the reason). |
| Server crash before the 202 | The browser saw no answer and retries with the same key; if the row was in fact created it gets the same `captureId`. |
| Provider outage (ASR, Jev, Qwen) | The attempt throws, is retried with backoff, then `failed` with the last error. |

**Browser support.** IndexedDB outbox and resend-on-open: every current browser (in-memory fallback where IndexedDB is unavailable, e.g. some private modes; there a tab closed before the upload finishes loses the entry). Background Sync: Chrome, Edge, Opera, Samsung Internet, Chrome on Android. Not Safari (macOS, iOS) or Firefox: they rely on resend-on-open and `keepalive`.

**Latency.** `ack.web_capture` is the handler time to the 202 (upload received, S3 put, row inserted): what the person waits before they can carry on. It is deliberately not under `ingest.*`, so the dashboard's ingestion figure stays end-to-end processing time (`ingest.web_voice` / `ingest.web_text`: request start → job finished, queue wait included; a resumed job is timed from its attempt).

## What is logged per capture

`decision` (model, language, STT route, target with probabilities relabelled as table names, labels, every answer with its distribution, parsed values, extract path and reason, suggestions), `extraction` (the LLM's raw rows, or `{ fast: row }`), `entries`, `record_ids`, `confidence`, `status`, `error`, `timings` (`listCollections`, `storage`, `transcribe`, `parse`, `decide`, `extract`, `extractWait`, `total`, …).

## Tunables (env)

`STT_ROUTE` (auto), `CAPTURE_SCHEMA_CACHE_MS` (45000, 0 = off), `CAPTURE_T_HANDOFF` (0.6), `CAPTURE_T_LABEL` (0.5), `CAPTURE_T_PICK` (0.6), `CAPTURE_RESCUE_TABLE` (0.2), `CAPTURE_RESCUE_FLOOR` (0.05), `CAPTURE_SPAN_WORDS` (8), `CAPTURE_NOTE_WORDS` (40), `CAPTURE_TIME_ZONE` (Asia/Kuala_Lumpur). Defined in `src/lib/ingest/config.ts`.

## Expected latency (warm process, after the audio arrives)

| path | critical path | typical |
| --- | --- | --- |
| text, fast path | parse + Jev | ~0.4 s |
| text, LLM (speculation hit) | max(Jev, Qwen) | ~1.7 s |
| text, LLM (no speculation / miss) | Jev + Qwen | ~2.2 s |
| voice | add STT: Qwen3-ASR ~0.8 s, OpenRouter mai-transcribe-2 ~2.9 s | fast path ~1.2 s with Qwen3-ASR |

Measured before this change: ~1.5 s of pre-work (awaited S3 put, uncached schema), STT 1.8 s, Jev 0.4 s, Qwen 1.8 s, sequential.

## Known limits

- Jev cannot extract free text or numbers; the parsers and the transcript span do, and the LLM where they cannot.
- A discarded speculative extraction is still paid for (logged under the `extract` step).
- Jev is US-hosted; Qwen on Model Studio Singapore is in-region.
