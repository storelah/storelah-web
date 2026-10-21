# Capture replay benchmark (web microphone)

This benchmark replays the user's real stored recordings through the capture pipeline. It measures how long each stage takes and how often the pipeline files an entry correctly, before and after pipeline changes. Harness: `scripts/capture-bench.ts` (`pnpm capture:bench`). Labels: `agent/tests/fixtures/capture-labels-v2.json` (the default since 2026-10-21; the 2026-10-06 runs below used `capture-labels.json`, which names the tables the demo tenant had then). Frozen transcripts: `agent/tests/fixtures/capture-transcripts.json`. Results: `.agent-logs/capture-bench-<label>.json` (gitignored).

## Method

- **Clips.** Every `captures` row with `kind = 'voice'` and a `media_key`: 71 clips, all from the demo tenant, recorded 2026-10-01 to 2026-10-06. Audio is 431 s in total, 5.2 s median, 18.5 s longest.
- **Entry point.** `runCapture` from `src/lib/ai/pipeline.ts`, which is what `POST /api/capture` calls. It is called with `{ tenantId, kind: "voice", audio: { buffer, mimeType, mediaKey }, onTranscript }`. The audio is read from the bucket before timing starts. The upload in the route (`putObject`) is not measured, and the existing object key is passed through as is.
- **No writes to the user's data.** Each run copies the source tenant's `apps`, `collections` and `fields` (all 12 tables in 9 apps, with ids remapped) into a throwaway tenant called `capture-bench <label> <time>`. The replay saves its captures and records there, and the run deletes that tenant (cascade) at the end, even when the run fails. A tenant left behind by a crashed run is deleted at the start of the next one. LangSmith tracing is switched off. Usage rows are kept out of `ai_usage_*`: the queue's buffer is swapped for one that drops every row, and `--log-usage` turns logging back on. Each call is still observed in process (`observeUsage`) to cost the run.
- **Routing context.** Every clip is routed against the apps the tenant has today, with no `appId` (the home-screen capture). At recording time several of these apps did not exist yet, so a few original outcomes are not comparable.
- **STT route (historical, before 2026-10-14).** Captures now use only `x-ai/grok-stt-1.0` on OpenRouter and `capture-bench` rejects `--stt qwen|both`; the routes below describe the runs recorded here. `--stt qwen` removes `OPENROUTER_API_KEY` from the process environment, so the run uses `qwen3-asr-flash`. `--stt openrouter` sets the key back, so the run uses `microsoft/mai-transcribe-2` and falls back to Qwen when OpenRouter fails, as production does. `env.stt()` reads the variables on every call. `both` runs the two passes one after the other on the same tenant copy. The model that actually answered is read from the observed `asr` calls, and on the OpenRouter pass the scores are also split by that model (`byActualStt`).
- **Timings.**
  - The stage numbers are the pipeline's own `captures.timings` (`transcribe`, `decide`, `extract`, `total`).
  - `wall` is the whole `runCapture` call. That includes the writes to the throwaway tenant, and it is the only end-to-end figure on paths where the pipeline does not set `total`.
  - `toTranscript` is the time from the call to `onTranscript`. It includes `listCollections` and any failed OpenRouter attempt before the fallback, which `timings.transcribe` leaves out.
  - `afterTranscript` = `wall − toTranscript`: the wait the user sees after the transcript appears.
- **Options.**
  - `--stt qwen|openrouter|both` (historical; only the OpenRouter grok route exists now)
  - `--limit N`
  - `--ids <prefix,…>`
  - `--concurrency N` (default 3)
  - `--label baseline|after`
  - `--out <file>`
  - `--labels <file>`
  - `--rescore <result.json>`: scores a finished run again against edited labels without calling any model
  - `--transcripts <file>`: a JSON map of capture id to transcript. Speech-to-text is stubbed: the OpenRouter transcription request is answered in process with the clip's frozen text (matched by the audio it carries), so the capture stays `kind: "voice"` and every voice path runs, with no paid STT call. Two runs on the same transcripts differ only in what happens after speech-to-text.
- **Cost.** Spend is estimated from the observed calls:
  - qwen3-asr-flash: USD 0.000035 per second of audio
  - mai-transcribe-2: USD 0.10 per audio hour (a 9 s clip returned `usage.cost` 0.00025)
  - Jev: USD 0.042 per 1M input tokens
  - qwen3.8-flash: USD 0.15 per 1M input tokens and 0.47 per 1M output tokens

  For OpenRouter the real spend is also read from `/api/v1/key` before and after the run. A full 71-clip pass costs about USD 0.04 per STT route: Jev about 6.4k input tokens per clip (with 12 tables in play), ASR about USD 0.0002, extraction about USD 0.00016.

## Label rules

Every clip has one label (`capture-labels.json`):

- `expect`: `entry` or `not_an_entry`.
- `tables`: the acceptable targets, as `"<app slug>/<table key>"`. An expense is accepted in any of the four expense tables (Spending, Daily Spending Tracker, Daily Spending & Income Log, Smoke finance), because with no `appId` every one of them is a valid home. A clip that holds two facts accepts both targets: for example, income 1500 plus spent 30 accepts Expenses or Income.
- `amounts`: the expected money amount of each row, compared as a multiset with the table's amount field (`amountKeys`). `amountsAlt` lists other readings that also count, and `null` means amounts are not scored.
- `entries`: the expected row count.
- `dateOffsetDays`: set when a relative date was said ("yesterday" = −1). It is checked against the day of the replay, because the pipeline resolves dates against now.
- `confidence`: `high`, `medium` or `low`.

The rules used to decide each label:

1. **Confirmed or saved captures.** The rows the user confirmed or kept are strong evidence. None of the 41 voice-created records has been deleted (one was trashed, but that capture has no audio). Where the stored row is clearly an extraction miss, the label follows the speech, not the row: "ten ringgit nasi lemak and five ringgit coffee" stored as one RM10 row is labelled [10, 5].
2. **Failed and held captures** are judged from the transcript and the session around them. The four "Jeff owes me 1000 ringgit … invoice / PO" clips are invoices, and so is the first clip of that session, which was routed to Savings Goals at the time. "Owes me ten ringgit" in the invoice test session is an invoice too. "30 ringgit for a new chest lawn" is a priced purchase (an expense or a savings goal).
3. **Not entries.** Greetings, mic checks, "Thank you", Chinese small talk, and "Can you create me a notes app" (a build request, not data) are `not_an_entry`.
4. **Uncertain (`low`)** labels are left out of the headline numbers and reported separately:
   - the six "Nothing was heard" clips
   - garbled clips whose intent cannot be read from text: "If a chicken … firing coffee", "And firing a coffee", "Since yesterday, for my watch", "It from the invoice due yesterday"
   - "Coffee five five planning of the modules …", which is a stray entry or background talk
5. **The audio is the truth, and nobody listened to it.** Every label comes from text: the original transcript, the replay transcripts from both STT models, and the rows the user kept. Where the models disagree on an amount, the amount is not scored, but routing still is. Two clips are affected: a938f29f (mai hears RM3, Qwen hears RM2) and d8d7586f (the user confirmed 1569, Qwen now hears "50 ringgit $0.69").

**Outcomes.** A real entry scores as:

- **saved correctly**: saved to an accepted table.
- **held, right suggestion**: `needs_confirmation`, with an accepted table as suggestion #1 (`decision.suggestions`, or the capture's own table before suggestions existed).
- **held, 2nd suggestion**: `needs_confirmation`, with an accepted table only as #2.
- **misrouted**: saved, or failed, under a wrong table.
- **false rejection**: anything else.

A non-entry scores as:

- **false accept**: saved.
- **false hold**: `needs_confirmation`. This is a nuisance, not a false accept.
- **correct reject**: anything else.

Amounts are compared on the rows that would be kept: saved correctly, or held with the right suggestion #1. The baseline was scored again under these rules with `--rescore` and nothing changed, because it never held a capture.

**Counts:** 71 clips. 47 are entries and 13 are not entries, both scored in the headline numbers. 11 are uncertain (5 entries, 6 silent). Amounts are scored on 40 of the 47 entries.

## Field scoring (labels v2, 2026-10-21)

Routing says which table a capture went to. Field scoring says whether the values in it are right.

- **Labels v2** (`capture-labels-v2.json`) are written for the demo tenant's current tables: `money/expenses` (date, item, amount, category, payment, where), `money/bills` (payee, amount, due, status), `money/jars` (goal, kind, saved, target, updated) and `todos/tasks` (task, due, priority, status). Each clip has `expect`, one `target` table, or `"none"` when no current table fits (money owed to the user, salary income, gym logs). Entries with target `none` leave the routing headline. Each entry also has `rows`: the expected value of every field in each row. A field the row does not list is expected null, and `alt` lists other readings a reasonable person could give ("Cafe Coffee" or "coffee", category food or null). `notes` explains every judgement call.
- **Judged from the frozen transcript only** (`heard`, the same text in `capture-transcripts.json`, frozen from the 3ca2785 replay of 2026-10-21). Misheard words are expected as heard, with the intended word as an alt ("kasih lemak", alt "nasi lemak"). Dates are expected null unless one is said. A `defaultNow` date filled with the replay day counts as null, and a said date is `{offsetDays}` or `{offsetMonths}` from the replay day. `where` is expected as the place said, or null. It is scored only when the run's schema has the field: the dev tenant has no `where` field yet, so it is not scored.
- **Yes or no per expected row × field.** Yes means the stored value equals the expected value or an alt, after normalisation: case, surrounding punctuation and whitespace are ignored, numbers are compared numerically, and select fields are compared by choice value. Both null also counts as yes. Got rows are paired with expected rows by the assignment that matches the most fields. An unmatched expected row scores no on every field (`rowsMissing`), and unmatched got rows are counted as `extraRows`.
- **Two views.**
  - `asStored`: every scorable entry (target not `none`, confidence not low). The rows are the saved ones, or suggestion #1's rows when the capture is held. A capture that failed, or whose table is not the target, scores no on every field.
  - `onTarget`: only the clips whose stored or suggested table is the target.
- **Report** (`summary.<route>.fields`): per field, per table, per kind (text, numeric, select, date), overall %, rows missing and extra rows. Each clip's cells are in `clipsDetail[].fields`.

### main against the branch, same frozen transcripts (2026-10-21)

`--transcripts agent/tests/fixtures/capture-transcripts.json --concurrency 3`. main = origin/main 3ca2785, branch = feat/ingest-llm-extract b1707d1, each in a detached worktree. 35 scorable entries, 60 expected rows, 300 field cells. qwen3.8-max (main's number re-check) failed on all 5 calls with `AllocationQuota.FreeTierOnly` ("The free quota has been exhausted"), so main ran without that check. Estimated spend: USD 0.019 (main) and 0.026 (branch). No STT was paid for.

| | main (asStored) | branch (asStored) | main (onTarget) | branch (onTarget) |
| --- | --- | --- | --- | --- |
| All fields | 292/300 (97.3%) | 293/300 (97.7%) | 292/300 (97.3%) | 293/295 (99.3%) |
| Text | 58/60 | 58/60 | 58/60 | 58/59 |
| Numeric and select | 175/180 | 176/180 | 175/180 | 176/177 |
| Date | 59/60 | 59/60 | 59/60 | 59/59 |
| money/expenses | 272/280 (97.1%) | 278/280 (99.3%) | 272/280 | 278/280 |
| money/jars | 20/20 | 15/20 (75%) | 20/20 | 15/15 |
| Rows missing / extra | 1 / 1 | 1 / 3 | 1 / 1 | 0 / 3 |

13 cells changed outcome. The branch gains 49d7e4d9 (the item-less RM50 row is now saved), a8350bff (one RM1500 "car radiator and the axle bush" row in place of two RM1500 rows) and 64db29ba (no guessed category). It loses ad9b0a5a (item "lemak" for "kasih lemak") and 3eea0242 ("add five ringgit to the same bicycle" is saved to Expenses, not the jar: 5 cells). The branch also adds 3 extra rows: a stray RM5 on 520901e7, RM10 next to RM10.25 on 64db29ba, and RM0.89 on f7409a87. Field accuracy does not count extra rows, so they appear only in the extra-row count and in the amount score (27/33 against main's 28/33). The branch also leaves `category` empty more often (8 of 56 rows, against 3 of 56 on main). That costs nothing here, because null is an accepted alternative whenever the category was not said.

## Baseline (commit eff035d, 2026-10-06)

The baseline ran in a detached worktree at `eff035d`, with `node_modules` symlinked and `.env` copied in. Concurrency was 3. Decide used Jev (`typesafe:jev-1.13.0`) and extraction used `qwen3.8-flash`. Results: `.agent-logs/capture-bench-baseline.json` (both routes) and `.agent-logs/capture-bench-baseline-openrouter-c1.json` (the OpenRouter route again, at concurrency 1).

### Latency (ms), all 71 clips

| Stage | qwen3-asr-flash p50 / p95 / avg | OpenRouter route p50 / p95 / avg |
| --- | --- | --- |
| STT call (`timings.transcribe`) | 828 / 1337 / 867 | 838 / 2023 / 985 |
| Until transcript shown (`toTranscript`) | 839 / 1344 / 874 | 1323 / 2879 / 1484 |
| Decide, Jev (62 clips with a transcript) | 467 / 852 / 663 (max 9317, a Jev failure that fell back to Qwen) | 467 / 805 / 623 |
| Extract (45 saved) | 1816 / 3456 / 1983 | 1812 / 5563 / 2454 |
| Total, saved path (`timings.total`, 45) | 3350 / 5080 / 3734 | 4051 / 9708 / 4683 |
| Wall, every clip | 2872 / 4914 / 2737 | 3183 / 8127 / 3601 |
| After the transcript is shown | 1968 / 3934 / 1863 | 1788 / 5930 / 2116 |

- **Saved captures** (qwen route) take 3355 ms at p50 and 5084 ms at p95 end to end.
- **Rejected clips** take 1106 / 1749 ms.
- **Where the time goes.** On the saved path, extraction (about 1.8 s) is the largest stage. It runs after Jev every time, because with 12 tables in play the speculative early extraction (one candidate table only) never fires: `extractOverlapped` = 0 of 45. `listCollections` before STT costs about 6 ms.
- **The Jev failure.** One clip (bac1dd2f) failed in Jev with `Question "app" did not select a highest-probability option`. The Qwen fallback then took 9.3 s and misrouted the clip.

### Accuracy (headline set: 47 entries, 13 not entries)

| | qwen3-asr-flash pass | OpenRouter pass (concurrency 3) |
| --- | --- | --- |
| Routing accuracy on entries | **41/47 = 87.2%** | 42/47 = 89.4% |
| False rejections (real entry → failed) | 4 | 4 |
| Misrouted (saved to the wrong table) | 2 | 1 |
| False accepts (not an entry → saved) | **0/13** | 0/13 |
| Amount exact, all scored entries | 34/40 = 85.0% | 35/40 = 87.5% |
| Amount exact, given correct routing | 97.1% | 97.2% |
| Row count right (routed entries) | 39/40 | 40/41 |
| Relative date right | 2/2 | 3/3 |
| Estimated cost per pass | USD 0.040 | USD 0.039 |

The qwen pass got these headline clips wrong:

- **False rejections:**
  - 64db29ba: "chendol … Ten minutes …". The replay hears "ten minutes" where the original heard "Ten".
  - 5cb6b42b: "Owes me ten ringgit"
  - 9c7ffcd5: "Jeff owes me 1000 ringgit … in a pie yesterday"
  - bc7aabe5: the bicycle saving with the amount misheard
- **Misrouted:**
  - bac1dd2f: the Jeff invoice went to Savings Goals › Deposits, after the Jev failure
  - 3eea0242: "add five ringgit to the same bicycle" went to Expenses
- **Amount misses** with correct routing: f7409a87, where the replay transcript now carries an extra "Eighty $0.09".

Every false rejection was a short or misheard clip, and none of the 13 chit-chat clips was saved. At baseline the pipeline errs toward rejecting, not toward filing junk.

### STT choice: mai-transcribe-2 compared with qwen3-asr-flash

- **The OpenRouter route mostly ran on Qwen.** OpenRouter returned **429 "Provider returned 429"** (Retry-After 1 s) on **89 of 142** mai-transcribe-2 calls over the two OpenRouter passes. That happened at concurrency 3 and at concurrency 1 alike. A single sequential probe also got a 429 on its first call and 200s on the next two. Each 429 adds about 610 ms at p50 (1.4 s at p95) before the Qwen fallback, which is why the OpenRouter route's `toTranscript` is about 480 ms slower at p50.
- **Paired comparison on the 44 clips mai answered at least once** (37 in the headline set):

  | | mai-transcribe-2 | qwen3-asr-flash (same clips) |
  | --- | --- | --- |
  | Routed correctly | 25/27 | 24/27 |
  | False rejections | 1 | 1 |
  | Misrouted | 1 | 2 |
  | False accepts | 0/10 | 0/10 |
  | Amount exact | 21/22 | 20/22 |
  | STT call ms, p50 / p95 / avg | 849 / 2023 / 1006 | 765 / 1298 / 843 |
  | Price | USD 0.10 per audio hour | USD 0.126 per audio hour |

- **Transcripts.** mai writes digits ("RM10", "17.85", "1,000") where Qwen writes words or splits decimals ("1785", "three ringgit $0.62"). On one clip mai fixed an amount that Qwen had wrong (a938f29f: 3 vs 2), and on bac1dd2f mai's transcript was routed correctly where Qwen's was not. mai also mishears some Malay food words: "5 ringgit ASM today" for "five ringgit nasi lemak today". Both models return an empty transcript for the two clips first transcribed as "Thank you".
- **Verdict.** mai-transcribe-2 is slightly more accurate on these clips (one more correct route, one more exact amount out of 27) and slightly cheaper. It is also slower at p95, and the OpenRouter provider rate-limits about 60% of calls, so with the current fallback the route in practice runs as "Qwen, plus about 0.6 s of waiting". Keeping mai is worth it only if the 429s go away (a provider with no limit, or retrying once after `Retry-After` instead of falling back). Otherwise qwen3-asr-flash is the better default for latency. The accuracy gap is 1 to 2 clips out of 27, which is within noise for a set this small.

### Uncertain clips (left out of the headline)

The six silent clips are still silent on both models and are correctly rejected. The five garbled ones are all rejected: "Coffee five …", "If a chicken …", "And firing a coffee", "Since yesterday, for my", and "It from the invoice due yesterday". Nothing among them was falsely accepted.

### Spend for this baseline

| Run | Estimated (USD) | OpenRouter key delta (USD) |
| --- | --- | --- |
| Smoke test (2 clips × 2 routes) | 0.003 | 0 (all 429) |
| Baseline, both routes, concurrency 3 | 0.079 | 0.0004 |
| OpenRouter route again, concurrency 1 | 0.038 | 0.0037 |
| Direct OpenRouter probe (3 calls) | 0.0005 | |
| **Total** | **about 0.12** | |

One full 71-clip pass costs about USD 0.04 per STT route, and `--stt both` costs about USD 0.08.

## After (working tree on eff035d with the pipeline and background-processing changes, 2026-10-06)

`pnpm capture:bench --stt both --label after`, concurrency 3. Results: `.agent-logs/capture-bench-after.json`. Each pass also sets the per-capture `sttRoute` input (`qwen`, `openrouter`). A forced `openrouter` route still falls back to Qwen when OpenRouter fails, so the OpenRouter pass is also split by the model that actually answered.

Changes measured in this run:

- **Extraction paths.** The fast path (parsers plus Jev labels) is used when it is enough. The Qwen LLM runs only when needed, and starts early (speculatively) on the tenant's last-used table.
- **New hold rule.** A "none of these" result with an amount, or with a table at 0.2 or more, becomes `needs_confirmation` with suggestions.
- **Schema cache.** The apps and tables (`listCollections`) are cached, and now take 0 ms at p50.

In the throwaway tenant the "last-used table" is whatever the replay saved last, which is close to a live session.

### Latency (ms), p50 / p95

| Stage | qwen before | qwen after | OpenRouter route before | OpenRouter route after |
| --- | --- | --- | --- | --- |
| Until transcript shown | 839 / 1344 | **745 / 1271** | 1323 / 2879 | 1296 / 2362 |
| Decide (Jev) | 467 / 852 | 429 / 898 | 467 / 805 | 437 / 747 |
| Extract (`timings.extract`) | 1816 / 3456 | 1676 / 3575 | 1812 / 5563 | 1712 / 3725 |
| Extract on the critical path (`extractWait`) | about equal to extract | 1500 / 3578 | about equal to extract | 1580 / 3729 |
| Total, saved path | 3350 / 5080 | **2849 / 5166** | 4051 / 9708 | 3366 / 6270 |
| Wall, every clip | 2872 / 4914 | 2479 / 4496 | 3183 / 8127 | 2730 / 5854 |
| After the transcript is shown | 1968 / 3934 | 1735 / 3696 | 1788 / 5930 | 1381 / 3916 |

**Which extraction path ran** (qwen pass, 48 clips that reached extraction; the OpenRouter pass is nearly identical at 10 / 10 / 28):

| Path | Clips | `extractWait` p50 / p95 | Total on the saved path, p50 / p95 |
| --- | --- | --- | --- |
| fast (no LLM) | 10 | 3 / 19 | **1314 / 2032** (9 saved) |
| llm-speculative (started before Jev answered) | 11 | 1452 / 2040 | 2815 / 3167 |
| llm (after Jev) | 27 | 1763 / 3876 | 3222 / 5462 |

The fast path takes about 1.9 s off a capture. It only covers about a fifth of the clips, though, because most real clips name several items or a free-text item, which still needs the LLM. Speculation hit 11 times. When it hits, it saves about 0.3 s at p50 and about 1.8 s at p95. On the saved path, p50 dropped by 0.5 s and p95 stayed flat (qwen) or dropped by 3.4 s (OpenRouter route). The jev-failure fallback outlier at 9.3 s did not recur.

### Accuracy (headline set: 47 entries, 13 not entries)

| | qwen before | qwen after | OpenRouter route before | OpenRouter route after |
| --- | --- | --- | --- | --- |
| Saved to the right table | 41/47 (87.2%) | **43/47 (91.5%)** | 42/47 (89.4%) | **44/47 (93.6%)** |
| Held, right suggestion #1 | 0 | 2 | 0 | 1 |
| Held, 2nd suggestion | 0 | 0 | 0 | 0 |
| Right table, saved or as suggestion #1 | 87.2% | **95.7%** | 89.4% | **95.7%** |
| False rejections | 4 | **1** | 4 | **1** |
| Misrouted | 2 | 1 | 1 | 1 |
| False accepts / false holds | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| Amount exact (of 40) | 34 (85%) | **36 (90%)** | 35 (87.5%) | **36 (90%)** |
| Row count right | 39/40 | 40/42 | 40/41 | 40/42 |
| Relative date right | 2/2 | 4/4 | 3/3 | 4/4 |

What changed in the qwen pass:

- **Fixed:**
  - 9c7ffcd5 ("Jeff owes me 1000 … in a pie yesterday") is now saved to Invoices.
  - bac1dd2f (the first Jeff clip, misrouted after the Jev failure) is now saved to Invoices.
  - 5cb6b42b ("Owes me ten ringgit") is now held, with Invoices as suggestion #1.
  - bc7aabe5 (the bicycle clip with the amount misheard) is now held, with a savings table first.
- **Still wrong:**
  - 64db29ba ("chendol … Ten minutes …") is rejected.
  - 3eea0242 ("add five ringgit to the same bicycle") is still filed under Expenses.
  - f7409a87 still has the extra "Eighty $0.09" row from the transcript.
- **New regression:** 9f1f7580, "Nasi lemak, five ringgit. Cheesecake, 15." The fast path saved one row [5] and dropped the cheesecake. The multi-item check (`severalItems`) misses two items said as separate sentences when the second has no "ringgit". This is the only accuracy loss against the baseline, and it shows in the row count (40/42).
- **None of the 13 chit-chat clips** was saved or held, so the new hold rule has not let junk in.

### OpenRouter 429s, again

- On the OpenRouter pass, 50 of 71 mai-transcribe-2 calls returned 429 (70%). Only 21 clips were transcribed by mai, and the rest fell back to Qwen.
- Each fallback adds 523 ms at p50 (1655 ms at p95) before the Qwen call.
- The mai calls that went through took 814 / 2362 ms (p50 / p95).
- On the 18 headline clips mai transcribed, routing was 14/14 and amounts were 10/10. That is a small subset that leans toward easy clips.

### STT recommendation

**Make `qwen3-asr-flash` the default** (`STT_ROUTE=qwen`, or unset `OPENROUTER_STT_MODEL`):

- **The OpenRouter route was slower.** Its transcript-shown time was 1296 / 2362 ms against 745 / 1271 ms for Qwen, and its saved-path p95 was 6.3 s against 5.2 s.
- **That is mostly caused by the 429s.** With 70% of calls rate-limited, 70% of captures wait an extra half-second and then run on Qwen anyway.
- **Accuracy is the same at the level that matters.** Both routes put the right table first 95.7% of the time and got 36 of 40 amounts exact. mai's edge on digits ("17.85" against "1785") is real, but it shows in only 1 to 2 clips of 27.
- **Revisit mai if OpenRouter stops rate-limiting.** That could come from a dedicated provider, or from retrying once after `Retry-After: 1` instead of falling back. Re-run `--stt openrouter`. mai is a little cheaper (USD 0.10 against 0.126 per audio hour), but at about USD 0.0002 per clip the price difference does not matter.

### Spend for the after run

- Estimated: USD 0.091 for both passes (0.046 qwen, 0.045 OpenRouter route).
- OpenRouter key delta: USD 0.0007.
- The run costs a little more than the baseline (0.079): the speculative LLM extractions that ended up discarded are paid for. The extra is about USD 0.006 per 71-clip pass.
- Total spent on this benchmark so far: about USD 0.21.
