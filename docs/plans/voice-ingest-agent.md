# Plan: LiveKit voice ingestion agent (Node)

Status: built 2026-10-05 (see "Outcome" at the end). Source spec: the "LiveKit Agents voice agent for fast data ingestion" brief, adapted from Python to Node because this repo already has the Jev client, the schema-as-data DB layer and record trash/undo in TypeScript.

## Decisions taken

| Topic | Decision | Why |
|---|---|---|
| Language | Node/TypeScript, `@livekit/agents` 1.9.1 | Same repo, reuses `src/lib` (DB, Jev, trash). Verified the Node SDK has `onUserTurnCompleted`, `StopResponse`, `session.say`, `preemptiveGeneration`, `UserInputTranscribed`; `@livekit/rtc-node` has `registerRpcMethod`, `sendText`, `streamText`. |
| Where | `agent/` at the repo root, run with `tsx` (own Railway service) | A long-running worker cannot live inside a Next.js route. Shares `tsconfig` paths, so `@/lib/...` imports work. |
| STT / LLM / TTS | Qwen on DashScope for all three | Project's fixed vendor choice. LLM through `@livekit/agents-plugin-openai` pointed at DashScope's OpenAI-compatible endpoint. STT and TTS have no LiveKit plugin, so `agent/speech/` holds two custom adapters over DashScope realtime WebSockets. |
| Jev | Existing `askJev` (AI SDK `experimental_evaluate` + `@ai-sdk/typesafe-ai`), pinned model via `AGENT_JEV_MODEL` (default `jev-1.13.0`) | The AI SDK supports `choice` and `score` only, so the spec's Noul (`answers_pending`) is asked as a yes/no Choice. `askJev` gains an options arg (model, timeout, signal, retries). |
| Extraction | Spec wins: deterministic parsers + Jev choices on the hot path; Qwen only for a free-text field that cannot be filled from the transcript | Latency. The existing `/api/capture` pipeline is untouched. |
| DB | Existing Postgres schema-as-data (`records`, `captures`, `deleted_records`) via `withTenant` (RLS) | No migration. Idempotency: record id = UUIDv5(session, turn, table) inserted with `on conflict do nothing`. |
| "Required fields" | `fields.required = true`, plus (config, default on) the first currency field of a table | Every field is optional in this schema today; an expense without an amount is the case worth asking about. |
| Tenancy | Next.js token route mints a LiveKit token for the signed-in user with explicit agent dispatch; job metadata carries `{tenantId, userId}` | Server-signed, so the agent can trust it. Refused while an admin is simulating an account (read-only) or the pre-release gate blocks the user. |
| Frontend | A page in the Next.js app (`/voice`) using `livekit-client` | Same auth and design system. |
| LiveKit server | Self-hosted `livekit/livekit-server --dev` in `docker-compose.yml` | Spec. Railway has no UDP, so production needs TCP/TURN fallback or a VM; documented as a risk. |

## Turn flow (hot path)

```
STT final ──▶ accumulate turn text ──▶ fire ONE Jev call (questions below), store Promise by turn
                                          │
end of turn ──▶ onUserTurnCompleted ──▶ await (≤ AGENT_JEV_TIMEOUT_MS); re-fire if the text changed
                                          │
                     decideRoute (pure) ──┼─▶ save      → writeRecord → say "Saved 40 to Expenses." → StopResponse
                                          ├─▶ clarify   → keep pending → say template → StopResponse
                                          ├─▶ correct   → undo / update / move → say template → StopResponse
                                          ├─▶ save/clarify + LLM (ingest_and_query) → say, then let the LLM answer
                                          └─▶ llm       → return; normal pipeline (preemptive run kept)
```

Questions in the single Jev call: `intent`, `table` (all tables + `none_fits`), `label:<table>:<field>` for every select field of every table (speculative fan-out), `answers_pending` (yes/no, only when a clarification is pending), `correction_kind` (undo / change_value / move_table), and `pick:<role>` when the parsers found several candidates for one role (e.g. two amounts).

Jev error or timeout: ingest-looking input (parsers found an amount/date, or a pending record exists) → clarify; otherwise → LLM. Never hang.

## Modules and owners (parallel agents)

| Owner | Files | Delivers |
|---|---|---|
| Lead (me) | `agent/contracts.ts`, `agent/config.ts`, `package.json` scripts, this plan, final integration | Shared types and config every module codes against; typecheck, tests, run |
| Agent A: router | `agent/router/**`, `agent/extract/**`, `agent/tests/**`, options arg in `src/lib/ai/jev.ts` | Question builder, Jev call with timeout, pure `decideRoute`, templates, parsers (EN + Malay + Manglish amounts/dates/quantities), record builder, 60+ labelled utterances, unit tests, live eval with accuracy + threshold sweep |
| Agent B: speech | `agent/speech/**` | Qwen realtime STT adapter (`stt.STT`), Qwen realtime TTS adapter (`tts.TTS`), `agent:speech-check` |
| Agent C: worker | `agent/main.ts`, `agent/session/**`, `agent/db/**`, `agent/livekit/**`, `agent/llm/**`, `agent/observability/**` | Worker entrypoint, `IngestAgent` with the hot path, writeRecord/undo/move/update, read-only LLM tools (parameterised, aggregation in SQL), RPC methods, `ingest.events` text stream, per-turn timing log + p50/p95 report |
| Agent D: web + infra | `src/app/api/livekit/**`, `src/app/(app)/voice/**`, nav link, `docker-compose.yml`, `infra/livekit.yaml`, `.env.example`, `agent/README.md`, `docs/architecture/voice-agent.md` | Token route with dispatch, live events page with confirm / undo / reassign / typed input over RPC, local LiveKit server, README |

Agents work in the same tree on disjoint files, do not install packages (already installed: `@livekit/agents` + `-plugin-openai/-silero/-livekit`, `@livekit/rtc-node`, `livekit-server-sdk`, `livekit-client`, `ws`), and do not commit.

## RPC and events

- Topic `ingest.events` (text stream, JSON): `{record_id, turn_id, status: saved|needs_clarification|undone|updated|moved, table, fields, confidence, alternatives}`.
- RPC on the agent participant: `ingest.confirm {turn_id}`, `ingest.undo {record_id}`, `ingest.reassign_table {record_id, table}`, `ingest.submit_text {text}`. Payloads stay small (RPC limit 15 KiB); typed text runs through the same `processTurn` as voice.

## Config (env, never hard-coded)

`AGENT_T_TABLE` (0.6), `AGENT_T_MARGIN` (0.2), `AGENT_T_LABEL` (0.5), `AGENT_T_INTENT` (0.5), `AGENT_JEV_TIMEOUT_MS` (800), `AGENT_JEV_MODEL` (jev-1.13.0), `AGENT_REQUIRE_AMOUNT` (true), `AGENT_NAME` (ingest-agent), `AGENT_TURN_LOG` (.agent-logs/turns.jsonl), `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `QWEN_AGENT_LLM`, `QWEN_REALTIME_ASR_MODEL`, `QWEN_TTS_MODEL`, `QWEN_TTS_VOICE`.

## Observability

Per turn, one JSON line: `end_of_speech`, `jev_done`, `db_done`, `first_tts_audio` (ms offsets), route, intent, table probabilities, timeout/error flags. `pnpm agent:latency` prints p50/p95 per route (A = save, C = llm). Saved/clarified turns also land in `captures` (with timings), so the existing Notifications page (formerly Logs) shows voice-agent entries.

## Verification

1. `pnpm typecheck` and `pnpm lint` clean.
2. `pnpm agent:test`: parsers, routing on synthetic Jev answers, templates, idempotency, pending merge. No network.
3. `pnpm agent:eval` (needs a TypeSafe key): binning accuracy over the labelled set and a T_table/T_margin sweep.
4. `pnpm agent:speech-check` (needs DashScope key): STT on a WAV, TTS to a WAV.
5. Manual: `docker compose up livekit`, `pnpm agent:dev`, `pnpm dev`, open `/voice`, speak and type entries.

## Known limits / risks

- One record per turn ("nasi lemak and a coffee" becomes a clarification or one row), unlike `/api/capture` which splits items.
- Railway has no UDP: WebRTC media over TCP/TURN only there.
- Jev is US-hosted: ~200 ms extra round trip from Asia; the 800 ms budget accounts for it.
- `answers_pending` is a yes/no Choice, not Noul (not exposed by the AI SDK provider).

## Outcome (2026-10-05)

- `pnpm typecheck`, eslint on all new files, `pnpm agent:test` (45/45, no network): pass.
- Live Jev eval, 74 utterances, pinned `jev-1.13.0`: intent 74/74, table 56/56, route 73/74, fields 49/49; Jev p50 272 ms, p95 451 ms. Sweep: T_table 0.6 gives 98% precision / 100% coverage of auto-saves, 0.8 gives 100% / 98%. The miss: "12 ringgit and 40 ringgit" saves 12 (one record per turn).
- Live end to end on the local LiveKit server: save route 512 ms and undo 460 ms from end of turn to first audio; LLM route with a tool call ~3.8 s.
- Speech: Qwen TTS first audio 123–170 ms warm, 353–487 ms cold; ASR final 340–450 ms after speech ends.

Deviations found while building:
- Qwen chat models think by default; the agent LLM sends `enable_thinking: false` (`agent/llm/qwen-llm.ts`), else no answer within 8 s.
- `StopResponse` does not cancel the preemptive generation in agents-js 1.9.1 (`agent_activity` returns before touching it); the agent cancels it through the private `cancelPreemptiveGeneration`, guarded. Recheck on SDK upgrades.
- Spoken templates are English with amounts as words ("12 ringgit"): Qwen TTS reads "RM12" badly and has no Malay voice.
- Undo marks the agent's capture `discarded`, so the Notifications page matches.
