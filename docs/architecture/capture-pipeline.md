# Capture pipeline

```text
input ─▶ transcript ─▶ PARSE ─▶ DECIDE ─▶ BUILD (fast path) ─────────────┐
         STT           rules    Jev      parsers + Jev labels            ├─▶ VALIDATE ─▶ saved | needs_confirmation | failed
                                  └────▶ EXTRACT (Qwen, only if needed) ─┘    Ajv
```

Implementation: `src/lib/ai/pipeline.ts` (`runCapture`, `confirmCapture`, `discardCapture`), with the model-free parts in `src/lib/ingest/` (shared with the voice agent). Route: `POST /api/capture` (multipart `audio` WAV or JSON `{ text }`, optional `appId` to restrict routing to one app), processed in the background (see [Background processing](#background-processing)).

Context the pipeline derives for itself, for any app (the tenant's locale, the schema's table cards and key terms, memory of past captures, per-tenant calibration, value clean-up, decimal recovery and dedup), and how those parts fit together: `docs/AI-ENGINEERING/INGEST-INTELLIGENCE.md`. In short: the tenant's currency, time zone and locale (`src/lib/ingest/locale.ts`, adopted from the device's `x-locale` / `x-time-zone` on its first capture, stored as `decision.locale`) drive the parser, the extraction prompt, the key terms and the homophone repair; after extraction, `src/lib/ingest/values.ts` cleans text values, splits "X and Y, N each", recovers a dropped decimal point on voice captures (`decision.decimalsRecovered`) and settles the identical entry accepted within `CAPTURE_DEDUP_WINDOW_MS` (10 s) of one saved into the same table onto the earlier one (`decision.duplicateOf`; a double tap, never a similar entry or one a minute later).

## `runCapture(input)`

Required: `tenantId`, `kind`, `text` or `audio { buffer, mimeType, mediaKey }`. Optional:

| field | meaning |
| --- | --- |
| `appId` | route only into this app's tables |
| `onTranscript(text, language)` | called as soon as speech-to-text returns |
| `captureId` | write the outcome into this existing `captures` row (status `processing`) instead of inserting one |
| `audio.upload` | store the audio at `mediaKey` from inside the pipeline, in parallel with transcription |
| `audio.uploaded` | a caller-started upload promise; awaited only before the capture row is written. The caller owns its durability (the route answers 500 and the browser's retry stores the bytes again), so a failure is logged (and recorded as `decision.storageError` on a capture that reaches a decision) and the media key is kept |
| `persist: false` | run every model step, write nothing (no records, no capture row, no upload) and return the would-be capture with a `dry-run-…` id (benchmarks, evals) |
| `onStage(name, ms)` | each stage's duration as it is measured (same names as `timings`) |
| `onStageStart(stage, detail)` | each step as it STARTS (see [Current step](#current-step)); the job writes it to the row |

## Stages

0. **Schema.** `listCollectionsCached` (`src/lib/apps.ts`) keeps each tenant's apps, tables and fields in process for `CAPTURE_SCHEMA_CACHE_MS` (45 s). Every write path in this process drops it at once (`invalidateTenantSchema` in `apps.ts` deleteApp/updateAppAppearance, `schema-edit.ts` addField/removeField, `blueprint.ts` applyBlueprint); writes from other processes are picked up when it expires. Timing `listCollections` (0 ms when warm), `listCollectionsCached` 1/0.
1. **Transcribe** (voice only), in parallel with storing the audio when the pipeline uploads it (`timings.storage`). OpenRouter only (`OPENROUTER_STT_MODEL`, default `x-ai/grok-stt-1.0`; Qwen3-ASR is never used for captures). Parallel and hedged (`src/lib/ai/asr.ts`): two requests at once, ~2.2 s each on a short clip, a hedge at ~1.0 s while neither has answered (first non-empty answer wins, the others are aborted), an empty transcript counts as a failed attempt and two of them end the grok attempts, at most 3 paid grok requests per attempt (a job retry after a thrown failure transcribes again). **Key terms (on by default):** the first request carries the tenant's own vocabulary as xAI key terms (`provider.options.xai.keyterm`, at most 100): app and table names, select option labels, the spoken names of their currencies and their number fields' units, then the short values and words they write most in their recent records (`src/lib/ingest/keyterms.ts`, cached per tenant, `CAPTURE_KEYTERMS_CACHE_MS`, frequent words read in the background). The parallel request and the hedge go plain, so a hint that makes grok return nothing costs no wait; a plain answer that comes first waits up to `OPENROUTER_STT_HINT_GRACE_MS` (150 ms) for the hinted one. Transcription starts at once with the cached terms; only a tenant's first voice capture in a process waits for its names, at most `CAPTURE_KEYTERMS_WAIT_MS` (150 ms). Measured 2026-10-18 (14 clips × 2, interleaved, 57 terms): STT p50 596 ms without the hint, 589 ms with it, the hinted answer won 28 of 28. `OPENROUTER_STT_KEYTERMS=false` turns it off. **Empty transcript:** when every grok request came back empty, the capture fails with "Couldn't hear that — try again"; there is no second speech-to-text vendor (ADR-002). Any other speech-to-text failure (429s, an outage, timeouts, a missing key) is thrown, so the job retries it with backoff (see What survives what). **Vocabulary echo:** on noise or a near-silent clip the ASR can return that hint as the transcript; `stripVocabularyEcho` (`src/lib/ingest/vocab-echo.ts`) removes any run of ≥ 3 app or table names in list form (any order, case and punctuation ignored), and any run of ≥ 4 key terms in the order they were sent, and a transcript that was nothing else (or only filler) fails as "Nothing was heard." **Number homophones:** when the tenant has a number or currency field, `repairNumberHomophones` (`src/lib/ingest/homophones.ts`) turns "tree", "free", "won", "ate" and (more strictly) "for", "to", "too" into numbers only before a currency word, a scale word or one of the tenant's units ("tree ringgit", "to hundred", "for reps"), never after an article, never "for"/"to" before a time unit or in a conversion; ordinary sentences are left alone. No language hint, so Malay/English mixing is auto-detected. `decision.stt`: `route`, `model`, `attempts` (paid requests), `hedged`, `keyterms` (sent with the winning request), `homophones` (`"tree->three"`, …) when any were repaired, and `failures` (internal codes) when the clip came back empty.
2. **Parse.** `src/lib/ingest/parse.ts` (the voice agent's parsers, one module for both): amounts (RM15, "twelve bucks", "lima ringgit", "45 hinggit"), numbers, quantities with units, dates and times in English and Malay ("semalam", "esok", "isnin lepas"). Stored as `decision.parsed`. Timing `parse`.
3. **Memory** (`src/lib/ingest/memory.ts`). Context from the person's own data, no model call: the newest rows of every table (1–2 per table, read while speech-to-text runs; none past 20 tables) and their past saved or confirmed captures that read most like this one (pg_trgm `similarity` ≥ 0.2 on `captures.transcript`, GIN index from migration 0004; a capture the person confirmed or corrected is strong memory). Waited for at most `CAPTURE_MEMORY_BUDGET_MS` (150; a slower read is dropped for that capture), ~3–10 ms on the test database. Stored as `decision.memory` (transcript, table, similarity, strong). Timing `memory`. `CAPTURE_MEMORY=false` turns it off.
4. **Decide.** One Jev request and these Choice questions, answered in parallel: `route`, ONE question over every table of every app plus `none_of_these`; `label:<table>:<field>` for every select field of every table (plus `not_mentioned`, and the values the person's similar past entries had); and `pick:amount` / `pick:date` when the parser found several amounts or dates. Each table is offered as a **card** written from its schema alone (`DECIDE/cards.ts`: "a money amount in EUR (Fee); State: one of Open, Paid; a short text (Client)", cached with the schema) plus its newest rows. The `state` is the transcript, preceded by the similar past entries ("… went to Charges (Ledger app): Client "Initech", Fee 250 (confirmed by the person)") when there are any. No app- or domain-specific examples in the wording; "None of these" is narrow: greetings, questions to the assistant, tests, a subject no table records; never for a short, verbless statement of a value. Without a Jev route (or when Jev fails) Qwen answers the same questions (its route answer becomes the choice at its confidence with the rest spread evenly). Then, in code (`resolve`):
   - **fused route** (`plan.ts` `fuseRoute`): each table's Jev probability × fill-ability factor (1 + `CAPTURE_FILL_WEIGHT` × (fill − 0.5); fill = how well the table's fields take the parsed values and leftover words, `fillability`) × memory factor (1 + `CAPTURE_MEMORY_WEIGHT` × the table's share of similar past entries); "none of these" × `CAPTURE_NONE_DISCOUNT` (0.35) when the words carry values and some table takes all of them, and × (1 − best memory share / 2); renormalised. Stored as `decision.route` (`jev`, `fill`, `memory`, `fused`, `noneDiscounted`).
   - **calibration** (`src/lib/ingest/calibration.ts`): the winner's fused probability (`decision.rawConfidence`) mapped through the tenant's own curve, learnt from its captures of the last 180 days (confirmed into the table it was held under = right; confirmed into another table or discarded = wrong; automatic saves, routed holds for details and failures not counted; a raw value under the gate crosses it only when its own bucket's rate does), ten buckets shrunk towards the raw value by `CAPTURE_CALIBRATION_PRIOR` (8) and made monotone; the raw value below `CAPTURE_CALIBRATION_MIN` (20) observations. One aggregate query per tenant, cached `CAPTURE_CALIBRATION_CACHE_MS` (10 min), started with the schema read. Stored as `decision.calibration`; the result is `decision.targetConfidence`.
   Timing `decide`.
5. **Build or extract** (`src/lib/ingest/record.ts`, `plan.ts`). For one item the fast path builds the row without a model: currency/number/date fields from the parsed values (Jev's pick when several), select fields from the label answers (≥ `CAPTURE_T_LABEL`), the first text field from the cleaned transcript span (values, fillers, the leading command and "bayar cash"-style label phrases cut out), date fields with `defaultNow` filled. The Qwen extraction LLM runs only when the fast path is not good enough (`decision.extractReason`):
   - several items: two or more amounts, two quantities in one unit, or a list word ("and", "dan", "also", "each") outside the values;
   - an amount Jev could not confidently pick (`CAPTURE_T_PICK`), two dates likewise;
   - the table has two or more money fields, or two or more text fields with more than a name left over;
   - the leftover words are longer than `CAPTURE_SPAN_WORDS` (8) for an item/title field, `CAPTURE_NOTE_WORDS` (40) for a notes-like field;
   - a value went into no field while a numeric field is still empty; nothing at all was filled; a required field is missing.
   The extraction prompt gets the person's similar past entries in that table and its newest rows as reference for their wording, units and choices (`memory.ts` `extractContext`), with the instruction never to copy a value the entry does not say.
   When the reason does not depend on Jev's answers (several items, text, an unplaced value) the extraction starts **speculatively** before Jev, on the only table or the table this tenant saved into last; it is used when Jev picks that table and discarded otherwise. `decision.extractPath`: `fast`, `llm-speculative`, `llm`, or `fast-fallback` (the LLM failed and the fast-path row was kept). With several rows each keeps its own select values and Jev's labels fill gaps; with one row Jev's labels win. Timings: `extract` (build or LLM ms), `extractWait` (decision → rows, the critical-path share), `extractLlm`, `extractOverlapped`, `extractDiscarded`, `extractAttempts`.
6. **Validate.** `validateRecord(fields, row)` with coercion; a value its field rejects is dropped, a row with nothing usable is skipped.
7. **Outcome.**
   - A table was chosen and rows validate: **saved** (no confirmation step), records and capture in one transaction.
   - "None of these" won but the entry is probably real: the best real table (fused probability) got ≥ `CAPTURE_RESCUE_TABLE` (0.2) (a question to the assistant only when it got ≥ 0.5), or the utterance looks like an entry (an amount, a quantity, a date or a number, and not a question) and the best table got ≥ `CAPTURE_RESCUE_FLOOR` (0.05): **needs_confirmation**, with `collectionId` and `entries` set for the top table and `decision.suggestions` holding the top two tables (see below).
   - A table won, but its calibrated confidence is under `CAPTURE_AUTOSAVE_THRESHOLD` (0.6; `CAPTURE_HOLD_BELOW` is the old name, still read when it is unset): **needs_confirmation** the same way, with `decision.rescued.lowConfidence` set, instead of saving a guess.
   - A table won with confidence: the entry is **routed** there (stage `routed`, `collection_id` written at once) before the values are built or extracted. From then on it is never failed: nothing to save found, no usable values, the extraction failing on every attempt (the job's give-up) or the table full each make it **needs_confirmation** in that table with `decision.unfilled` (`nothing_found` / `no_usable_values` / `extract_failed` / `table_full`) and an error starting "Couldn't fill in the details." Notifications shows it under its app as "Add details" (`heldMissing`, worded by `notificationOf`), and its card asks "What should be saved?" over the empty fields (every field, prefilled, when its values were there but could not be saved: `no_usable_values`, `table_full`), saving into the routed table.
   - Otherwise **failed**: nothing heard, chit-chat, no app yet.
   - The outcome write (`writeOutcome`) updates the accepted row only while it is still `processing`; if it was given up on or settled meanwhile, the inserted records roll back and that outcome stands.

## The capture card

- **GET `/api/captures/:id`** returns `stage` and `stageDetail` (see [Current step](#current-step)) and `transcript` (what was heard, as soon as speech-to-text returned it; null before) next to `capture` (status, transcript), `collection` and, for a held capture, `suggestionFields`.
- The record button's card for a capture on its way names the job's real step in words (`stepLabel` in `src/lib/audio/capture-stage.ts`) in its status row (LatticeLoader): "Uploading" / "Sending" (the browser's own step), "Working out what you said", "Understanding what you want", then at `routed` "Saved to Money" (ticked; after 350 ms it flies into its app in 450 ms) while the job still fills it in and saves it, or "Couldn't save" with the reason. The page data refreshes when the save itself lands (`capture:changed` with `detail.final`), not when the card flies; until then the app's table shows a muted "Saving…" row (`pendingEntries` on the server, plus the queue's own routed captures). A routed entry that ends held or failed after all brings a quiet card back; held, it is not a failure: "Add details" with "It's waiting for you in Notifications." (`needs: "details"`, `NEEDS_NOTICE`; a card never shown as routed, say one restored on a later visit, settles in place instead). A held capture opens a drawer that settles it by voice (`HeldCaptureDrawer`: a LiveKit session whose agent opens on that capture, asks which table, re-ranks the tables live and confirms it); once confirmed its card is ticked and flies into its app. Swiped away, its card reads "Choose where to save" (amber, `needs: "choose"`) with the same note; discarded in the drawer (or from Notifications), it reads "Discarded", quietly (grey, no reason, `discarded`). A card that ends without a save always reads as its Notifications row does, in its words and its state (`unsavedOf` in `packages/shared/src/capture/capture-stage.ts`, from `NOTIFICATION_STATUS`): only a real failure reads "Couldn't save", in red, with the server's reason.
- **Pushed, not polled.** `GET /api/captures/:id/events` is a Server-Sent Events stream, scoped like the GET (signed in, the capture in the person's workspace, else 404 before any stream). Each `data:` is the GET's JSON: the current state at once on connect (the route subscribes before reading, so nothing is missed), then every step, the transcript and the final view as the job publishes them (`src/lib/ingest/capture-events.ts`, an in-process EventEmitter keyed by capture id; the final view is read only when someone follows), then it closes. A `: heartbeat` comment every 15 s, `retry: 1000`, closed on client abort and after 5 min (EventSource reconnects). It also re-reads the row every 10 s on its own, for a job on another replica (Railway runs one today) or a lost update.
- The dock follows each capture with `EventSource` first (at most 3 streams per tab, shared with the lists' `useLiveCaptures` through `openCaptureStream`; one follower per capture) and falls back to polling GET `/api/captures/:id` (450 ms for 6 s, then 700 ms →, see below) when EventSource is missing, the stream fails, or nothing arrives within 3 s.
- Dev only: `?dock-demo=uploading|transcribing|understanding|filing|saving|routed|unfilled` renders one card in that state.

## Current step

What the server is doing on a `processing` capture, true and specific, so the card never says "Deciding which app" while it is still transcribing. The pipeline reports each step when it STARTS (`onStageStart(stage, detail)`), in the order of `src/lib/ingest/stages.ts` (`stagePlan`, the pure planner, tested in `agent/tests/capture-stages.test.ts`):

```
voice:  transcribing ─▶ understanding ─▶ routed {table, app, appSlug, collectionId} ─▶ [extracting] ─▶ saving
text:                   understanding ─┘   (held: filing {table, app} ─▶ [extracting], no saving)
```

| stage | what runs | `stageDetail` |
| --- | --- | --- |
| `uploading` | the browser sending the recording (client-side only: the job does not exist yet) | |
| `transcribing` | speech-to-text (voice only) | |
| `understanding` | the single Jev request: table and labels together | |
| `filing` | held only: the closest table, for the question; the entry is built | `{ table: "Expenses", app: "Money" }` |
| `routed` | a table won with confidence; `collection_id` is written with this step and the card counts it saved | `{ table, app, appSlug: "money", collectionId }` |
| `extracting` | only when the LLM fills the entry in (the fast path skips it) | same table |
| `saving` | the records and the capture row are written | same table |

A capture that ends without saving stops where it was (nothing heard: after `transcribing`; no table: after `understanding`; held for confirmation: after `filing`/`extracting`, or `routed`/`extracting` when its details could not be filled in); its final status says the rest. Storage: `captures.stage` (no check constraint, so `routed` needed no migration) and `captures.stage_detail` jsonb, written by the job with one UPDATE per step on the owner connection (by id and tenant, guarded on `processing`: one round trip instead of a tenant transaction's five), published to live followers at once, fire-and-forget and chained per capture so a step never lands before the one it follows; `routed` also writes `collection_id`, which a retry keeps (it starts over, but the give-up still holds the entry in the latest routed table); the final write sets stage and detail back to null and `collection_id` to the outcome's table (null when it has none). Rows written by an older job may hold `deciding`; the view reads it as `understanding`. The timing keys (`timings.decide`, latency step `capture.decide`, shown as "Capture · understand (Jev)") are unchanged so the latency history stays continuous.

## Held captures (`needs_confirmation`)

`decision.suggestions: CaptureSuggestion[]` (at most two, best first): `{ collectionId, key, label, appId, appName, appSlug, probability, entries }`, where `entries` is the entry as it would be saved into that table (the first one with the LLM when needed). `decision.rescued: { best, looksLikeEntry, extractPath, extractReason? }`. `capture.collectionId` / `capture.entries` / the result's `collection` are the first suggestion, To file it: `POST /api/captures/:id { action: "confirm", collectionId, entries? }`, where `collectionId` can be any of the tenant's tables (`confirmCapture`). Without `entries` the server uses the rows built for that table (its suggestion's, or the held rows), else runs EXTRACT on the transcript for that table (dated from when it was said, validated leniently); the capture becomes `confirmed` with its records and `decision.settled: { collectionId, via: "edited" | "built" | "extracted" }`. Voice-agent holds (`decision.agent`, possibly with no table) settle the same way.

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
     result → card filed / failed, outbox item deleted, `capture:changed` → Notifications refreshes
```

**Server** (`src/app/api/capture/route.ts`, `src/lib/ingest/jobs.ts` queue and rules, `src/lib/ingest/capture-jobs.ts` Postgres store and processing step).

- The route stores the audio in S3 *before* acknowledging (once the browser hears 202 it drops its copy), inserts the `captures` row with status `processing`, `client_key`, `app_id` and `user_id`, and returns `202 { captureId }`. The upload runs while the row is inserted and the job starts transcribing from the bytes in memory; the 202 waits for it, and a failed upload answers 500. A second upload with the same `key` stores its bytes again under the row's media key (the first upload may be the one that failed), then gets `200` and the same `captureId`; no second row is made (unique index on `(tenant_id, client_key)`).
- The job runs in an in-process queue, not in the request, so a client disconnect cannot cancel it. The route registers the job's promise with `after()` only so that a graceful shutdown (`SIGTERM` on a Railway deploy) waits for running jobs, which `next start` does for pending `after()` work.
- A job **claims** the row (`attempts = attempts + 1`, `updated_at = now()`, and `stage`, `stage_detail` cleared so an attempt starts over, `collection_id` kept so an earlier attempt's routed table still holds the entry on giving up, where `status = 'processing' and attempts = <expected>`), so two instances or two sweeps never start the same attempt. A thrown attempt (network, provider outage) is retried in place after 2 s, 4 s … up to `CAPTURE_JOB_MAX_ATTEMPTS` (3), then the row is `failed` with the reason. A capture the pipeline could not file (nothing heard, no app) is not an error: it is a finished `failed` capture.
- **Resume.** `src/instrumentation.ts` (`register`, Node.js runtime only, not during `next build`) starts a sweep 5 s after boot (`CAPTURE_JOB_FIRST_SWEEP_MS`) and every minute after (`CAPTURE_JOB_SWEEP_MS`, at most `CAPTURE_JOB_SWEEP_LIMIT` rows per sweep): every `processing` row untouched for `CAPTURE_JOB_STALE_MS` (3 min) is scheduled again (the audio is read back from S3), or failed once it has used every attempt. `CAPTURE_JOBS_DISABLED=true` turns the sweep off.
- `runCapture` is called with `captureId` and writes its outcome into that row (one row per entry, the id the browser already has). Stage timings become latency steps: `capture.queued` (accepted → the first attempt started), `capture.recent` (waiting for the tenant's last table, the speculation's guess), `capture.list_collections`, `capture.transcribe` (the whole speech-to-text wait, hedge and retries included), `capture.storage`, `capture.parse`, `capture.decide`, `capture.extract`, `capture.extract_wait`.
- Giving up (`fail`, after the last attempt or from the sweep) holds a capture that any attempt routed (`collection_id` set: only `routed` writes it while processing) in that table as `needs_confirmation` with `decision.unfilled: "extract_failed"` instead of failing it.
- A held capture (`needs_confirmation`) opens in the Notifications entry card and the record button's sheet as the picker (`HeldConfirm`): "Which app is this for?" over the suggested places (no percentages) and "Another app…" (every table, from `GET /api/captures/:id` → `places`); one tap posts `{ action: "confirm", collectionId, entries? }` (`entries` only when edited under "What will be saved", whose fields come from `suggestionFields`).
- The transcript is written to the row as soon as speech-to-text returns, so a poll shows what was heard before the result.
- Usage: the job runs inside the request's usage context (a resumed job gets a fresh one with the row's `user_id`), so model calls are billed to the user as before.

**Browser** (`src/lib/audio/outbox-core.ts` rules, `outbox.ts` IndexedDB and service worker registration, `capture-queue.ts` the controller, `CaptureDock.tsx` the cards, `public/capture-sw.js`).

- Every entry is written to the outbox (IndexedDB `storelah-capture` / `outbox`, the WAV as an ArrayBuffer) before any network. Its random key is the idempotency key.
- Upload answers: 200/202 → `uploaded` (audio dropped, `captureId` kept); network error, 408, 429, 5xx → retried after 1 s, 2 s, 4 s … 60 s, and at once when `online` fires; 401/403 → kept, sent on the next open once signed in; other 4xx → shown as not saved and dropped.
- `resume()` runs when the dock mounts, when the connection returns and when the tab becomes visible: unsent items are sent, uploaded-but-unfinished items get their card back and are followed. That is how captures that finished while the person was away are reported (card marked "While you were away"). The Notifications page and an app's Recordings view refresh on `capture:changed` (a final one is left to the record button, which refreshes the page), on becoming visible, and when a `processing` row on screen that the record button is not following gets its transcript or its outcome (`useLiveCaptures`: an event stream while one of the tab's 3 slots is free, given up after 3 s of silence, else a 3 s check of GET `/api/captures/:id` that refreshes only on such a change; no more refresh every 3 s).
- A 429 waits out the server's Retry-After (up to 8 days: a used-up weekly Ingest quota answers with the time until it resets) even on those fresh chances. Items older than 14 days are dropped from the outbox, so one held back for a week still has a week to be sent.

**What survives what**

| Failure | Outcome |
| --- | --- |
| Tab closed or browser killed **during** the upload | The entry is in IndexedDB. Chromium: Background Sync wakes the service worker (even with no tab open, while the browser runs) and it sends the item once the page's 30 s lease has run out. Safari, iOS, Firefox: sent the next time the app is opened. Small bodies (typed entries, up to ~1.8 s of audio) use `keepalive` and usually complete anyway. The idempotency key prevents a duplicate if the first upload did land. |
| Tab closed **after** the 202 | Nothing lost: the server processes it regardless. On the next open the dock shows its result; Notifications shows the row. |
| Offline when recording | Kept in the outbox, the card says "Waiting for a connection"; sent on `online`, by Background Sync, or on the next open. |
| Server restart or deploy mid-processing | Graceful `SIGTERM`: `next start` drains pending `after()` work. Hard crash: the row stays `processing`; the boot sweep reprocesses it from the S3 audio (3 attempts in total, then `failed` with the reason). |
| Server crash before the 202 | The browser saw no answer and retries with the same key; if the row was in fact created it gets the same `captureId`. |
| Provider outage (ASR, Jev, Qwen) | The attempt throws, is retried with backoff, then `failed` with the last error. For speech-to-text that is anything but a clip that came back empty (429s, 5xx, network errors, timeouts); the error names internal codes only (`speech-to-text failed after 3 attempt(s): http_429; …`). A retry after a later step failed reuses the transcript already saved on the row. |
| Audio upload fails after the row was inserted | The route answers 500; the browser retries with the same key, and that request stores the bytes under the row's media key before its 200. The job, already running from the bytes in memory, keeps the media key. |

**Browser support.** IndexedDB outbox and resend-on-open: every current browser (in-memory fallback where IndexedDB is unavailable, e.g. some private modes; there a tab closed before the upload finishes loses the entry). Background Sync: Chrome, Edge, Opera, Samsung Internet, Chrome on Android. Not Safari (macOS, iOS) or Firefox: they rely on resend-on-open and `keepalive`.

**Latency.** `ack.web_capture` is the handler time to the 202 (upload received, S3 put, row inserted): what the person waits before they can carry on. It is deliberately not under `ingest.*`, so the dashboard's ingestion figure stays end-to-end processing time (`ingest.web_voice` / `ingest.web_text`: request start → job finished, queue wait included; a resumed job is timed from its attempt).

## What is logged per capture

`decision` (model, language, STT route, target with probabilities relabelled as table names, `rawConfidence`, `calibration`, `route` (Jev / fill / memory / fused), `memory`, labels, every answer with its distribution, parsed values, extract path and reason, suggestions), `extraction` (the LLM's raw rows, or `{ fast: row }`), `entries`, `record_ids`, `confidence`, `status`, `error`, `timings` (`queued`, `listCollections`, `storage`, `transcribe`, `memory`, `parse`, `recent`, `decide`, `extract`, `extractWait`, `total`, …).

## Tunables (env)

`CAPTURE_SCHEMA_CACHE_MS` (45000, 0 = off), `CAPTURE_T_LABEL` (0.5), `CAPTURE_T_PICK` (0.6), `CAPTURE_RESCUE_TABLE` (0.2), `CAPTURE_RESCUE_FLOOR` (0.05), `CAPTURE_AUTOSAVE_THRESHOLD` (0.6, 0 = never hold; old name `CAPTURE_HOLD_BELOW`), `CAPTURE_FILL_WEIGHT` (1), `CAPTURE_MEMORY_WEIGHT` (1.5), `CAPTURE_NONE_DISCOUNT` (0.35, 1 = off), `CAPTURE_MEMORY` (true), `CAPTURE_MEMORY_BUDGET_MS` (150), `CAPTURE_CALIBRATION` (true), `CAPTURE_CALIBRATION_MIN` (20), `CAPTURE_CALIBRATION_PRIOR` (8), `CAPTURE_CALIBRATION_CACHE_MS` (600000), `CAPTURE_SPAN_WORDS` (8), `CAPTURE_NOTE_WORDS` (40), `CAPTURE_TIME_ZONE` (Asia/Kuala_Lumpur). Defined in `src/lib/ingest/config.ts`.

## Expected latency (warm process, after the audio arrives)

| path | critical path | typical |
| --- | --- | --- |
| text, fast path | parse + Jev | ~0.4 s |
| text, LLM (speculation hit) | max(Jev, Qwen) | ~1.7 s |
| text, LLM (no speculation / miss) | Jev + Qwen | ~2.2 s |
| voice | add STT: grok-stt-1.0 ~1.0 s p50, ~1.4 s p95 (benchmark, 2026-10-14); two requests at once plus a hedge at 1.0 s: ~0.93 s p50, ~1.54 s p95 (resampled from 24 timed requests) | target: tap-to-send until "Saved to <App>" p95 ≤ 3 s |

Measured before this change: ~1.5 s of pre-work (awaited S3 put, uncached schema), STT 1.8 s, Jev 0.4 s, Qwen 1.8 s, sequential.

## Known limits

- Jev cannot extract free text or numbers; the parsers and the transcript span do, and the LLM where they cannot.
- A discarded speculative extraction is still paid for (logged under the `extract` step).
- Jev is US-hosted; Qwen on Model Studio Singapore is in-region.
- (Before 2026-10-14, replaced by the hedged grok-stt-1.0 route.) OpenRouter speech-to-text had a 20 s timeout before it fell back to Qwen3-ASR. Two local captures on 2026-10-13 (22.9 s and 21.2 s in total, ~2 s of stages) were exactly that: `decision.stt.fallbackReason` "The operation was aborted due to timeout". `timings.transcribe` used to hold only the fallback's time, so the wait looked like a gap after transcription; it is now the whole wait.
- Live updates are in-process: with several replicas a stream connected to one replica hears about a job on another only through its 10 s re-read (and the browser's polling fallback).

## Logs

Every capture writes one line to the server log at the end of `runCapture` (`src/lib/ingest/capture-log.ts`): `[capture] {"evt":"capture", ...}` with the capture id, a 12-character hash of the tenant id (never the id), kind, status, the last stage reached, the chosen (or top suggested) app and table, why it was held, `confidence` (what decided), `confidenceRaw` (the decision model's) and `confidenceCalibrated` when the decision records one, the decide model, `extractPath` and `extractReason`, the speech-to-text summary (`model`, `attempts`, `keyterms`, `homophones`, `failures`), the stage timings, the plain failure reason, and the first 40 characters of the transcript. A thrown attempt (the job retries it) logs the same line with `status: "error"`, the stage it reached and the error's class and code, never its message. A speech-to-text failure also logs `{"evt":"capture_stage_failed","stage":"transcribe",...}`. Saved and held captures log at info, failed and thrown ones at warn. `CAPTURE_LOG=off` silences both.
