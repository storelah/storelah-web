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
| `voice.jev_wait` | step | end of turn → Jev's answer in hand (`jev_done`) | the same line |
| `voice.db_save` | step | a save turn's record write (`db_done − jev_done`) | the same line |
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
| `extract/` | Deterministic parsers and the record builder (re-exported from `src/lib/ingest/`, shared with the web capture pipeline) |
| `session/` | The `IngestAgent` and the hot path in `onUserTurnCompleted` |
| `db/` | Schema snapshot, `writeRecord`, undo / update / move (record id = UUIDv5(session, turn, table), insert on conflict do nothing) |
| `llm/` | Read-only tools for questions (parameterised SQL, aggregation in SQL) |
| `livekit/` | RPC methods and the `ingest.events` text stream |
| `speech/` | Qwen realtime STT and TTS adapters over DashScope WebSockets |
| `observability/` | Per-turn timing log and the latency report |
| `usage/` | The conversation meter: billed calls, their cost per (step, model, unit), and the `voice_conversations` summary |
| `tests/` | Unit tests, labelled utterances, the live eval |

Web side: `src/app/api/livekit/token/route.ts` (token + dispatch), `src/app/(app)/voice/page.tsx` and `src/components/voice/` (the page, using `livekit-client` directly).

## Wire format

**Dispatch metadata** (job metadata, set by the token route and signed into the token): `{"tenantId": "...", "userId": "..."}`.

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
| `ingest.submit_text` | `{text}` | Runs typed text through the same turn processing as speech |

Response: `{"ok": true, "event"?: IngestEvent}` or `{"ok": false, "error": "..."}`. The page merges a returned event as if it had arrived on the stream.

The page also reads two standard LiveKit Agents channels: the agent participant's `lk.agent.state` attribute (`initializing`, `idle`, `listening`, `thinking`, `speaking`) and the `lk.transcription` text stream (live transcripts; the stream's sender identity is the speaker).

## Tuning thresholds

Run `pnpm agent:eval` after changing the labelled set or the Jev model. It prints accuracy and, for each `AGENT_T_TABLE` / `AGENT_T_MARGIN` pair, how many turns would save, clarify, or save wrongly. Pick the pair with an acceptable wrong-save rate, then set it in the environment; no code change is needed. Raising `AGENT_T_TABLE` or `AGENT_T_MARGIN` asks more often and saves wrongly less. `AGENT_JEV_TIMEOUT_MS` trades latency for fewer "jev_unavailable" clarifications: check `pnpm agent:latency` (`jev_done` p95) before lowering it.

## Deploying on Railway

The worker is a long-running process, so it runs as its own Railway service from this repo, next to the web service:

- Settings: declare it in `.railway/railway.ts` next to `storelah-web`, then `railway config plan` and `apply` (see `docs/setup/railway.md`, Deploy settings). Build `pnpm agent:download-files`, so the model files are present; start `pnpm agent:start`; no pre-deploy, no health check:

  ```ts
  const storelahAgent = service("storelah-agent", {
    source: github("storelah/storelah-web", { branch: "main", checkSuites: false }),
    build: "pnpm agent:download-files",
    start: "pnpm agent:start",
  });
  ```

  Add it to the project's `resources`. New Railway services cannot read a `railway.json`; this replaces the old `agent/railway.json`.
- Environment: the same `DATABASE_URL`, DashScope and Jev variables as the web service, plus the LiveKit and `AGENT_*` variables above. `AGENT_NAME` must match on both services.
- The worker only makes outbound connections (WebSocket to the LiveKit server, HTTPS to DashScope and Jev), so Railway hosts it without trouble.

The LiveKit **server** is the hard part. WebRTC media wants UDP, and Railway does not offer inbound UDP. Options, in order of effort:

1. **LiveKit Cloud**: point `LIVEKIT_URL` / keys at a Cloud project; nothing to host.
2. **A small VM** (any provider with UDP) running `livekit/livekit-server` with a real config: TLS on the signalling port, `rtc.use_external_ip: true`, a UDP port range open in the firewall.
3. **Railway with TCP only**: the server's `rtc.tcp_port` gives ICE over TCP and an embedded TURN server (`turn:` section, TLS on 443) can relay for clients behind strict networks. It works, but media over TCP has worse latency under packet loss; treat it as a fallback, not the plan.
