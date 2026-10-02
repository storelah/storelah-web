/**
 * INGEST DATA · step 1 · TRANSCRIBE · Qwen3-ASR request options
 * Speech-to-text takes no prompt. These are the only knobs: no `language` hint so Malay/English
 * mixing is auto-detected, and inverse text normalisation on so "five ringgit" arrives as "5 ringgit".
 */
export const ASR_OPTIONS = {
  enable_itn: true,
} as const;
