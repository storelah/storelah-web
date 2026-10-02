# PROMPTS-INGEST-DATA

Flow: audio or text becomes a saved row (or a confirmation card). LangSmith project `STORELAH-INGEST-DATA-AND-BIN`, root run `ingest-capture`. Code: `src/lib/ai/pipeline.ts`.

| Step | Folder | Model | What is sent |
| --- | --- | --- | --- |
| 1 TRANSCRIBE | `TRANSCRIBE/qwen3-asr.ts` (Qwen options) | OpenRouter `OPENROUTER_STT_MODEL` (MAI-Transcribe-2) when set, else Qwen3-ASR | the WAV; no prompt |
| 2 DECIDE | `DECIDE/questions.ts` | Jev (TypeSafe or Vercel AI Gateway) | one request: which app, which table, each label value, as closed questions |
| 2 DECIDE (fallback) | `DECIDE/fallback.ts` | Qwen (`QWEN_MODEL_EXTRACT`) | the same questions as JSON, when no Jev route is set |
| 3 EXTRACT | `EXTRACT/system.ts`, `EXTRACT/user.ts` | Qwen (`QWEN_MODEL_EXTRACT`), JSON mode, temperature 0 | row-splitting and number/date rules; the table's fields; the transcript |
| 4 VALIDATE / GATE | (code) | none | Ajv against the table's fields; auto-save at or above `CAPTURE_AUTOSAVE_THRESHOLD`, else confirm |

Steps 2 and 3 run concurrently when exactly one table is in play. Every Qwen call goes through `../PROMPTS-SHARED/JSON-REPAIR` for the JSON instruction and one repair round.
