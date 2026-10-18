# Ingest intelligence: context the pipeline derives for itself

A capture (voice or text) must land in the right table with the right values for any app a person builds, not only the apps we wrote examples for. So no prompt in the capture path carries an app-, domain- or locale-specific example. Everything the models know about a person's apps comes from four sources the system reads itself:

| Source | What is read | Where it is used |
| --- | --- | --- |
| The schema | apps, tables, field kinds, select choices, units, a money field's stored currency | key terms for speech-to-text, number-homophone repair, table cards for DECIDE, fill-ability, extraction field descriptions |
| The person's data | the newest rows of each table, their recent text values, their past values per numeric field | table cards, extraction reference, key terms (frequent phrases and words), decimal recovery |
| Their corrections | past captures that were saved, confirmed, moved to another table or discarded | memory (similar past entries, confirmed ones count double), per-tenant calibration of routing confidence |
| Their locale | the tenant's currency, time zone and locale, adopted from the device on the first capture; the locale takes the region of the device's time zone (`localeInZone`), so an en-US browser in Kuala Lumpur reads as en-MY | the parser's clock, money words and date order, the extraction prompt, money field descriptions, homophones, key terms |

Code: `src/lib/ai/pipeline.ts` (`runCapture`). Step-by-step prompts and models: `src/prompts/PROMPTS-INGEST-DATA/README.md`. Stage timings and settings: `docs/architecture/capture-pipeline.md`.

## The stages, in order

1. **Locale.** `src/lib/ingest/locale.ts`. Each capture sends `x-locale` and `x-time-zone` (web: `src/lib/audio/capture-queue.ts`; Expo: `apps/mobile/src/features/capture/transport.ts`). The first capture from a tenant that has never been seen stores them, with the currency taken from the time zone's region (falling back to the locale's region). Read once per process per tenant (5 minutes), in parallel with the schema read. `CAPTURE_TIME_ZONE` only applies to a tenant not seen yet.
2. **Transcribe.** `src/lib/ai/asr.ts`, `src/lib/ingest/keyterms.ts`. The key terms are, in order: app and table names, select labels, spoken currency names (the field's own currency, else the tenant's, named by Intl when the built-in table lacks it) and units, then short values the person repeats and words that recur in their recent records. At most 100 terms, cached per tenant for 30 minutes and rebuilt in the background. They go on the first of the two parallel grok requests only, so a hint that makes grok return nothing costs no wait. If every grok request is empty, the capture fails as unheard (no fallback vendor, ADR-002).
3. **Repair.** `src/lib/ingest/vocab-echo.ts` removes a hint list the model echoed back. `src/lib/ingest/homophones.ts` turns "tree", "for", "to", "won" and "ate" into numbers only before the tenant's currency words, a scale word or one of their units, never after an article and never in a conversion or range. It runs on voice captures only, and only when the tenant has a number or money field.
4. **Memory.** `src/lib/ingest/memory.ts`. The person's past saved or confirmed captures that read most like this one (pg_trgm similarity of at least 0.2 on `captures.transcript`, GIN index from migration 0004), plus the newest rows of each table, read while speech-to-text runs. Capped at `CAPTURE_MEMORY_BUDGET_MS` (150 ms); a slower read is dropped for that capture.
5. **Parse.** `src/lib/ingest/parse.ts`. Deterministic, well under a millisecond. Money words are the built-in ones plus the tenant currency's code, symbols and Intl names, and the everyday names in `CURRENCY_WORDS` ("quid", "bucks"). Numeric dates follow the locale's order (3/4 is March 4th for en-US), and the EXTRACT prompt is told the same order, so the fast path and the model agree.
6. **Decide.** `src/prompts/PROMPTS-INGEST-DATA/DECIDE/`, `src/lib/ingest/plan.ts`. One Jev request covers every table of every app plus "none of these". Each table is shown as a card built from its schema, together with its newest rows; the similar past entries go in the state. The route distribution is then multiplied by fill-ability (how well the table's fields take the parsed values and leftover words) and by memory (`fuseRoute`). "None" is discounted only when the words carry values that some table can take in full; greetings, tests and questions keep Jev's weight. The Qwen fallback asks the same questions.
7. **Calibrate.** `src/lib/ingest/calibration.ts`. The winner's fused probability is mapped through the tenant's own curve: 180 days of captures, ten buckets, pulled toward the raw value when there is little data and kept monotone. The raw value is used below `CAPTURE_CALIBRATION_MIN` (20) observations. Confirmed into the table it was held under counts as right. Confirmed into another table, and discarded, count as wrong. Automatic saves are not counted: nothing records a saved row being moved or deleted, so they would all read as right and the gate would feed itself. A raw value under `CAPTURE_AUTOSAVE_THRESHOLD` is lifted over it only when its own bucket's calibrated rate is over it, never by interpolating towards a neighbouring bucket.
8. **Extract.** `src/prompts/PROMPTS-INGEST-DATA/EXTRACT/`. Used only when the fast path cannot fill the record. The rules are general (row splitting, numbers, dates, clean text), with the tenant's time zone, offset and currency. The table's earlier entries are given as reference, with an instruction never to copy a value the transcript does not say.
9. **Values.** `src/lib/ingest/values.ts`. Filler is stripped from text values. "X and Y, N each" becomes one row per item, and the same sentence said several times becomes one row. A spoken price such as "fifteen sixty nine" is read as 15.69, or as two numbers for a table with two number fields and no money field. On voice captures, a 3 to 5 digit whole number more than 10 times the 90th percentile of the person's last 60 values in that field is divided by 100 (`decision.decimalsRecovered`). The identical entry (same kind, table and words, ignoring case, punctuation and hesitations) accepted within 10 seconds of one already saved is the same entry sent twice, a double tap, and is not saved again (`decision.duplicateOf`; a per-tenant lock makes two simultaneous copies take turns). A similar or identical entry further apart is saved: another set, another glass of water, another sale. Retransmits of one entry share its client key and never reach this step.
10. **Gate.** The capture is saved when the calibrated confidence is at least `CAPTURE_AUTOSAVE_THRESHOLD` (0.6). Otherwise it is held for confirmation in its best table, or failed when "none" won and the rescue rule does not hold it.

Every capture stores what it saw in `decision`: `locale`, `stt` (model, key-term count, fallback, homophone repairs), `route` (Jev, fill, memory, fused, noneDiscounted), `rawConfidence`, `calibration`, `memory`, `decimalsRecovered`, `duplicateOf`. It also prints one `[capture]` JSON log line (`src/lib/ingest/capture-log.ts`; `CAPTURE_LOG=off` silences it) with the tenant hashed and at most 40 characters of the transcript.

## Migrations

- `drizzle/0003_tenant_locale.sql`: `tenants.currency`, `time_zone`, `locale` (defaults MYR, Asia/Kuala_Lumpur, en-MY) and `locale_set_at`.
- `drizzle/0004_captures_transcript_trgm.sql`: `CREATE EXTENSION IF NOT EXISTS pg_trgm` and the GIN index `captures_transcript_trgm`. It was 0003 on its lane branch. It keeps that branch's journal timestamp, so a database that already applied it skips it.

## Settings

All are optional. Defaults are in brackets; `.env.example` describes each one.

- Decide and gate: `CAPTURE_AUTOSAVE_THRESHOLD` (0.6; `CAPTURE_HOLD_BELOW` is still read as the old name), `CAPTURE_FILL_WEIGHT` (1), `CAPTURE_MEMORY_WEIGHT` (1.5), `CAPTURE_NONE_DISCOUNT` (0.35).
- Memory and calibration: `CAPTURE_MEMORY` (true), `CAPTURE_MEMORY_BUDGET_MS` (150), `CAPTURE_CALIBRATION` (true), `CAPTURE_CALIBRATION_MIN` (20), `CAPTURE_CALIBRATION_PRIOR` (8), `CAPTURE_CALIBRATION_CACHE_MS` (600000).
- Values: `CAPTURE_DEDUP_WINDOW_MS` (10000; 0 turns it off), `CAPTURE_DECIMAL_RECOVERY` (1; 0 turns it off).
- Speech-to-text: `OPENROUTER_STT_KEYTERMS` (on unless `false`), `OPENROUTER_STT_HINT_GRACE_MS` (150), `CAPTURE_KEYTERMS_CACHE_MS` (1800000), `CAPTURE_KEYTERMS_WAIT_MS` (150).
- Jobs and logging: `CAPTURE_JOB_RETRY_MS`, `CAPTURE_JOB_SWEEP_MS`, `CAPTURE_JOB_FIRST_SWEEP_MS`, `CAPTURE_JOB_SWEEP_LIMIT`, `CAPTURE_LOG`.

Deploy note: both env examples used to set `OPENROUTER_STT_KEYTERMS=false`. A Railway service that still has that value keeps the hints off.

## Known gaps

- Calibration learns only from held captures (confirmed or discarded), because nothing yet signals a saved record that was later moved or deleted. Above the gate it therefore has little evidence and stays near the raw value. Labels are not calibrated.
- A person who re-records an entry because the first seemed to fail gets two rows; one is undone with the fresh-row ×. Only a resend of the identical entry within seconds is settled.
- No settings API shows or edits the tenant locale yet. The SchemaEditor's `fieldOptionsSummary` call still shows MYR for a money column with no currency stored.
- The voice agent (`agent/`) picks up the parser and clean-text changes, but it does not pass the tenant locale. Its router questions (`agent/router/questions.ts`) still carry their own examples.
- `handed_off` is not in `CAPTURE_STATUSES`. No current code writes it.
- The STT latency and accuracy figures come from clean synthetic clips. The effect of the hints on real accented speech has not been measured.
