"""
Local Chatterbox Multilingual TTS server for the voice agent (agent/speech/chatterbox.ts).

    POST /tts   {"text": str, "language": "en" | "ms" | ..., "voice"?: str}
                -> 200, chunked body of raw PCM16 LE mono at the model rate (header X-Sample-Rate, X-Language).
                   The text is split into sentences and each sentence is written as soon as it is generated, so the
                   first audio arrives after the first sentence rather than the whole text. The official package has
                   no token-level streaming (no generate_stream), so a sentence is the smallest unit.
    GET  /health -> {"status": "ok", "device", "sample_rate", "model", "languages", "voices"}

Stdlib HTTP server (no FastAPI) to keep the venv small. The model is loaded once at startup and warmed with a dummy
generation. Generation is serialised with a lock: one model, one request at a time (a second request waits).

`voice` names a reference clip in infra/chatterbox/voices/<voice>.wav (5-15 s of clean speech, ideally in the
language being spoken); omitted or unknown means the model's built-in default voice. Prepared voices are cached.

Environment (all optional):
    CHATTERBOX_HOST (127.0.0.1)  CHATTERBOX_PORT (8004)  CHATTERBOX_DEVICE (mps if available, else cpu)
    CHATTERBOX_MODEL (v3)        CHATTERBOX_CFG_WEIGHT (0.5)  CHATTERBOX_EXAGGERATION (0.5)  CHATTERBOX_TEMPERATURE (0.8)
"""

from __future__ import annotations

import gc
import json
import os
import re
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
# Keep the model cache inside infra/chatterbox so `rm -rf infra/chatterbox/.venv infra/chatterbox/.cache` removes it all.
os.environ.setdefault("HF_HOME", str(HERE / ".cache" / "hf"))
os.environ.setdefault("PKUSEG_HOME", str(HERE / ".cache" / "pkuseg"))  # Chinese segmenter model (loaded even for other languages)
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

import numpy as np  # noqa: E402
import torch  # noqa: E402
from chatterbox.mtl_tts import SUPPORTED_LANGUAGES, ChatterboxMultilingualTTS  # noqa: E402

HOST = os.environ.get("CHATTERBOX_HOST", "127.0.0.1")
PORT = int(os.environ.get("CHATTERBOX_PORT", "8004"))
DEVICE = os.environ.get("CHATTERBOX_DEVICE") or ("mps" if torch.backends.mps.is_available() else "cpu")
MODEL = os.environ.get("CHATTERBOX_MODEL", "v3")
CFG_WEIGHT = float(os.environ.get("CHATTERBOX_CFG_WEIGHT", "0.5"))
EXAGGERATION = float(os.environ.get("CHATTERBOX_EXAGGERATION", "0.5"))
TEMPERATURE = float(os.environ.get("CHATTERBOX_TEMPERATURE", "0.8"))
VOICES_DIR = HERE / "voices"
MAX_CHARS = 2000


def log(*parts: object) -> None:
    print("[chatterbox]", *parts, file=sys.stderr, flush=True)


if DEVICE == "mps":
    # The T3 sampling loop grows its KV cache by one token per step; MPS's caching allocator keeps every outgrown
    # buffer, so a 100-token sentence held ~9-11 GB (measured) and pushed a 16 GB Mac into swap. The loop iterates
    # through the module's `tqdm`, so swapping that for a plain iterator that releases the cache every 16 steps keeps
    # the process at ~4-5 GB (and silences the progress bar).
    import chatterbox.models.t3.t3 as _t3_module  # noqa: E402

    def _steps(iterable, **_kwargs):
        for i, item in enumerate(iterable):
            if i and i % 16 == 0:
                torch.mps.empty_cache()
            yield item

    _t3_module.tqdm = _steps

log(f"loading Chatterbox Multilingual {MODEL} on {DEVICE} (HF_HOME={os.environ['HF_HOME']})")
_t0 = time.perf_counter()
model = ChatterboxMultilingualTTS.from_pretrained(device=DEVICE, t3_model=MODEL)
SAMPLE_RATE = int(model.sr)
_default_conds = model.conds
_voice_conds: dict[str, object] = {}
_lock = threading.Lock()
log(f"loaded in {time.perf_counter() - _t0:.1f}s, sample rate {SAMPLE_RATE}")

_SENTENCE_END = re.compile(r"(?<=[.!?。！？…])\s+")


def split_sentences(text: str) -> list[str]:
    """Sentence chunks in order; very short fragments are joined to the previous one (the model mumbles on 1-2 words)."""
    out: list[str] = []
    for part in _SENTENCE_END.split(text.strip()):
        part = part.strip()
        if not part:
            continue
        if out and len(part.split()) < 2:
            out[-1] = f"{out[-1]} {part}"
        else:
            out.append(part)
    return out


def list_voices() -> list[str]:
    return sorted(p.stem for p in VOICES_DIR.glob("*.wav")) if VOICES_DIR.is_dir() else []


def use_voice(voice: str | None) -> str:
    """Points the model at the conditionals for `voice` (cached); returns the voice actually used."""
    path = VOICES_DIR / f"{voice}.wav" if voice else None
    if not path or not re.fullmatch(r"[\w.-]+", voice or "") or not path.is_file():
        model.conds = _default_conds
        return "default"
    if voice not in _voice_conds:
        model.prepare_conditionals(str(path), exaggeration=EXAGGERATION)
        _voice_conds[voice] = model.conds
    model.conds = _voice_conds[voice]
    return voice


def to_pcm16(wav: torch.Tensor) -> bytes:
    samples = wav.squeeze().detach().cpu().numpy().astype(np.float32)
    return (np.clip(samples, -1.0, 1.0) * 32767.0).astype("<i2").tobytes()


def generate(text: str, language: str) -> torch.Tensor:
    try:
        return model.generate(text, language_id=language, cfg_weight=CFG_WEIGHT, exaggeration=EXAGGERATION, temperature=TEMPERATURE)
    finally:
        # Release what MPS's caching allocator still holds after the sentence (see _steps above).
        if DEVICE == "mps":
            gc.collect()
            torch.mps.empty_cache()


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"  # keep-alive + chunked responses
    server_version = "chatterbox-local/1"

    def log_message(self, fmt: str, *args: object) -> None:  # quiet default access log
        pass

    def send_json(self, status: int, body: dict) -> None:
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:
        if self.path.split("?")[0] != "/health":
            return self.send_json(404, {"error": "not found"})
        self.send_json(200, {
            "status": "ok",
            "device": DEVICE,
            "sample_rate": SAMPLE_RATE,
            "model": f"chatterbox-multilingual-{MODEL}",
            "languages": sorted(SUPPORTED_LANGUAGES),
            "voices": list_voices(),
        })

    def do_POST(self) -> None:
        if self.path.split("?")[0] != "/tts":
            return self.send_json(404, {"error": "not found"})
        try:
            length = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(length) or b"{}")
            text = str(body.get("text") or "").strip()
            language = str(body.get("language") or "en").lower()
            voice = body.get("voice") or None
        except (ValueError, json.JSONDecodeError):
            return self.send_json(400, {"error": "body must be JSON {text, language, voice?}"})
        if not text:
            return self.send_json(400, {"error": "text is empty"})
        if len(text) > MAX_CHARS:
            return self.send_json(413, {"error": f"text longer than {MAX_CHARS} characters"})
        if language not in SUPPORTED_LANGUAGES:
            return self.send_json(400, {"error": f"unsupported language '{language}'", "languages": sorted(SUPPORTED_LANGUAGES)})

        sentences = split_sentences(text)
        t_req = time.perf_counter()
        with _lock:
            t_start = time.perf_counter()
            used_voice = use_voice(voice)
            self.send_response(200)
            self.send_header("Content-Type", "audio/pcm")
            self.send_header("X-Sample-Rate", str(SAMPLE_RATE))
            self.send_header("X-Language", language)
            self.send_header("X-Voice", used_voice)
            self.send_header("Transfer-Encoding", "chunked")
            self.end_headers()
            first_ms = None
            samples = 0
            try:
                for sentence in sentences:
                    pcm = to_pcm16(generate(sentence, language))
                    samples += len(pcm) // 2
                    if first_ms is None:
                        first_ms = (time.perf_counter() - t_req) * 1000
                    self.wfile.write(f"{len(pcm):X}\r\n".encode() + pcm + b"\r\n")
                    self.wfile.flush()
                self.wfile.write(b"0\r\n\r\n")
                self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError):
                log("client went away; stopped after", samples / SAMPLE_RATE, "s of audio")
                self.close_connection = True
                return
            except Exception as e:  # headers are already sent: end the stream abruptly so the client sees a failure
                log("generation failed:", repr(e))
                self.close_connection = True
                return
        total = time.perf_counter() - t_req
        audio_s = samples / SAMPLE_RATE
        log(
            f"{language} voice={used_voice} sentences={len(sentences)} queued={(t_start - t_req) * 1000:.0f}ms "
            f"first={first_ms:.0f}ms total={total * 1000:.0f}ms audio={audio_s:.2f}s rtf={total / max(audio_s, 1e-6):.2f}"
        )


def warm() -> None:
    t = time.perf_counter()
    with _lock:
        generate("Hello, this is a warm up.", "en")
    log(f"warm-up generation {time.perf_counter() - t:.1f}s")


if __name__ == "__main__":
    warm()
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    log(f"listening on http://{HOST}:{PORT} (device {DEVICE}, {SAMPLE_RATE} Hz)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
