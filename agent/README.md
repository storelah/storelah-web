# Voice ingest agent

A LiveKit Agents worker (Node, `@livekit/agents` 1.9) that listens to the user in a LiveKit room and files what they say into the right table of their workspace, fast: deterministic parsers plus one Jev call per turn decide where an entry goes, and the agent says back where it went ("Saved 40 to Expenses."). Questions about the data ("how much did I spend on food this week?") go to a Qwen LLM with read-only tools. Typed entries from the web page take the same path.

Plan and decisions: `docs/plans/voice-ingest-agent.md`. Architecture summary: `docs/architecture/voice-agent.md`.

## Hot path

```
STT final ──▶ accumulate turn text ──▶ fire ONE Jev call, store Promise by turn
                                          │
end of turn ──▶ onUserTurnCompleted ──▶ await (≤ AGENT_JEV_TIMEOUT_MS); re-fire if the text changed
                                          │
                     decideRoute (pure) ──┼─▶ save      → writeRecord → say "Saved 40 to Expenses." → StopResponse
                                          ├─▶ clarify   → keep pending → say template → StopResponse
                                          ├─▶ correct   → undo / update / move → say template → StopResponse
                                          ├─▶ save/clarify + LLM (ingest_and_query) → say, then let the LLM answer
                                          └─▶ llm       → return; normal pipeline (preemptive run kept)
```

One Jev request per turn asks, in parallel: `intent`, `table` (every table plus `none_fits`), `label:<table>:<field>` for every select field (speculative fan-out), `answers_pending` (only while a clarification is open), `correction_kind`, and `pick:<role>` when the parsers found several candidates for one value. A Jev error or timeout never hangs the turn: input that looks like an entry is clarified, anything else goes to the LLM.

## Setup

1. `pnpm install`. Native builds the agent needs (`onnxruntime-node`, `@livekit/local-inference`, `protobufjs`) are already approved in `pnpm-workspace.yaml` (`onlyBuiltDependencies`).
2. `pnpm agent:download-files` once: downloads the VAD and turn-detector model files.
3. Copy the LiveKit / voice agent section of `.env.example` into `.env` (the dev values work with the local server as they are). The agent also needs the app's `DATABASE_URL`, `DASHSCOPE_API_KEY` (Qwen STT, TTS and LLM) and a Jev route (`TYPESAFE_AI_API_KEY` or `AI_GATEWAY_API_KEY`).

## Run locally

```bash
docker compose up -d postgres minio livekit   # LiveKit server on ws://localhost:7880, keys devkey / secret
pnpm db:setup                                 # first time only
pnpm agent:dev                                # the worker; registers as AGENT_NAME (ingest-agent)
pnpm dev                                      # the web app
```

Open http://localhost:3000/voice, sign in, press **Start talking**. The page asks `POST /api/livekit/token` for a token; the token carries an explicit dispatch of `AGENT_NAME` with `{tenantId, userId}` as job metadata, so LiveKit starts the agent in the new room as soon as the user joins.

The local server (`infra/livekit.yaml`) advertises `127.0.0.1` and muxes all WebRTC UDP through port 7882, with ICE over TCP on 7881; that is enough for a browser and the worker on the same machine. To test from a phone on the LAN, set `rtc.node_ip` to the computer's LAN IP and `LIVEKIT_PUBLIC_URL=ws://<lan-ip>:7880` (browsers only grant the microphone on `https` or `localhost`, so a phone also needs the app behind HTTPS).

## Environment

| Variable | Default | What it does |
| --- | --- | --- |
| `LIVEKIT_URL` | — | LiveKit server URL for the worker and the token route (`ws://localhost:7880` locally) |
| `LIVEKIT_PUBLIC_URL` | `LIVEKIT_URL` | URL handed to the browser, when it differs |
| `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` | — | Key pair (`devkey` / `secret` locally) |
| `AGENT_NAME` | `ingest-agent` | Worker name; the token route dispatches this name |
| `AGENT_T_TABLE` | `0.6` | Minimum probability of the chosen table |
| `AGENT_T_MARGIN` | `0.2` | Minimum gap between the chosen table and the runner-up |
| `AGENT_T_LABEL` | `0.5` | Minimum probability for a select-field label to be filled |
| `AGENT_T_INTENT` | `0.5` | Minimum probability of the intent answer |
| `AGENT_T_PICK` | `0.6` | Minimum probability for a pick among parsed values |
| `AGENT_JEV_TIMEOUT_MS` | `800` | Budget for awaiting Jev at end of turn |
| `AGENT_JEV_MODEL` | `jev-1.13.0` | Pinned Jev model |
| `AGENT_REQUIRE_AMOUNT` | `true` | A table's first currency field is required |
| `AGENT_TIME_ZONE` | `Asia/Kuala_Lumpur` | "Today", relative dates, times said aloud |
| `AGENT_HISTORY_TURNS` | `3` | Previous turns sent to Jev as context |
| `AGENT_TURN_LOG` | `.agent-logs/turns.jsonl` | Per-turn timing log |
| `QWEN_AGENT_LLM` | `QWEN_MODEL_EXTRACT` | Chat model for questions about the data |
| `QWEN_REALTIME_ASR_MODEL` | `qwen3-asr-flash-realtime` | Realtime speech-to-text |
| `AGENT_STT_GATE` | `true` | Send audio to the ASR only while the local VAD hears speech (see "Speech-to-text billing") |
| `AGENT_STT_PREROLL_MS` | `500` | Audio from before speech start sent with it, so the first syllable is kept |
| `AGENT_STT_HANGOVER_MS` | `800` | Audio still sent after the last voiced moment, so the server's 400 ms VAD closes the utterance |
| `AGENT_STT_VOCAB_MAX_CHARS` | `400` | Cap on the vocabulary hint sent as `corpus.text` (see "Echo and noise") |
| `AGENT_VAD_ACTIVATION` | `0.6` | Silero activation threshold, for the session VAD and the STT gate (Silero's default is 0.5) |
| `AGENT_VAD_MIN_SPEECH_MS` | `250` | Silero minimum speech duration before speech starts (default 50) |
| `AGENT_INTERRUPT_MIN_MS` | `700` | Speech needed to interrupt the agent (`turnHandling.interruption.minDuration`, SDK default 500) |
| `AGENT_INTERRUPT_MIN_WORDS` | `2` | Words in the transcript needed to interrupt it (`interruption.minWords`, SDK default 0) |
| `AGENT_FALSE_INTERRUPTION_MS` | `2000` | Silence after a pause with no transcript before the agent resumes (`falseInterruptionTimeout`) |
| `AGENT_TURN_FILTER` | `true` | The echo and noise filter (`agent/session/turn-filter.ts`) |
| `AGENT_ECHO_WINDOW_MS` | `800` | After the agent stops, how long heard speech can still be its echo |
| `AGENT_ECHO_MIN_OVERLAP` | `0.6` | Share of a heard text's words found in the agent's recent speech for it to be echo |
| `QWEN_TTS_MODEL` | `qwen3-tts-flash-realtime` | Realtime text-to-speech |
| `QWEN_TTS_VOICE` | `Cherry` | TTS voice |

All of them are read in `agent/config.ts` (the token route reads the LiveKit ones and `AGENT_NAME` in `src/app/api/livekit/livekit-env.ts`).

## Tests and checks

| Command | Needs | What it checks |
| --- | --- | --- |
| `pnpm agent:test` | nothing (no network) | Parsers (English, Malay, Manglish amounts, dates, quantities), routing on synthetic Jev answers, templates, idempotent writes, pending merge |
| `pnpm agent:eval` | Jev key | Binning accuracy over the labelled utterances against live Jev, and a `AGENT_T_TABLE` × `AGENT_T_MARGIN` sweep |
| `pnpm agent:speech-check` | `DASHSCOPE_API_KEY` | Realtime STT on a WAV file and TTS to a WAV file |
| `pnpm exec tsx --tsconfig tsconfig.json agent/tests/stt-gate-live.ts` | `DASHSCOPE_API_KEY` (≈ $0.008) | STT gate off vs on over 80 s of mostly quiet audio: transcripts, end-of-speech → final latency, seconds sent |
| `pnpm agent:latency` | a turn log | p50 / p95 per route from `AGENT_TURN_LOG` |

## Speech-to-text billing

DashScope bills `qwen3-asr-flash-realtime` per second of audio **sent** ($0.00009/s international), silence included: streaming an open microphone for an hour costs $0.32 however little the user says. So the STT stream is gated (`agent/speech/qwen-stt.ts`, `SttGate`): it opens its own stream on the session's Silero VAD, keeps a 500 ms pre-roll while nobody speaks and sends nothing, flushes the pre-roll on start of speech, streams live, and keeps sending real audio for 800 ms after the last voiced window (longer while the server still reports the utterance open, up to 5 s more) so DashScope's own VAD closes the utterance exactly as before. Transcript times stay on the stream clock (each session maps its sent runs back), and if the VAD fails the gate opens for good.

The socket stays open between utterances: an open session with no audio costs nothing. The server closes a session after 300 s without audio (measured; close code 1007) and the stream reopens one at once (≈ 120 ms), so speech never waits for a handshake.

Each stream logs `[stt] sent 7.0 s of 79.8 s (9%)` every 60 s of audio and when it ends; `QwenRealtimeSTT.audioUsage` / `QwenSpeechStream.audioUsage` expose the same counters.

Measured (2026-10-06, `agent/tests/stt-gate-live.ts`, two TTS clips in 80 s of quiet): same transcripts, end of speech → final 694 / 425 ms ungated vs 706 / 439 ms gated, 79.8 s vs 7.0 s sent.

## Echo and noise

On a loudspeaker the agent hears itself, and room noise comes back from the ASR as one-word fragments. On 2026-10-06
the voice channel went: agent "Expenses in … or …?" / you "Like." / agent "Which one …?" / you "If." / agent "I can't
save entries …" / you "It." — each fragment a turn (Jev, often the LLM and its speech) that also cut the agent off.
And once the ASR returned its own vocabulary hint as the transcript ("Car Maintenance Log, Maintenance Logs, Daily
Spending Tracker, …"), and a pending entry was logged from it. Four layers:

1. **Browser** (`src/components/voice/useVoiceRoom.ts`, `micCaptureOptions`): the mic is published with
   `echoCancellation`, `noiseSuppression`, `autoGainControl` on and `voiceIsolation` where `getSupportedConstraints()`
   lists it. The agent's audio plays through LiveKit's attached `<audio>` element, i.e. through WebRTC, which the
   browser's echo canceller uses as its reference. With the browser voice (`AGENT_TTS=browser`, speechSynthesis, no
   reference) the published mic is muted while it speaks (the echo guard).
2. **Interruptions** (`buildInterruption` in `config.ts`): `minDuration` 700 ms and `minWords` 2, false-interruption
   resume on; Silero at activation 0.6 and 250 ms minimum speech (`vadOptions`), for both the session and the STT gate.
   A one-word turn spoken while the agent is talking is skipped by the SDK (fewer words than `minWords`).
3. **Vocabulary echo** (`src/lib/ingest/vocab-echo.ts`, `stripVocabularyEcho`): every transcript the STT emits, and
   the web pipeline's, has any run of ≥ 3 of the user's app/table names in list form removed; a transcript that was
   nothing else is not emitted. The hint itself is now one sentence ("Names the speaker may say: …."), capped at
   `AGENT_STT_VOCAB_MAX_CHARS`.
4. **Turn filter** (`agent/session/turn-filter.ts`), before any Jev, LLM or TTS work: a heard text is dropped as
   *echo* (began while the agent spoke or ≤ `AGENT_ECHO_WINDOW_MS` after, and ≥ `AGENT_ECHO_MIN_OVERLAP` of its words
   are in what the agent just said — unless it began after the agent stopped and reads as an answer: a command word, a
   number, a table or app name), *filler* (≤ 2 words, all filler: "Like." "If." "It." "Uh."), *noise* (≤ 2 words over
   the agent with no number, command word or name; not when it answers a pending question) or *vocabulary*. It runs on
   each STT final (`QwenRealtimeSTT.transcriptFilter`: a dropped final never reaches the SDK, so it neither interrupts
   nor starts a turn), on the turn's joined text before the router call is fired (`TurnStore` `shouldFire`), in
   `llmNode` (no LLM request, preemptive included, for a dropped text) and in `onUserTurnCompleted` (StopResponse,
   nothing said, nothing written). "yes", "no", "the first one", "undo", "lunch 12 ringgit" and table names pass.

Each drop is a turn-log line with route `ignored` and the reason as `route_detail`; `pnpm agent:latency` counts them by
reason and leaves them out of the latency tables. A clarification is also only asked and logged (a
`needs_confirmation` capture) for a plausible entry: a parsed value, a table at ≥ `AGENT_T_TABLE`, or the open question
asked again (`plausibleEntry`); otherwise nothing is asked.

Known limits: a real barge-in that repeats the agent's own words ("lunch 40 ringgit" over "You spent 40 ringgit on
lunch") is taken for echo; a one-word answer said over the agent's question is skipped (minWords); with the browser
voice on a loudspeaker the barge-in level meter can still hear the speaker.

## Push-to-talk (capture-reply channels)

The four layers above were not enough on a laptop loudspeaker: the agent's own speech still came back through the open
mic, VAD took it for the user and the agent stopped talking mid-sentence. Filtering cannot fully fix an open mic next
to a speaker, so the record button's voice channel (dispatch purpose `capture_reply`) is **push-to-talk**; the /voice
page (`voice`) keeps VAD turns as before.

- The session runs with `turnHandling.turnDetection: "manual"` (`sessionTurnHandling` in
  `agent/session/push-to-talk.ts`): the SDK starts no turn and no interruption on VAD. The STT's Silero gate still
  runs, so only speech is sent to (and billed by) the ASR.
- The agent's input audio is off (`session.input.setAudioEnabled(false)`) except during a hold, and the page publishes
  the mic muted, unmuting only while the nav-bar mic is held.
- `voice.turn_start` (hold): `session.interrupt()` (holding is an explicit barge-in: the agent stops at once),
  `session.clearUserTurn()`, input audio on. A repeated start only interrupts again (what was said is kept).
- `voice.turn_end` (release): input audio off, then the turn is committed with
  `AgentActivity.commitUserTurn({ audioDetached: true })` (via `session._activity`; `AgentSession.commitUserTurn()`
  has no options): the SDK pushes 500 ms of silence through the STT so the last words are finalised, waits for the
  final (falling back to the interim), then `onUserTurnCompleted` routes it exactly like a spoken turn (ingest router,
  or the LLM). An end without a hold does nothing. The ring shows "Working out what you said" from the release until
  the turn arrives (at most 4 s).
- An empty committed turn (a hold with no speech, or only filler/vocabulary) is ignored: StopResponse, nothing said,
  a turn-log line `ignored` / `empty` (or the filter's reason). Speech heard during a hold is never judged as *echo* or
  *noise* (`EchoGuard.hold`): the user said "I am talking now" and the agent was cut. The filler and vocabulary rules
  still apply.
- The capture's own question (`ingest.submit_text` with `capture_id`) is text and unaffected.

Both RPCs take no payload, answer `{"ok": true}` at once, and are idempotent; they go through the same identity check
and readiness wait as the other methods. A `voice` session answers `{"ok": false, "error": "This session is not
push-to-talk."}`.

## Consumption log

Every billed call of a session goes to the usage queue (`src/lib/usage/queue.ts`: flow `ingest`, the dispatch metadata's user and tenant) under one conversation id, UUIDv5 of the session id, which is also the `voice_conversations` row (`agent/usage/meter.ts`). The queue adds it to the daily rollup `ai_usage_daily` and, if the debug-log setting keeps it, writes a per-call row to `ai_usage_log` (see `docs/architecture/admin.md`, "Usage data model"):

| Step | Unit | Quantity | When |
| --- | --- | --- | --- |
| `asr` | seconds | audio sent to the ASR since the last checkpoint (`QwenRealtimeSTT.audioUsage`); seconds heard in the payload | every 60 s and at the end |
| `tts` | chars | characters sent to the provider (turns + startup prewarm); cached characters and audio ms in the payload, free. Browser voice: model `browser-tts`, 0, characters spoken in the payload | every 60 s and at the end |
| `llm.answer` / `llm.tool` / `llm.preemptive` | tokens | the stream's usage chunk (`QwenLLM` watches each stream); a stream closed before it (discarded preemptive run, interruption) is `llm.preemptive` with the input estimated from the chat context (≈ 4 chars/token, flagged `estimated`) | per request |
| `decide` | tokens | Jev, logged by `askJev`; the router call runs inside `withUsageContext(meter.contextFor("decide"))` | per call |

The meter totals the conversation itself: it subscribes to its conversation id (`observeUsage`), so it sees every call above as it is logged (including `askJev`'s), keeps one line per (step, model, unit), and at each checkpoint costs what came in since the last one with the queue's cached price list (`costOf`; a failed price lookup leaves those calls for the next checkpoint). The checkpoint then flushes this job process's usage queue and upserts the summary: the agent's counters (duration, turns, seconds heard, cached characters, audio played) plus `cost_usd`, `breakdown` (`asr`, `tts`, `llmBuild`, `llmIngest`, `jev`, `other`; voice LLM is `llmIngest`) and `lines`. Nothing is read back from per-call rows. The last checkpoint runs from `ctx.addShutdownCallback` (bounded to 10 s). The hot path only bumps counters. Prices: `pnpm models:seed`.

The speech checkpoints are billing rows, not latencies: they are logged with no duration (the window is in the payload), and so is a discarded `llm.preemptive` stream, so the rollup's latency figures for the agent's calls hold only real call durations (`llm.answer`, `llm.tool`, `decide`).

### Latency

The meter also records timing samples, at no cost, into `latency_daily` through the same queue (`logTiming`; see `docs/architecture/admin.md`, "Latency"). None of them is a billed call, so nothing is counted twice:

| Sample | Scope | Measured | Source |
| --- | --- | --- | --- |
| `ingest.voice_turn.save` / `.clarify` / `.correct`, `voice.answer` (route `llm`) | request | end of the user's turn → first audio of the reply (`first_tts_audio`); a reply never heard is an untimed error | the turn log's line, via `TurnLogger.onWrite` → `meter.turnTimed` |
| `voice.capture_reply` | request | a handed-off web capture: `ingest.submit_text` with `capture_id` received → first audio (the acknowledgement), whatever the route | the same line (`capture_id` set) |
| `voice.jev_wait` | step | end of turn → Jev's answer in hand (`jev_done`) | the same line |
| `voice.db_save` | step | a save turn's record write (`db_done − jev_done`) | the same line |
| `voice.agent_ready` | step | the agent joined the room → session started and RPCs answered (schema, models, `session.start`) | `agent/main.ts` |
| `voice.capture_first_audio` | step | the session's first handed-off capture: the agent joined the room → its acknowledgement's first audio (`since_join_ms + first_tts_audio`) | the turn log's line |
| `asr.final` | step | speaker stopped (the server's `audio_end_ms` on the stream clock, which runs in real time) → final transcript; includes the server VAD's 400 ms silence window | `QwenRealtimeSTT.onFinalLatency` |
| `tts.first_audio` / `tts.first_audio.cached` | step | text handed to the provider (or the phrase cache) → first audio frame, per synthesis. For an LLM reply streamed to the provider this includes waiting for the first full sentence | `TtsUsage.onFirstAudio` |
| `llm.first_token` | step | LLM request → first content or tool-call chunk | `QwenLLM`'s usage report (`firstTokenMs`) |

The turn latencies are also kept per conversation on its summary row (`timed_turns`, `turn_latency_ms_sum`, `turn_latency_ms_max`, `turn_latency_hist`), which the conversation's admin page shows as avg / p50 / p95. The turn log file (`AGENT_TURN_LOG`) and `pnpm agent:latency` are unchanged.

The per-call debug log follows the agent process's own `USAGE_CALL_LOG` / `USAGE_CALL_LOG_SAMPLE` / `USAGE_CALL_LOG_DAYS` (default: failed calls plus 2% of conversations, all their calls; 14 days). Sampling is per request, so a sampled conversation keeps every call and shows them on its admin page.

## Module map

| Path | What it holds |
| --- | --- |
| `contracts.ts` | Shared types and wire formats (events, RPC names and payloads, dispatch metadata). Types only |
| `config.ts` | Every threshold, timeout and model name, from the environment |
| `main.ts` | Worker entrypoint (`dev`, `start`, `download-files`) |
| `router/` | Jev question builder, the Jev call with timeout, pure `decideRoute`, spoken templates |
| `extract/` | Deterministic parsers and the record builder |
| `session/` | The `IngestAgent` and the hot path in `onUserTurnCompleted`; the echo and noise filter (`turn-filter.ts`); push-to-talk for capture-reply channels (`push-to-talk.ts`) |
| `db/` | Schema snapshot, `writeRecord`, undo / update / move (record id = UUIDv5(session, turn, table), insert on conflict do nothing) |
| `llm/` | Read-only tools for questions (parameterised SQL, aggregation in SQL) |
| `livekit/` | RPC methods, the `ingest.events` text stream and the `agent.activity` stream (`activity.ts`) |
| `speech/` | Qwen realtime STT and TTS adapters over DashScope WebSockets |
| `observability/` | Per-turn timing log and the latency report |
| `usage/` | The conversation meter: billed calls, their cost per (step, model, unit), and the `voice_conversations` summary |
| `tests/` | Unit tests, labelled utterances, the live eval |

Web side: `src/app/api/livekit/token/route.ts` (token + dispatch), `src/app/(app)/voice/page.tsx` and `src/components/voice/` (the page, using `livekit-client` directly).

## Wire format

**Dispatch metadata** (job metadata, set by the token route and signed into the token): `{"tenantId": "...", "userId": "...", "purpose": "voice" | "capture_reply"}` (`purpose` absent: `voice`). `capture_reply` sessions are push-to-talk (above).

**Events**: the agent publishes one JSON object per change on the text stream topic `ingest.events`:

```json
{
  "record_id": "uuid | null",
  "turn_id": "string",
  "status": "saved | needs_clarification | undone | updated | moved | confirmed",
  "table": "Expenses",
  "table_key": "t0",
  "fields": { "amount": 40, "category": "Petrol" },
  "confidence": 0.82,
  "alternatives": [{ "table": "Expenses", "table_key": "t0", "probability": 0.82 }],
  "said": "Saved 40 to Expenses.",
  "at": "2026-10-05T10:00:00.000Z"
}
```

The page shows one card per record (or per turn while there is no record yet); a later event for the same record replaces it.

**RPC** methods on the agent participant (payload and response are JSON strings; keep payloads small, the RPC limit is 15 KiB):

| Method | Payload | Does |
| --- | --- | --- |
| `ingest.confirm` | `{turn_id}` | Saves a pending entry as proposed |
| `ingest.undo` | `{record_id}` | Moves the record to trash (restorable) |
| `ingest.reassign_table` | `{record_id, table}` | Moves the record to another table; the page sends the table **key** (`table_key` from events and alternatives) |
| `ingest.submit_text` | `{text, capture_id?, intent?, already_saved?}` | Without `capture_id`: runs typed text through the same turn processing as speech. With it: replies by voice to a web capture handed off to the agent (below) |
| `voice.turn_start` | none (`""` or `{}`) | Push-to-talk, `capture_reply` only: the mic is held. Stops the agent's speech now, clears any partial turn, starts listening |
| `voice.turn_end` | none (`""` or `{}`) | Push-to-talk, `capture_reply` only: the mic is released. Stops listening and commits the held turn (routed like speech; empty → ignored) |

Response: `{"ok": true, "event"?: IngestEvent}` or `{"ok": false, "error": "..."}`. The page merges a returned event as if it had arrived on the stream.

**Readiness** (`agent/livekit/readiness.ts`, `agent/livekit/rpc-method.ts`). The page calls as soon as the agent participant appears, which is before the session exists (schema load, models, `session.start`). A method that is not registered yet is answered by LiveKit with `UNSUPPORTED_METHOD` ("Method not supported at destination") and the call is lost, so `main.ts` registers every method right after `ctx.connect()`. A call that arrives early passes the identity, size and payload checks, then waits for the session (at most 10 s, and never past the caller's `responseTimeout` minus 2 s); once `session.start` and `agent.attach` are done it runs. If the session is still not ready it fails with `RpcError` code `503` (`RPC_NOT_READY`), which the page retries; a session that failed to start answers `{"ok": false, "error": "The assistant could not start."}`. When ready, the agent sets its participant attribute `ingest.ready = "1"` (`READY_ATTRIBUTE`) and logs `voice.agent_ready` (joined → ready).

The page (`src/components/voice/useVoiceRoom.ts`) waits for `ingest.ready` (6 s fallback for an older agent), then calls with retries (`src/lib/audio/rpc-retry.ts`): `UNSUPPORTED_METHOD` (1400), `RECIPIENT_NOT_FOUND` (1401) and `RPC_NOT_READY` (503) are always retried (the handler never ran); `CONNECTION_TIMEOUT` (1501) and `RESPONSE_TIMEOUT` (1502) only for a handed-off capture, which is idempotent: the agent replies once per `capture_id` per session (`OncePerCapture`), and a repeat call gets the first call's result. Backoff 250 ms, 500 ms, 1 s, then 2 s, giving up 10 s after the first attempt. A capture that still could not be delivered shows "Couldn't reach the assistant. Tap to try again." (tapping it sends it again); a raw RPC error is never shown.

**Handed-off web captures** (`agent/session/handoff.ts`; the web side is `docs/architecture/capture-pipeline.md`, "Intent & handoff"). The capture dock calls `ingest.submit_text` with `capture_id` (uuid of the `captures` row), `intent` (the row's `decision.intent.choice`: `ingest | query | ingest_and_query | correction | other`) and `already_saved` (true when the web pipeline saved the entry part, i.e. status `saved` / `confirmed`). `intent` and `already_saved` are ignored without `capture_id`; `text` is the capture's transcript.

0. The channel is opened with a token whose dispatch metadata has `purpose: "capture_reply"` (the token route's optional body `{purpose}`; the /voice page sends `"voice"`, the default). Such a session says no "Ready.": the first thing heard is the acknowledgement below. The token is fetched when the record button is pressed, before the capture exists, so the capture itself always comes by RPC.
1. The capture is looked up under the session's tenant (RLS) and must have `user_id` = the session's user; otherwise `{"ok": false, "error": "No such capture." | "Not your capture."}` and nothing is said.
2. A fixed acknowledgement is spoken at once (≤ 6 words, prewarmed in the phrase cache): `query` "Let me check.", `correction` "Fixing that.", `ingest_and_query` with `already_saved` "Saved. Now, your question.", `other` "Okay.", anything else "Let me check.".
3. `query` / `ingest_and_query` / `other` (and `ingest`): no Jev call; the LLM replies (read-only tools) with a system note saying what was already said, and with `already_saved` not to save again or talk about saving. `correction`: the session's last record is seeded from the user's newest capture that saved a record (`status` saved / confirmed, newest first, its record still live; the agent's own captures count too), then the ordinary correction route runs with the intent forced to `correction` (Jev is still asked for the kind of correction and the target table, behind the acknowledgement; if it fails, undo words undo and a parsed value changes the entry). No `intent`: the ordinary turn, Jev included.

The RPC answers `{"ok": true}` once the reply is under way (a correction: once it is done); its events arrive on `ingest.events` as usual. The turn is timed as `voice.capture_reply`: RPC received → first audio (the acknowledgement). The session's first capture reply is also timed from the agent joining the room (`voice.capture_first_audio`; the turn log's `since_join_ms` + `first_tts_audio`), which is the channel opening to the acknowledgement being heard, agent side.

**Activity**: what the agent is doing, for the record button's activity ring, on the text stream topic `agent.activity`, one message per change (never on a timer): `{"active": ["thinking", "reading"], "label": "Reading Expenses…", "at": "…"}` (`AgentActivityEvent`; `active: []` is idle). The `label` names the work: "Working out what you said" (push-to-talk: released, the turn being finalised), "Understanding what you want" (the Jev call), "Thinking…" (the LLM), "Reading Expenses…", "Saving to Expenses", "Replying" (`ACTIVITY_LINE` in `agent/livekit/activity.ts`). `Activity` is `listening | thinking | reading | saving | replying | fixing`; several can be on at once. Sources (`agent/livekit/activity.ts`, an `ActivityTracker` from `src/lib/audio/activity.ts` on `SessionState.activity`):

| Activity | While |
| --- | --- |
| `thinking` | a push-to-talk turn being finalised after the release; Jev is awaited (`processTurn`); each LLM request until its first content or tool-call chunk (`QwenLLM`, `watchThinking`); the session's `thinking` state |
| `reading` | a read-only tool runs (`get_records`, `get_summary`, named after the table); a correction's last saved entry is loaded |
| `saving` | `writeRecord`, update, undo, move (spoken or typed turns, and the confirm / undo / reassign RPCs) |
| `fixing` | the correction route; the undo and reassign RPCs |
| `replying` | the session's `speaking` state (with `AGENT_TTS=browser` the page adds its own speech) |

Each activity stays on at least 250 ms, so a fast read does not flicker; an activity begun again within that time carries on. The page falls back to `lk.agent.state` when no event arrives (an older agent).

The page also reads two standard LiveKit Agents channels: the agent participant's `lk.agent.state` attribute (`initializing`, `idle`, `listening`, `thinking`, `speaking`) and the `lk.transcription` text stream (live transcripts; the stream's sender identity is the speaker).

## Tuning thresholds

Run `pnpm agent:eval` after changing the labelled set or the Jev model. It prints accuracy and, for each `AGENT_T_TABLE` / `AGENT_T_MARGIN` pair, how many turns would save, clarify, or save wrongly. Pick the pair with an acceptable wrong-save rate, then set it in the environment; no code change is needed. Raising `AGENT_T_TABLE` or `AGENT_T_MARGIN` asks more often and saves wrongly less. `AGENT_JEV_TIMEOUT_MS` trades latency for fewer "jev_unavailable" clarifications: check `pnpm agent:latency` (`jev_done` p95) before lowering it.

## Deploying on Railway

The worker is a long-running process, so it runs as its own Railway service from this repo, next to the web service:

- Start command: `pnpm agent:start`. Run `pnpm agent:download-files` in the build step (or the start command) so the model files are present.
- Environment: the same `DATABASE_URL`, DashScope and Jev variables as the web service, plus the LiveKit and `AGENT_*` variables above. `AGENT_NAME` must match on both services.
- The worker only makes outbound connections (WebSocket to the LiveKit server, HTTPS to DashScope and Jev), so Railway hosts it without trouble.

The LiveKit **server** is the hard part. WebRTC media wants UDP, and Railway does not offer inbound UDP. Options, in order of effort:

1. **LiveKit Cloud**: point `LIVEKIT_URL` / keys at a Cloud project; nothing to host.
2. **A small VM** (any provider with UDP) running `livekit/livekit-server` with a real config: TLS on the signalling port, `rtc.use_external_ip: true`, a UDP port range open in the firewall.
3. **Railway with TCP only**: the server's `rtc.tcp_port` gives ICE over TCP and an embedded TURN server (`turn:` section, TLS on 443) can relay for clients behind strict networks. It works, but media over TCP has worse latency under packet loss; treat it as a fallback, not the plan.
