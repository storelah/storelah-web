# PROMPTS-INGEST-DATA

Flow: audio or text becomes a saved row (or a confirmation card). LangSmith project `STORELAH-INGEST-DATA-AND-BIN`, root run `ingest-capture`. Code: `src/lib/ai/pipeline.ts`.

| Step | Folder | Model | What is sent |
| --- | --- | --- | --- |
| 1 TRANSCRIBE | (code: `src/lib/ai/asr.ts`) | `x-ai/grok-stt-1.0` on OpenRouter, hedged, no fallback vendor (an empty result from every request fails as unheard) | the WAV; the tenant's derived key terms (`src/lib/ingest/keyterms.ts`) on the first of the two parallel requests only |
| 1b REPAIR | (code: `src/lib/ingest/homophones.ts`, `vocab-echo.ts`) | none | a leaked key-term list is stripped; number homophones ("tree pounds") repaired only before the tenant's currency words, scale words or units |
| 1c PARSE | (code: `src/lib/ingest/parse.ts`) | none | numbers and money read in the tenant's currency, dates in their date order (`src/lib/ingest/locale.ts`) and the app zone (`ENTRY_TZ`) |
| 2 DECIDE | `DECIDE/questions.ts`, `DECIDE/cards.ts` | Jev (TypeSafe or Vercel AI Gateway) | one request: which table (one joint question over every app's tables plus none, each table as a card written from its schema, with its newest rows), each label value; the state carries the person's most similar past entries |
| 2 DECIDE (fallback) | `DECIDE/fallback.ts` | Qwen (`QWEN_MODEL_EXTRACT`) | the same questions and past entries as JSON, when no Jev route is set or Jev failed |
| 3 EXTRACT | `EXTRACT/system.ts`, `EXTRACT/user.ts` | Qwen (`QWEN_MODEL_EXTRACT`), JSON mode, temperature 0 | general row-splitting, number, date and clean-text rules with the app zone (`ENTRY_TZ`) and the tenant's currency; the table's fields; the transcript; the table's earlier entries as reference (never copied) |
| 3b VALUES | (code: `src/lib/ingest/values.ts`) | none | filler stripped from text values, "X and Y, N each" split, repeated sentences merged, a dropped decimal point recovered against the person's own range (voice only), the identical entry sent twice within seconds (a double tap) not saved twice |
| 4 VALIDATE / GATE | (code) | none | Ajv against the table's fields; auto-save when the calibrated confidence (`src/lib/ingest/calibration.ts`) is at or above `CAPTURE_AUTOSAVE_THRESHOLD` (0.6), else confirm |
Steps 2 and 3 run concurrently when exactly one table is in play. Every Qwen call goes through `../PROMPTS-SHARED/JSON-REPAIR` for the JSON instruction and one repair round.

Every capture ends with one `[capture] {"evt":"capture",...}` log line (`src/lib/ingest/capture-log.ts`): status, stage reached, table, raw and calibrated confidence, memory hits, dedup and decimal flags, the STT summary and timings. How the parts fit together, and what each one derives its context from: `docs/AI-ENGINEERING/INGEST-INTELLIGENCE.md`.

## Routing notes (2026-10-18): context instead of examples

- No app-, domain- or locale-specific examples in the DECIDE prompts (`agent/tests/decide-context.test.ts` checks the fixed wording). What the model knows about the person's apps is derived: table cards from the schema (field kinds, currency, units, choices), the newest rows of each table, and the person's own past entries that read like this one (pg_trgm on `captures.transcript`; a confirmed or corrected capture counts double).
- One joint routing question over (app, table) pairs plus "none of these", replacing "which app" then "which table": the app level's "none" vetoed entries the table level took. Its distribution is fused in code with fill-ability and memory (`src/lib/ingest/plan.ts` `fuseRoute`), and "none" is discounted when the words carry values that some table can take in full.
- The winner's fused probability is calibrated per tenant from capture history before the auto-save gate.

## Routing notes (2026-10-20): the person's habits, the subject gate

- The DECIDE state also lists the person's records that share the entry's words ("Sales has "green teapot"") and, when a bare number was said, where their entries said the same way went (their habit: `<item> <number>` is a price for someone who logs prices). Both also weigh in `fuseRoute` (`CAPTURE_HABIT_WEIGHT`, `CAPTURE_AFFINITY_WEIGHT`). Similar past entries count for the subject words they share, not for shared numbers and currency words.
- An amount in a currency named from locale data ("20 US dollars") discounts tables that would store it as other money (`CAPTURE_CURRENCY_MISMATCH`) and fills a currency field.
- No auto-save for an entry that names nothing ("three", "the blue one", only "<app>, <table>") or for one unfamiliar word with a bare number unless Jev itself was sure and the person's habits for that shape do not point to another table (`plan.ts` `subjectGate`, `thinEntry`, `habitDisagrees`): held in the best table instead. What gives nothing to record (no value and no word that names anything) fails, whatever the scores (`nothingToRecord`). A question with no value in it (`asksWithoutValue`) is held in the table that won, never auto-saved (a table of free text may keep questions as entries), and fails when "none of these" won.
- Which way money goes (`src/lib/ingest/direction.ts`), read on both sides from structure, not from phrase lists: a money table's direction from its own schema (the role its text fields name, Client/Customer/Debtor take money in and Payee/Vendor/Creditor pay it out, and its name, Invoices/Income/Receivables vs Expenses/Bills/Payables; English and Malay; roles that depend on who keeps the table, such as Student, Patient or Tuition, say nothing), said on its card; the entry's direction from its grammar (a debt verb with the speaker as object, "<someone> owes me", or as subject, "I owe <someone>"; a plain "gave me"/"paid me" says nothing). A table going the other way is discounted (`CAPTURE_DIRECTION_MISMATCH`, 0.35) when another table goes the entry's way, and is never auto-saved into: the entry is held there (`decision.rescued.directionMismatch`).
- The EXTRACT reference no longer shows numbers a past entry did not say, nor the newest rows' numbers: a jar's target from the last row was copied into the next one.

## Routing notes (2026-10-05)

- "None of these" is defined narrowly. Offered as "not a data entry at all", it absorbed to-dos dictated as wishes ("For work tasks, I want to add…": 98% none in production). The questions now say that wishes, requests and to-dos are entries, follow an app the person names, and keep "none" for speech not meant to be stored. On a replay of 30 production transcripts against the same apps, every work-task entry but a misheard one now files into Work Tasks (67–94%), spending entries are unchanged (94–100%), and the correct rejections stay rejected (no gym or notes app, chit-chat, garbled transcripts).
- Apps are described to the decision model by what their tables record (description plus fields), not only by the app description, which after pain-point-first builds tends to describe the view.
- (Historical, 2026-10-05) The speech-to-text call got the user's app and table names as a vocabulary hint, so a named app was not misheard ("Work Tasks" -> "WorkPass"). Since 2026-10-14 captures use grok-stt-1.0, where app names as xAI key terms once caused empty transcripts; since 2026-10-18 the tenant's derived key terms (`src/lib/ingest/keyterms.ts`) go on the first of the two parallel requests only, on by default (`OPENROUTER_STT_KEYTERMS=false` turns it off; `docs/ai/providers-and-keys.md`).
- Every capture stores the full distributions (app and table); the Notifications page draws them when an entry is opened.

