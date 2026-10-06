"""
Quick latency bench against a running server.py: time to first audio byte, total time, audio length and RTF per
phrase, and a WAV per phrase for listening. Stdlib only, so it runs with any Python 3.

    infra/chatterbox/.venv/bin/python infra/chatterbox/bench.py [--url http://127.0.0.1:8004] [--out .agent-logs/tts-bench/chatterbox] [--voice NAME]
"""

from __future__ import annotations

import argparse
import http.client
import json
import time
import wave
from pathlib import Path
from urllib.parse import urlparse

PHRASES = [
    ("en-confirm", "en", "Saved 12 ringgit to Expenses."),
    ("en-question", "en", "How much was it?"),
    ("en-answer", "en", "You spent 84 ringgit on food this week, mostly lunches near the office. That is about 20 ringgit less than last week, so you are on track."),
    ("ms-confirm", "ms", "Sudah simpan dua belas ringgit untuk makan tengah hari."),
    ("ms-question", "ms", "Berapa harganya?"),
]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="http://127.0.0.1:8004")
    ap.add_argument("--out", default=".agent-logs/tts-bench/chatterbox")
    ap.add_argument("--voice", default=None)
    args = ap.parse_args()
    u = urlparse(args.url)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    conn = http.client.HTTPConnection(u.hostname, u.port or 80, timeout=300)  # one keep-alive connection

    conn.request("GET", "/health")
    health = json.loads(conn.getresponse().read())
    print(f"server: {health['model']} on {health['device']}, {health['sample_rate']} Hz")

    rows = []
    for name, lang, text in PHRASES:
        body = json.dumps({"text": text, "language": lang, "voice": args.voice})
        t0 = time.perf_counter()
        conn.request("POST", "/tts", body=body, headers={"Content-Type": "application/json"})
        res = conn.getresponse()
        if res.status != 200:
            raise SystemExit(f"{name}: HTTP {res.status} {res.read()[:300]!r}")
        sr = int(res.getheader("X-Sample-Rate"))
        first = None
        pcm = bytearray()
        while chunk := res.read1(65536):
            if first is None:
                first = time.perf_counter() - t0
            pcm += chunk
        total = time.perf_counter() - t0
        audio = len(pcm) / 2 / sr
        with wave.open(str(out / f"{name}.wav"), "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(sr)
            w.writeframes(bytes(pcm))
        rows.append((name, first * 1000, total * 1000, audio, total / audio if audio else float("inf")))
        print(f"{name:12} first={first * 1000:6.0f}ms total={total * 1000:6.0f}ms audio={audio:5.2f}s rtf={rows[-1][4]:.2f}")

    (out / "results.json").write_text(json.dumps({"health": health, "rows": [
        {"name": r[0], "first_audio_ms": round(r[1]), "total_ms": round(r[2]), "audio_s": round(r[3], 2), "rtf": round(r[4], 2)} for r in rows
    ]}, indent=2))
    print(f"wrote {len(rows)} WAVs to {out}")


if __name__ == "__main__":
    main()
