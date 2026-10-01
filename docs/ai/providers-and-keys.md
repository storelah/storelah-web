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
| ASR model | `qwen3-asr-flash` (sync, WAV/MP3, 10 MB, 5 min); `qwen3-asr-flash-filetrans` (async) |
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

## TypeSafe AI Jev — `TYPESAFE_API_KEY` (optional)

| Item | Value |
| --- | --- |
| Endpoint | `POST https://api.typesafe.ai/v1/systemone`, `Authorization: Bearer` |
| Models | `jev-1.13.0` (pin), `jev-latest`, `jev-preview` |
| Question types | `choice` (up to 255 options; returns choice, probabilities, confidence), `score` (2 to 10 ordered levels; returns a fractional index, not a free number), `noul` (boolean probability) |
| Limits | 64k tokens per request, 32k for state plus longest question; text only; 100k tokens/s and 40 requests/s per account |
| Pricing | $0.042 per 1M input tokens, output free, no free tier |
| Hosting | US (no region option) |
| Also available via | Vercel AI Gateway (`typesafe-ai/jev`), OpenRouter decisions endpoint, Pydantic AI |

Request:

```json
{ "model": "jev-latest", "state": "<transcript>",
  "questions": { "target": { "type": "choice", "instructions": "Which table should this entry be saved into?",
                              "criteria": { "c0": { "what": "Spending › Expenses: ..." }, "none_of_these": "..." } } } }
```

Response: `answers.target = { type: "choice", choice: "c0", probabilities: {...}, confidence: 0.93 }`. Confidence is derived from the distribution shape; docs suggest > 0.9 auto-act, 0.5 to 0.9 confirm.

Jev does not count, do arithmetic, parse dates or generate text. Use it for closed-set decisions only.

## Not used (by decision)

Anthropic, OpenAI, Google and other LLM vendors; Cloudflare R2; Vercel hosting. See `decisions/adr-002-vendors.md`.
