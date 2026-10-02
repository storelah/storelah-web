# AI providers, keys and request shapes

Verified against vendor docs on 2026-09-30 / 2026-10-01. Only these providers are used.

## Alibaba Cloud Model Studio (Qwen) — `DASHSCOPE_API_KEY`

| Item | Value |
| --- | --- |
| Base URL (Singapore, legacy shared) | `https://dashscope-intl.aliyuncs.com` (still supported) |
| Base URL (Singapore, recommended) | `https://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com` |
| Base URL (China) | `https://dashscope.aliyuncs.com` |
| OpenAI-compatible chat | `{base}/compatible-mode/v1/chat/completions`, `Authorization: Bearer $DASHSCOPE_API_KEY` |
| Native API (used for ASR) | `{base}/api/v1/services/aigc/multimodal-generation/generation` |
| Chat models in Singapore | `qwen3.8-max`, `qwen3.7-plus`, `qwen3.8-flash` |
| Structured output | `response_format: { type: "json_schema", strict: true }` exists for qwen3.7/3.8 but the docs say Singapore-region models are not supported yet, so the app uses `json_object` plus Ajv validation and one repair round |
| ASR model (fallback route) | `qwen3-asr-flash` (sync, WAV/MP3, 10 MB, 5 min); `qwen3-asr-flash-filetrans` (async) |
| ASR languages | includes Malay `ms`, English `en`, Indonesian, Chinese, Tamil is not listed |

ASR request body:

```json
{ "model": "qwen3-asr-flash",
  "input": { "messages": [ { "role": "user", "content": [ { "audio": "data:audio/wav;base64,..." } ] } ] },
  "parameters": { "asr_options": { "enable_itn": true } } }
```

Transcript at `output.choices[0].message.content[0].text`; detected language at `output.choices[0].message.annotations[0].language`.

Thinking: Qwen3 hybrid models may reason before answering; the app sends `enable_thinking: false` on every chat call (an 83 s extraction was observed before this). Keep it off for JSON replies.

Env: `DASHSCOPE_BASE_URL`, `QWEN_MODEL_GENERATE` (default qwen3.8-max), `QWEN_MODEL_EXTRACT` (qwen3.8-flash), `QWEN_ASR_MODEL` (qwen3-asr-flash).

## Speech-to-text — OpenRouter `OPENROUTER_API_KEY` + `OPENROUTER_STT_MODEL` (preferred), else Qwen3-ASR

`src/lib/ai/asr.ts` picks the route from env: when both OpenRouter variables are set it posts base64 WAV to `https://openrouter.ai/api/v1/audio/transcriptions` with `{ model, input_audio: { data, format }, response_format: "verbose_json" }` and reads `text` and `language`; otherwise it calls Qwen3-ASR on Model Studio. If the OpenRouter call fails, that capture is transcribed by Qwen3-ASR and `captures.decision.stt.fallbackReason` says why. No language hint is sent on either route.

Current model: `microsoft/mai-transcribe-2` (Malay and English with automatic code-switching). Verified 2026-10-03 with `pnpm stt:check <wav>`: an English clip came back exactly ("Nasi Lemak. 5 ringgit. Paid cash.", 1.3 s); a Malay sentence spoken by an English synthetic voice came back with errors, so Malay accuracy must be judged on real speakers (see `docs/research/stt-test-set.md`). The `language` tag is unreliable (an English clip was tagged `sw`); do not branch on it.

## Jev (TypeSafe AI) — `TYPESAFE_AI_API_KEY` or `AI_GATEWAY_API_KEY` (optional)

Called through the AI SDK's evaluation API (`experimental_evaluate`), never by hand. Two routes, chosen in `env.jev()` from whichever key exists:

| Route | Package | Key | Model id |
| --- | --- | --- | --- |
| TypeSafe directly | `@ai-sdk/typesafe-ai` | `TYPESAFE_AI_API_KEY` (older `TYPESAFE_API_KEY` still accepted) | `jev-latest` |
| Vercel AI Gateway | `@ai-sdk/gateway` | `AI_GATEWAY_API_KEY`, or `VERCEL_OIDC_TOKEN` from `vercel env pull` (expires after 12 h) | `typesafe-ai/jev` |

`JEV_ROUTE` forces one route; `JEV_MODEL` overrides the id. A `vck_...` key is recognised as a Vercel key whichever variable holds it. On the gateway the id is always `typesafe-ai/jev` (TypeSafe's aliases do not exist there), and the Vercel team needs paid AI credits: the free tier returns "Free tier users do not have access to this model". `pnpm jev:check "<entry>"` calls Jev once and prints the route, answers and distributions. Question types: `choice` (1 to 255 options; chosen option plus the full distribution), `score` (2 to 10 ordered levels; fractional index, not a free number), `boolean` (probability of true). Jev does not count, do arithmetic, parse dates or generate text: closed-set decisions only. Probabilities come back rounded to two decimals, so a distribution sums to about 1. Confidence is TypeSafe's own statistic under `providerMetadata.typesafe.confidence`; when a route does not pass it on, `src/lib/ai/jev.ts` derives it from the distribution's concentration, (n·pmax − 1)/(n − 1). Pricing $0.042 per 1M input tokens, output free; US-hosted; 100k tokens/s and 40 requests/s per account.

## LangSmith — `LANGSMITH_TRACING=true`, `LANGSMITH_API_KEY`, `LANGSMITH_ENDPOINT`

The endpoint must be the region the key belongs to (US `https://api.smith.langchain.com`, EU `https://eu.api.smith.langchain.com`, APAC `https://apac.api.smith.langchain.com`); the wrong region returns 403 Forbidden on every call, including listing workspaces. `LANGSMITH_PROJECT` is ignored because the project is set per flow in code. Verified 2026-10-02 against APAC: `pnpm trace:check` produced a `build-app` run and an `ingest-capture` run.

`src/lib/ai/tracing.ts` wraps the AI SDK (`wrapAISDK`) and the hand-written calls (`traceable`). Two projects are fixed in code: `STORELAH-BUILD-APP` (root run `build-app`) and `STORELAH-INGEST-DATA-AND-BIN` (root run `ingest-capture`, children `qwen3-asr.transcribe`, `jev.evaluate` with every distribution, the Qwen decide/extract calls). Audio buffers are logged as their byte size only. With tracing off every wrapper is a pass-through.

## Not used (by decision)

Anthropic, OpenAI, Google and other LLM vendors; Cloudflare R2; Vercel hosting. See `decisions/adr-002-vendors.md`.
