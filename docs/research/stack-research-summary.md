# Stack research summary (2026-09-30)

Full report with comparison tables, prices and links: Claude Doc "Apps-within-an-app: Technology Stack Research" at https://claude.ai/code/artifact/be34cb9e-80a0-40b5-b18a-e92fcd8b605b. This page condenses it; where the MVP deviates, `decisions/adr-002-vendors.md` wins.

## Recommended stack (research) and MVP status

| Area | Research pick | MVP status |
| --- | --- | --- |
| Web | Next.js 16 App Router | adopted |
| Mobile | Expo SDK 57, Expo Router, EAS | later |
| Config-driven UI | json-render (Vercel Labs) catalog model behind own adapter | own registry (TypeBox + Ajv) with the same idea; json-render can be adopted for the mobile shell |
| Charts | Apache ECharts web + react-native-echarts | ECharts on web adopted |
| Design system | Tamagui 2 (web + RN) | web-only design system with React Bits for now |
| API | tRPC v11 | Next route handlers for the MVP; tRPC when mobile arrives |
| ORM / RLS | Drizzle + pg, policies in schema, `withTenant()` | adopted |
| Migrations | Drizzle Kit + custom SQL | adopted |
| Offline sync | hand-built outbox over expo-sqlite; PowerSync as buy option | later |
| Auth | Better Auth (Expo + Organization plugins) | later; single seeded tenant |
| Storage + jobs | R2 + pg-boss | MinIO on Railway; synchronous pipeline, pg-boss later |
| Hosting | Vercel sin1 + Neon + Railway worker | Railway for everything |
| Validation | TypeBox for registry schemas, Ajv server-side | adopted |
| Decision layer | Gemini Flash-Lite in Singapore with logprobs; Jev later | Jev + Qwen fallback |
| STT paid | benchmark MAI-Transcribe-2 vs Gemini 3.5 Transcribe | Qwen3-ASR (supports Malay) |
| STT free | iOS on-device dictation; Android self-hosted Mesolitica Whisper | later |
| OCR / vision | ML Kit on device + Gemini Flash-Lite; Mistral OCR 3 for receipts | later |
| Generative LLM | Claude Sonnet 5.5, GPT-6.1 Sol fallback, Vercel AI SDK 7 | Qwen via Vercel AI SDK 7 |

## Findings worth remembering

- Apple 2.5.2 is satisfied by config-driven rendering as long as the expression language is declarative. Guideline 4.7 ("mini apps") may be applied by a reviewer if store copy says "mini-apps"; use another word in metadata.
- Jev exists (launched 2026-09-15): Choice/Score/Noul questions, probabilities and confidence, $0.042 per 1M input tokens, US-hosted, cannot extract text or numbers.
- Malay STT support is patchy: MAI-Transcribe-2, Gemini 3.5 Transcribe, Deepgram Nova-3 (monolingual), ElevenLabs Scribe, Qwen3-ASR and Whisper have it; AssemblyAI's current flagship, Voxtral, Parakeet/Canary do not.
- Per-user monthly AI cost on the research stack: about $0.27 paid user, about $0.05 free user; hosting about $5 / $105 / $600 to 900 a month at 1k / 10k / 100k MAU.
- Anthropic's constrained decoding caps unions at 16 and optional params at 24 per request; OpenAI requires all fields required; design schemas for the intersection (flat ops list).
- Prices that expire: MAI-Transcribe-2 promo ends 2026-12-31; Gemini 3.6 to 3.8 Flash doubles 2027-01-01.

## Prototype-first list from the report

1. STT benchmark on the 30-utterance set (see `stt-test-set.md`). 2. Android on-device Malay. 3. App Store positioning. 4. Structured-output schema compile limits. 5. Decision-layer calibration on 300 labelled entries. 6. json-render adapter spike. 7. ECharts on RN. 8. Outbox sync spike. 9. Malaysian receipt OCR set. 10. RLS with a pooled connection (done: `pnpm smoke`).
