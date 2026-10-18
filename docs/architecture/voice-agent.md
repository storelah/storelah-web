# Voice agent

```
browser /voice ──token──▶ POST /api/livekit/token ──▶ LiveKit token + agent dispatch {tenantId, userId}
      │
      └──WebRTC──▶ LiveKit server ◀──WebSocket── agent worker (pnpm agent:start)
                                                   │
        mic ─▶ Qwen realtime STT ─▶ turn text ─▶ Jev (one call) ─▶ decideRoute ─▶ save | clarify | correct | llm
                                                                                   │
                                          Postgres (records, captures) ◀───────────┘   Qwen realtime TTS ─▶ speaker
```

A second way in for entries, next to the capture pipeline (`capture-pipeline.md`): a live conversation instead of one clip per request. The worker lives in `agent/` (setup, commands and wire formats in `agent/README.md`); the plan with every decision is `docs/plans/voice-ingest-agent.md`.

## Pieces

1. **Token route** `POST /api/livekit/token` (`src/app/api/livekit/token/route.ts`). `guardApi()` first: visitors 401, no pre-release code 403, and as a POST it is refused while an admin simulates an account (read-only). Creates a fresh room `voice-<user>-<random>`, signs a token for identity = user id with join / publish / subscribe / data grants, and adds a `RoomConfiguration` with one `RoomAgentDispatch` (`AGENT_NAME`, metadata `{tenantId, userId}`). The agent trusts that metadata because only the server can sign it.
2. **Page** `/voice` (`src/app/(app)/voice/page.tsx`, `src/components/voice/`). `livekit-client` directly: publishes the mic, plays the agent's audio, shows the agent state (`lk.agent.state` attribute), live transcripts (`lk.transcription` text stream) and one card per entry from the `ingest.events` text stream, with Confirm / Undo / Move and a text box, all as RPCs to the agent participant.
3. **Worker** (`agent/main.ts`, `agent/session/`). Per job: loads a schema snapshot of the tenant's tables, then runs each user turn through the hot path below. Typed text (`ingest.submit_text`) takes the same path.
4. **LiveKit server**. Locally `docker compose up -d livekit` with `infra/livekit.yaml` (dev keys, UDP mux on 7882, ICE/TCP on 7881, node IP 127.0.0.1).

## Hot path, per turn

1. While the user speaks, each final STT segment is added to the turn text and ONE Jev request is fired for it (intent, table, every select label, a pending-answer check, the correction kind, and picks among parsed values); the Promise is kept by turn.
2. At end of turn (`onUserTurnCompleted`) the agent awaits that Promise for at most `AGENT_JEV_TIMEOUT_MS` (800 ms), re-firing only if the text changed.
3. `decideRoute` (pure, `agent/router/`) turns the answers plus the deterministic parse (amounts, dates, quantities in English and Malay) into a route: **save** (write, say "Saved 40 to Expenses.", stop), **clarify** (keep a pending record, ask one short question), **correct** (undo / change a value / move the last record), or **llm** (questions and chat, answered by Qwen with read-only SQL tools). Thresholds are `AGENT_T_*`.
4. Jev error or timeout: ingest-looking input clarifies, anything else goes to the LLM. Nothing waits indefinitely.

Writes go through `withTenant` (RLS), with record id = UUIDv5(session, turn, table) and `on conflict do nothing`, so a retried turn never doubles a row. Undo uses the record trash. Saved and clarified turns are also written to `captures`, so they show on the Notifications page.

## What is logged per turn

One JSON line in `AGENT_TURN_LOG`: route and detail, intent and its probability, table probabilities, Jev error flag, schema version, and ms from end of speech to `jev_done`, `db_done` and `first_tts_audio`. `pnpm agent:latency` prints p50 / p95 per route.

## Known limits

- One record per turn ("nasi lemak and a coffee" is clarified or saved as one row); `/api/capture` splits items, this path does not.
- Railway has no inbound UDP, so the LiveKit server belongs on LiveKit Cloud or a VM; on Railway, media would run over TCP/TURN only.
- Jev is US-hosted (~200 ms extra from Asia), inside the 800 ms budget.
- `answers_pending` is a yes/no Choice, as the AI SDK provider exposes no Noul question.
