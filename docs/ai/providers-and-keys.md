# AI providers, keys and request shapes

Verified against vendor docs on 2026-09-30 / 2026-10-01. Only these providers are used.

## Alibaba Cloud Model Studio (Qwen) — `DASHSCOPE_API_KEY`

| Item | Value |
| --- | --- |
| Base URL (Singapore, legacy shared) | `https://dashscope-intl.aliyuncs.com` (still supported) |
| Base URL (Singapore, recommended) | `https://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com` |
| Base URL (China) | `https://dashscope.aliyuncs.com` |
| OpenAI-compatible chat | `{base}/compatible-mode/v1/chat/completions`, `Authorization: Bearer $DASHSCOPE_API_KEY` |
| Native API (was used for capture ASR until 2026-10-14) | `{base}/api/v1/services/aigc/multimodal-generation/generation` |
| Chat models in Singapore | `qwen3.8-max`, `qwen3.7-plus`, `qwen3.8-flash` |
| Structured output | `response_format: { type: "json_schema", strict: true }` exists for qwen3.7/3.8 but the docs say Singapore-region models are not supported yet, so the app uses `json_object` plus Ajv validation and one repair round |
| ASR model (historical: never used for captures since 2026-10-14) | `qwen3-asr-flash` (sync, WAV/MP3, 10 MB, 5 min); `qwen3-asr-flash-filetrans` (async) |
| ASR languages | includes Malay `ms`, English `en`, Indonesian, Chinese, Tamil is not listed |

ASR request body (historical):

```json
{ "model": "qwen3-asr-flash",
  "input": { "messages": [ { "role": "user", "content": [ { "audio": "data:audio/wav;base64,..." } ] } ] },
  "parameters": { "asr_options": { "enable_itn": true } } }
```

Transcript at `output.choices[0].message.content[0].text`; detected language at `output.choices[0].message.annotations[0].language`.

Thinking: Qwen3 hybrid models may reason before answering; the app sends `enable_thinking: false` on every chat call (an 83 s extraction was observed before this). Keep it off for JSON replies.

Env: `DASHSCOPE_BASE_URL`, `QWEN_MODEL_GENERATE` (default qwen3.8-max), `QWEN_MODEL_EXTRACT` (qwen3.8-flash; reads every capture's fields, and reads a capture again when its numbers looked wrong).

## Speech-to-text — OpenRouter `OPENROUTER_API_KEY` (required for voice captures) + `OPENROUTER_STT_MODEL` (default `x-ai/grok-stt-2.0`)

`src/lib/ai/asr.ts` posts base64 WAV to `https://openrouter.ai/api/v1/audio/transcriptions` with `{ model, input_audio: { data, format }, response_format: "verbose_json" }` and reads `text` and `language`. There is no second vendor: Qwen3-ASR is never used for captures and Microsoft MAI no longer is. No language hint is sent, so Malay/English mixing is auto-detected.

- **Model (decided 2026-10-14):** `x-ai/grok-stt-1.0`. Benchmark on 10 real Malay/broken-English clips, 80 calls: p50 1.02 s, p95 1.39 s, max 1.51 s, no errors, but one empty transcript and one different answer on a repeat; the best Malay accuracy ("nasi lemak five ringgit"). MAI via OpenRouter (Azure only) was p50 5.3 s with 5 of 13 calls failing. USD 0.10 per hour of audio.
- **Grok STT 2.0 (2026-11-18):** OpenRouter retired `x-ai/grok-stt-1.0` on 2026-11-15 for its successor `x-ai/grok-stt-2.0` (xAI). From then every 1.0 request answered 404 "No endpoints found", so every voice capture failed after its retries. 2.0 takes the same request (base64 WAV, `verbose_json`, `provider.options.xai.keyterm`) at the same USD 0.10 per hour. A quick check on four clips (2026-11-18) got Malay and English right, returned nothing for a silent clip as 1.0 did, and answered in 0.6 to 2.2 s per request; the hedging policy was tuned on 1.0.
- **Parallel requests and hedging (target: tap-to-send to "Saved to <App>" within 3 s at p95, so STT must answer within ~2 s):** for a short clip each request gets 2.2 s. Two identical requests go at once, and while neither has answered a hedge request goes at 1.0 s (all stay in flight; the first non-empty answer wins and the others are aborted). An error or timeout is a failed attempt and is replaced while requests remain; an empty transcript is replaced only when no other request is still out, and 2 empty transcripts fail the capture at once (grok answers a clip it cannot hear with nothing, fast and every time: one clip came back empty on 6 of 6 requests). At most 3 paid requests per transcription, i.e. per job attempt (a retry after a thrown failure transcribes again, so up to 9 over `CAPTURE_JOB_MAX_ATTEMPTS`). Why two at once: the model benchmark above (80 calls) had a single request at p95 1.39 s, but through this code on the branch, over 24 timed requests, a single one took p50 1.02 s, p95 2.12 s, worst 3.4 s; the policy is tuned on that slower set, and a hedge fired at 1.1 s needs ~1 s more of its own, so the earlier policy (one request, hedges at 1.1 s and 2.0 s) left speech-to-text at p95 2.1 to 2.9 s; resampling the same requests, two at once plus a hedge at 1.0 s gives p50 ~0.93 s, p95 ~1.54 s (assuming independent requests). The cost is negligible: grok is USD 0.10 per hour of audio, about USD 0.0001 per extra request on a 4 s clip. The timeout and hedge time grow with the clip's length (60 ms and 30 ms per second of audio, read from the WAV header; timeout capped at 20 s) so a long recording (the dock allows 120 s) is not timed out on every attempt. Checked on long clips (two requests each from a dev machine): 30 s took 2.2 and 4.9 s, 60 s 2.6 and 8.4 s, 120 s 3.4 and 3.8 s, against scaled timeouts of 4.0 s, 5.8 s and 9.4 s; the slow tail is what the second request and the hedge cover. Transcription starts before the apps and tables are loaded, with the tenant's cached key terms (only a tenant's first voice capture in a process waits for its names, at most 150 ms). When the clip came back empty (after the fallback below) the capture fails with "Couldn't hear that — try again"; any other failure (429s, an outage, timeouts) is thrown so the capture job retries it with backoff. `decision.stt.failures` keeps internal codes only (`timeout`, `empty`, `empty_hint`, `http_<status>`, `network`, `error`); the provider's text stays in the server log and the usage call log. `decision.stt` records `model`, `attempts`, `hedged` and `keyterms`; a job retry reuses the transcript already saved on the row (`route: "reused"`, no paid request).
- **Keep-warm:** the dock calls `POST /api/capture/warm` when the microphone opens and every 3 s while it records. The server then sends OpenRouter's free `GET /api/v1/key` (at most once per 2.5 s per process) so the transcription request reuses an open TLS connection, and the phone's connection to the server is warm for the upload. The capture route also starts transcribing while the audio is still being written to storage (the 202 still waits for storage).
- **Model guard:** only an `x-ai/...` `OPENROUTER_STT_MODEL` is honoured; any other value (for example a leftover `microsoft/mai-transcribe-2`) is replaced by `x-ai/grok-stt-2.0` with a warning, and so is the retired `x-ai/grok-stt-1.0`. **Deploy step:** in Railway, set `OPENROUTER_STT_MODEL=x-ai/grok-stt-2.0` (or unset it) and remove `STT_ROUTE` and `QWEN_ASR_MODEL`.
- **Vocabulary hint: on by default** (`OPENROUTER_STT_KEYTERMS=false` turns it off). OpenRouter forwards xAI's `keyterm` (up to 100 terms of at most 50 characters) through `provider.options.xai`, the only place it forwards provider fields. Verified 2026-10-14 (6 paid calls): a 51+ character term is rejected ("Provider returned 400"), and `["nasi lemak", "ringgit"]` turned one clip from "Save fire and gun asalamu alaikum." into "Save five ringgit nasi lemak today.". But app/table names as key terms (`["Expenses", "Daily Spending"]`) made grok return an empty transcript for "Nasi lemak five ringgit." 4 times out of 4. So the hint goes on the first of the two parallel requests only: the other request and the hedge go plain, the hinted answer is preferred when it arrives within `OPENROUTER_STT_HINT_GRACE_MS` (150 ms) of a plain one, and an empty or rejected hinted answer does not count toward the two empty answers that end the attempt. The terms are the tenant's own, derived and cached per tenant (`src/lib/ingest/keyterms.ts`): app and table names, option labels, currency names and units, then their most frequent recent short values and words. Measured 2026-10-18 (14 synthetic clips × 2, interleaved, 57 terms): STT p50 596 ms plain vs 589 ms hinted, p90 630 vs 664 ms. The old top-level `prompt` field is no longer sent (OpenRouter ignored it).
- **Empty transcript:** no fallback vendor (ADR-002). When every grok request came back empty, the capture fails as unheard ("Couldn't hear that — try again"); the person records again.
- **Streaming:** not available on this route (rechecked 2026-10-14: OpenRouter's transcription endpoint has no `stream` parameter, SSE or WebSocket mode; it answers one JSON body). Grok STT streams over `wss://api.x.ai/v1/stt` (xAI key, USD 0.20 per hour) or through Vercel AI Gateway `experimental_streamTranscribe` with `spacexai/grok-stt` (AI Gateway key); OpenRouter's transcription endpoint has no streaming mode. Neither key is configured (2026-10-14).

`pnpm stt:check <wav> [term,term]` transcribes one file the way a capture does. The `language` tag is unreliable; do not branch on it.

## Jev (TypeSafe AI) — `TYPESAFE_AI_API_KEY` or `AI_GATEWAY_API_KEY` (optional)

Called through the AI SDK's evaluation API (`experimental_evaluate`), never by hand. Two routes, chosen in `env.jev()` from whichever key exists:

| Route | Package | Key | Model id |
| --- | --- | --- | --- |
| TypeSafe directly | `@ai-sdk/typesafe-ai` | `TYPESAFE_AI_API_KEY` (older `TYPESAFE_API_KEY` still accepted) | `jev-latest` |
| Vercel AI Gateway | `@ai-sdk/gateway` | `AI_GATEWAY_API_KEY`, or `VERCEL_OIDC_TOKEN` from `vercel env pull` (expires after 12 h) | `typesafe-ai/jev` |

`JEV_ROUTE` forces one route; `JEV_MODEL` overrides the id. A `vck_...` key is recognised as a Vercel key whichever variable holds it. On the gateway the id is always `typesafe-ai/jev` (TypeSafe's aliases do not exist there), and the Vercel team needs paid AI credits: the free tier returns "Free tier users do not have access to this model". `pnpm jev:check "<entry>"` calls Jev once and prints the route, answers and distributions. Question types: `choice` (1 to 255 options; chosen option plus the full distribution), `score` (2 to 10 ordered levels; fractional index, not a free number), `boolean` (probability of true). Jev does not count, do arithmetic, parse dates or generate text: closed-set decisions only. Probabilities come back rounded to two decimals, so a distribution sums to about 1. Confidence is TypeSafe's own statistic under `providerMetadata.typesafe.confidence`; when a route does not pass it on, `src/lib/ai/jev.ts` derives it from the distribution's concentration, (n·pmax − 1)/(n − 1). Pricing $0.042 per 1M input tokens, output free; US-hosted; 100k tokens/s and 40 requests/s per account.

## LangSmith — `LANGSMITH_TRACING=true`, `LANGSMITH_API_KEY`, `LANGSMITH_ENDPOINT`

The endpoint must be the region the key belongs to (US `https://api.smith.langchain.com`, EU `https://eu.api.smith.langchain.com`, APAC `https://apac.api.smith.langchain.com`); the wrong region returns 403 Forbidden on every call, including listing workspaces. `LANGSMITH_PROJECT` is ignored because the project is set per flow in code. Verified 2026-10-02 against APAC: `pnpm trace:check` produced a `build-app` run and an `ingest-capture` run.

`src/lib/ai/tracing.ts` wraps the AI SDK (`wrapAISDK`) and the hand-written calls (`traceable`). Two projects are fixed in code: `STORELAH-BUILD-APP` (root run `build-app`) and `STORELAH-INGEST-DATA-AND-BIN` (root run `ingest-capture`, children `transcribe` (speech-to-text), `jev.evaluate` with every distribution, the Qwen decide/extract calls). Audio buffers are logged as their byte size only. With tracing off every wrapper is a pass-through.

## Not used (by decision)

Anthropic, OpenAI, Google and other LLM vendors; Cloudflare R2; Vercel hosting. See `decisions/adr-002-vendors.md`.

## Picking the builder's model, and the free quota

The prompt bar has a model picker (`src/components/ModelPicker.tsx`) offering the models in `src/lib/ai/models.ts`, grouped by provider: Qwen, Qwen Coder, and the third-party models Model Studio hosts on the same key (GLM, DeepSeek, Kimi). Each was checked on this key through the app's own paths: a JSON-mode call (as the blueprint makes) and a streamed tool call (as the build chat makes). Per-model flags cover the differences: `thinking` models only run with thinking on, so they get it and a 120 s call timeout; `fixedTemperature` models reject any temperature, so none is sent. Left out after testing: glm-5.3-prime (malformed JSON) and qwen3.8-2.4t-a95b (173 s for one small tool call). The pick is sent with every `/api/build` request and applied to the whole turn (chat, blueprint, designed views) through `withBuildModel` in `qwen.ts`. `QWEN_MODEL_GENERATE` stays the default.

Which of those models are offered is the admin's choice: **Show in app builder** on **Models & prices** (`payload.ai_models.build_enabled`; [admin](../architecture/admin.md)). `src/lib/ai/models.ts` keeps what each model can do; `src/lib/ai/build-models.ts` reads which are on (30 s cache, cleared by the collection's hooks) and applies the rules:

- `GET /api/models` and the home page list only models that are on, in `BUILD_MODELS` order, with the **default**: `QWEN_MODEL_GENERATE` if it is on, else the first one on.
- `/api/build` without a model builds on that default; with a model that is on, on that model; with any other model (switched off, unknown) it answers 400 "<model> is not available for building apps".
- Nothing on: the picker hides and builds run on the env defaults (`QWEN_MODEL_GENERATE`); a request naming a model is still refused.
- The browser forgets a remembered pick that is no longer offered (no message): the picker shows the default and requests carry no model.
- The other AI routes take no model (`/api/apps/generate`, view design) and keep using the env models; the toggle does not govern them.
- `pnpm models:seed` adds a row for every `BUILD_MODELS` id and switches it on only when it creates the row, so an admin's choice is never overwritten; the migration that added the column switched on the builder models already in the table.

Model Studio gives new users 1,000,000 free tokens (input + output) per model for 90 days (third-party models may differ; the console is the truth), but has no API for what is left: only the console shows it. So every Qwen call passes through a middleware in `qwen.ts` that adds its tokens to `model_usage` (`src/lib/ai/usage.ts`), and the picker shows `1 − used / 1,000,000` per model (`GET /api/models`). It counts what this app spends from the moment the table exists; tokens spent earlier, or by other projects on the same key, are not seen. A 403 free-tier refusal marks the model used up (0%) whatever the count says.
