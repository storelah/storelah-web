# Chatterbox Multilingual (self-hosted TTS)

A local HTTP server around [Resemble AI's Chatterbox](https://github.com/resemble-ai/chatterbox) Multilingual V3
(0.5B, MIT, 23 languages including Malay `ms`). The agent's `AGENT_TTS=chatterbox` provider
(`agent/speech/chatterbox.ts`) talks to it. It's an experiment: free and local, but **slower than real time on an M4
MacBook** (numbers below).

Everything lives in this folder: the Python venv in `.venv/` (~1 GB) and the model weights in `.cache/hf/` (~3.1 GB).
Both are gitignored.

## Run

```sh
pnpm chatterbox:serve          # = infra/chatterbox/.venv/bin/python infra/chatterbox/server.py
```

It loads the model (~12-15 s), runs a warm-up generation, then listens on `http://127.0.0.1:8004`. In `.env`:

```sh
AGENT_TTS=chatterbox
CHATTERBOX_URL=http://127.0.0.1:8004   # default
CHATTERBOX_LANGUAGE=en                 # language for text that doesn't look Malay
CHATTERBOX_VOICE=                      # optional: name of voices/<name>.wav
```

Server environment (optional): `CHATTERBOX_HOST`, `CHATTERBOX_PORT` (8004), `CHATTERBOX_DEVICE` (`mps` when available,
else `cpu`), `CHATTERBOX_MODEL` (`v3`; `v2` is the PyPI default), `CHATTERBOX_CFG_WEIGHT` / `CHATTERBOX_EXAGGERATION`
(0.5 each), `CHATTERBOX_TEMPERATURE` (0.8).

Quick bench (writes WAVs to `.agent-logs/tts-bench/chatterbox/`): `infra/chatterbox/.venv/bin/python infra/chatterbox/bench.py`.
The shared bench works too: `pnpm agent:tts-bench --providers chatterbox`.

## API

- `POST /tts` `{"text": "...", "language": "ms", "voice": "aisyah"}` → `200`, chunked raw PCM16 LE mono, headers
  `X-Sample-Rate: 24000`, `X-Language`, `X-Voice`. The text is split into sentences and each one is written as soon
  as it is generated. The official package has no token-level streaming (no `generate_stream`; that only exists in
  community forks), so a sentence is the smallest unit. Errors before audio: `400`/`413` JSON. A failure mid-stream
  ends the connection without the final chunk.
- `GET /health` → `{"status": "ok", "device", "sample_rate", "model", "languages", "voices"}`.

One model, one generation at a time: concurrent requests queue.

## Voices

With no `voice`, the model's built-in default (English female) is used. To clone a voice, drop a 5-15 s clean WAV
into `voices/<name>.wav` and send `"voice": "<name>"` (or set `CHATTERBOX_VOICE`). Use a clip in the language being
spoken: Resemble notes that a mismatched reference carries its accent over (lower `CHATTERBOX_CFG_WEIGHT` to 0 to
reduce that).

## Measured (Apple M4, 16 GB, 2026-10-06)

| | first audio (short line) | first audio (2-sentence answer) | RTF | memory |
|---|---|---|---|---|
| MPS, best run | 2.6-4.0 s | 5.9-9.1 s | 1.5-2.5 | ~4-6 GB |
| MPS, other runs | 9.5-16 s | 24 s | 5-10 | ~4-6 GB |
| CPU | 5-10 s | 14 s | 3.5-5 | ~3.8 GB (peak 4.5) |

RTF = synthesis time / audio length, so anything above 1 is slower than real time. Timings varied 3-5x between runs
on the same machine (the slow runs were with the battery at 5% and charging). The T3 stage samples ~25 speech
tokens/s on MPS at best, which is the real-time rate, and the S3Gen decoder adds 1.5-2 s per sentence on top. On the
CPU, T3 manages ~12 tokens/s; more threads don't help.

Memory: unpatched, MPS's caching allocator kept every outgrown KV-cache buffer, so a 100-token sentence held 9-11 GB
and pushed the Mac into swap (18 GB footprint after a few requests). `server.py` releases the MPS cache every 16
sampling steps and after each sentence, which keeps the process at about 4-6 GB with no measurable speed cost.

## Install (already done; for reference)

```sh
cd infra/chatterbox
export UV_CACHE_DIR=$PWD/.cache/uv
uv venv --python 3.11 .venv
uv pip install --python .venv/bin/python --no-deps "chatterbox-tts @ git+https://github.com/resemble-ai/chatterbox@5de7a54aa4e5e2baadb0182dde554908b48b85c2"
uv pip install --python .venv/bin/python -r <(grep -v '^#\|^chatterbox-tts' requirements.txt)
uv cache clean
```

`--no-deps` skips `gradio` (demo UI only). PyPI's `chatterbox-tts` 0.1.7 only ships Multilingual V2, so it is installed
from the GitHub commit that adds V3. The weights (~3.1 GB) download on first start into `.cache/hf`. The Chinese
segmenter model that the tokenizer loads at startup goes to `.cache/pkuseg` (`PKUSEG_HOME`).

## Remove

```sh
rm -rf infra/chatterbox/.venv infra/chatterbox/.cache
```

That frees ~4 GB. Nothing is installed outside this folder (the venv uses Homebrew's existing Python 3.11).
