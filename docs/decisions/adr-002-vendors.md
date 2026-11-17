# ADR-002: Vendors for the MVP

Status: accepted 2026-10-01. Overrides parts of the research report.

| Concern | Decision | Research recommendation it replaces |
| --- | --- | --- |
| LLM (generation, extraction) | Qwen on Alibaba Cloud Model Studio, `DASHSCOPE_API_KEY`, any Qwen model | Claude Sonnet 5.5 / GPT-6.1 Sol |
| Speech-to-text | `x-ai/grok-stt-2.0` on OpenRouter, no fallback (Grok decided 2026-10-14; 2.0 since 2026-11-18, after OpenRouter retired 1.0 on 2026-11-15; Qwen3-ASR and MAI-Transcribe-2 are no longer used for captures) | Grok STT streaming (needs an xAI or AI Gateway key) |
| Decision and labelling | Jev by TypeSafe AI, with a Qwen fallback when no key | same (Jev later, Gemini Flash-Lite first) |
| Object storage | MinIO (S3-compatible) on Railway | Cloudflare R2 |
| Hosting | Railway (app, Postgres, MinIO) | Vercel + Neon + Railway worker |

Why: the user has DashScope access and wants one AI vendor for the MVP; Railway keeps app, database and bucket in one project in Singapore; MinIO keeps storage portable to any S3.

Consequences: no strict JSON-schema mode in the Singapore region, so validation and repair are mandatory; Jev is US-hosted (about 200 ms extra); model IDs live in env so they can change without code.
