/**
 * What POST /api/capture takes (src/lib/ingest/upload.ts): the format decided from the bytes (not the MIME type), the
 * recording's length from its header, the size cap, and the capped body reader.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MAX_AGE_MS } from "@storelah/shared/capture/outbox-core";
import { checkAudio, MAX_AUDIO_SECONDS, MAX_UPLOAD_BYTES, mp3Seconds, readCapped, recordedAtOf, sniffAudio, wavSeconds } from "@/lib/ingest/upload";

/**
 * A PCM WAV like the recorder's (mono, 16-bit) of `seconds` at `rate` Hz; `dataSize` overrides the header's size and
 * `byteRate` the fmt chunk's byte rate.
 */
function wav(seconds: number, rate = 16000, dataSize?: number, byteRate = rate * 2): Uint8Array {
  const bytes = Math.round(seconds * rate) * 2;
  const b = new Uint8Array(44 + bytes);
  const v = new DataView(b.buffer);
  const put = (at: number, s: string) => [...s].forEach((c, i) => (b[at + i] = c.charCodeAt(0)));
  put(0, "RIFF");
  v.setUint32(4, 36 + bytes, true);
  put(8, "WAVE");
  put(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, byteRate, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  put(36, "data");
  v.setUint32(40, dataSize ?? bytes, true);
  return b;
}

/** One MPEG-1 Layer III frame at 128 kbit/s, 44.1 kHz, no padding: 417 bytes, 1152 samples. */
const FRAME_BYTES = 417;
const FRAME_SECONDS = 1152 / 44100;

/** An MP3 of `frames` frames, after an optional 20-byte ID3v2 tag; `tail` is appended after the last frame. */
function mp3(frames: number, id3 = true, tail: Uint8Array = new Uint8Array(0)): Uint8Array {
  const head = id3 ? 30 : 0;
  const b = new Uint8Array(head + frames * FRAME_BYTES + tail.length);
  if (id3) b.set([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 20], 0); // "ID3" v2.4, a 20-byte tag
  for (let i = 0; i < frames; i++) b.set([0xff, 0xfb, 0x90, 0x00], head + i * FRAME_BYTES);
  b.set(tail, head + frames * FRAME_BYTES);
  return b;
}

const near = (a: number | null, b: number) => a !== null && Math.abs(a - b) < 1e-9;

/** Frames enough for `seconds` of MP3. */
const framesFor = (seconds: number) => Math.ceil(seconds / FRAME_SECONDS);

test("the format comes from the bytes", () => {
  assert.equal(sniffAudio(wav(1)), "wav");
  assert.equal(sniffAudio(mp3(10)), "mp3");
  assert.equal(sniffAudio(mp3(10, false)), "mp3");
  assert.equal(sniffAudio(new TextEncoder().encode("<html><script>alert(1)</script></html>")), null);
  assert.equal(sniffAudio(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), null); // PNG
  assert.equal(sniffAudio(new Uint8Array(0)), null);
});

test("a WAV's length is the bytes present at the recorder's rate", () => {
  assert.equal(wavSeconds(wav(3)), 3);
  assert.equal(wavSeconds(wav(120)), 120);
  // The header's data size is never trusted: what is really there counts.
  assert.equal(wavSeconds(wav(2, 16000, 0xffffffff)), 2);
  assert.equal(wavSeconds(wav(2, 16000, 0)), 2);
  // RIFF/WAVE with no fmt chunk: unreadable.
  const broken = wav(1);
  broken.set([0x6a, 0x75, 0x6e, 0x6b], 12); // "junk" instead of "fmt "
  assert.equal(wavSeconds(broken), null);
  // Two "fmt " chunks: which one a decoder reads is not ours to guess, so the WAV is refused.
  const one = wav(1);
  const twice = new Uint8Array(one.length + 24);
  twice.set(one.subarray(0, 36));
  twice.set(one.subarray(12, 36), 36);
  twice.set(one.subarray(36), 60);
  assert.equal(wavSeconds(twice), null);
});

test("only the recorder's WAV format is taken", () => {
  // A huge byte rate would make 4 MB look like no time at all.
  assert.equal(wavSeconds(wav(60, 16000, undefined, 0xffffffff)), null);
  assert.equal(wavSeconds(wav(1, 16000, undefined, 16000)), null);
  // Another sample rate, channel count, sample size or encoding.
  assert.equal(wavSeconds(wav(10, 8000)), null);
  assert.equal(wavSeconds(wav(10, 44100)), null);
  const stereo = wav(1);
  new DataView(stereo.buffer).setUint16(22, 2, true);
  assert.equal(wavSeconds(stereo), null);
  const bits8 = wav(1);
  new DataView(bits8.buffer).setUint16(34, 8, true);
  assert.equal(wavSeconds(bits8), null);
  const float = wav(1);
  new DataView(float.buffer).setUint16(20, 3, true);
  assert.equal(wavSeconds(float), null);
  const align = wav(1);
  new DataView(align.buffer).setUint16(32, 4, true);
  assert.equal(wavSeconds(align), null);
  assert.equal(checkAudio(wav(1, 8000)).ok, false);
});

/**
 * The WAV the iPhone app records (apps/mobile/src/features/capture/recorder-config.ts: AVAudioRecorder, LINEARPCM,
 * 16 kHz, mono, 16-bit LE): Core Audio puts an `FLLR` padding chunk between "fmt " and "data" so the samples start on
 * a 4 KiB boundary. `fmtSize` 18 is the WAVEFORMATEX form (a zero cbSize after the 16 PCM bytes).
 */
function appleWav(seconds: number, fmtSize = 16, fllrFirst = false): Uint8Array {
  const bytes = Math.round(seconds * 16000) * 2;
  const fmt = new Uint8Array(8 + fmtSize);
  const f = new DataView(fmt.buffer);
  fmt.set([0x66, 0x6d, 0x74, 0x20]); // "fmt "
  f.setUint32(4, fmtSize, true);
  f.setUint16(8, 1, true);
  f.setUint16(10, 1, true);
  f.setUint32(12, 16000, true);
  f.setUint32(16, 32000, true);
  f.setUint16(20, 2, true);
  f.setUint16(22, 16, true);
  const head = 12 + fmt.length;
  // FLLR fills up to the 4 KiB boundary, minus its own and the data chunk's 8-byte headers.
  const fllrSize = 4096 - head - 8 - 8;
  const fllr = new Uint8Array(8 + fllrSize);
  fllr.set([0x46, 0x4c, 0x4c, 0x52]); // "FLLR"
  new DataView(fllr.buffer).setUint32(4, fllrSize, true);
  const b = new Uint8Array(4096 + bytes);
  const v = new DataView(b.buffer);
  b.set([0x52, 0x49, 0x46, 0x46], 0); // "RIFF"
  v.setUint32(4, b.length - 8, true);
  b.set([0x57, 0x41, 0x56, 0x45], 8); // "WAVE"
  const [first, second] = fllrFirst ? [fllr, fmt] : [fmt, fllr];
  b.set(first, 12);
  b.set(second, 12 + first.length);
  b.set([0x64, 0x61, 0x74, 0x61], 4088); // "data"
  v.setUint32(4092, bytes, true);
  return b;
}

test("the iPhone recorder's WAV, with its FLLR padding chunk, is taken", () => {
  for (const b of [appleWav(4), appleWav(4, 18), appleWav(4, 16, true)]) {
    assert.equal(sniffAudio(b), "wav");
    assert.equal(wavSeconds(b), 4);
    const check = checkAudio(b);
    assert.ok(check.ok);
    assert.equal(check.format, "wav");
    assert.equal(check.mime, "audio/wav");
    assert.equal(check.seconds, 4);
  }
  // Its longest take (120 s, apps/mobile/src/store/dock.ts MAX_RECORDING_MS) fits under the size cap with the padding.
  const longest = appleWav(120);
  assert.ok(longest.length < MAX_UPLOAD_BYTES);
  assert.equal(checkAudio(longest).ok, true);
  // The same file at the simulator's default 44.1 kHz, or as float, is refused (09-RISKS-AND-DECISIONS.md R2).
  const at44 = appleWav(1);
  new DataView(at44.buffer).setUint32(24, 44100, true);
  assert.deepEqual(checkAudio(at44), { ok: false, status: 415, error: "That recording is not in a format we can read." });
  const float = appleWav(1);
  new DataView(float.buffer).setUint16(20, 3, true);
  assert.equal(checkAudio(float).ok, false);
});

/**
 * agent/tests/fixtures/android.wav: a take as the Android app writes it (apps/mobile/src/features/capture/
 * recorder.android.ts, @siteed/expo-audio-studio 3.2.2 over AudioRecord at 16 kHz, mono, PCM 16-bit): the canonical
 * 44-byte header with both sizes 0 (AudioFileHandler.writeWavHeader), the AudioRecord reads appended, and the sizes
 * filled in when the take stops (updateWavHeader). This one (1.28 s) was made byte for byte the way that code writes
 * it; a clip pulled from a phone replaces it as is (apps/mobile/README.md, "Android emulator").
 */
test("the Android recorder's WAV is taken", () => {
  const b = new Uint8Array(readFileSync(new URL("./fixtures/android.wav", import.meta.url)));
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const text = (at: number) => String.fromCharCode(...b.subarray(at, at + 4));
  // The canonical layout, no chunk between "fmt " and "data", its sizes filled in.
  assert.deepEqual([text(0), text(8), text(12), text(36)], ["RIFF", "WAVE", "fmt ", "data"]);
  assert.equal(v.getUint32(16, true), 16);
  assert.equal(v.getUint32(4, true), b.length - 8);
  assert.equal(v.getUint32(40, true), b.length - 44);
  const seconds = (b.length - 44) / 32_000;
  assert.ok(seconds > 0, "the take has samples");

  assert.equal(sniffAudio(b), "wav");
  assert.equal(wavSeconds(b), seconds);
  assert.deepEqual(checkAudio(b), { ok: true, format: "wav", mime: "audio/wav", seconds });
  // What the module writes at its other settings is refused: recorder-config.ts pins 16 kHz, mono, 16-bit.
  for (const [rate, channels, bits] of [
    [44_100, 1, 16],
    [48_000, 1, 16],
    [16_000, 2, 16],
    [16_000, 1, 32],
  ]) {
    const other = b.slice();
    const o = new DataView(other.buffer);
    o.setUint16(22, channels, true);
    o.setUint32(24, rate, true);
    o.setUint32(28, (rate * channels * bits) / 8, true);
    o.setUint16(32, (channels * bits) / 8, true);
    o.setUint16(34, bits, true);
    assert.equal(checkAudio(other).ok, false, `${rate} Hz, ${channels} channel(s), ${bits}-bit`);
  }
});

test("an MP3's length is the sum of every frame", () => {
  const s = mp3Seconds(mp3(framesFor(10)));
  assert.ok(s !== null && Math.abs(s - 10) < 0.03, String(s));
  assert.ok(near(mp3Seconds(mp3(100, false)), 100 * FRAME_SECONDS));
  // An ID3v1 tag at the end is allowed.
  const id3v1 = new Uint8Array(128);
  id3v1.set([0x54, 0x41, 0x47], 0); // "TAG"
  assert.ok(near(mp3Seconds(mp3(100, true, id3v1)), 100 * FRAME_SECONDS));
  // A tag and no frames.
  assert.equal(mp3Seconds(new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0])), null);
});

test("an MP3 with anything but frames is refused", () => {
  // One frame header in front of padding (the old first-frame estimate would read it as a short clip).
  const lone = new Uint8Array(2_000_000);
  lone.set([0xff, 0xfb, 0x90, 0x00], 0);
  assert.equal(mp3Seconds(lone), null);
  // Frames, then junk.
  assert.equal(mp3Seconds(mp3(10, true, new TextEncoder().encode("not a frame at all"))), null);
  // Junk between frames.
  const gap = mp3(3, false);
  gap[FRAME_BYTES] = 0x00;
  assert.equal(mp3Seconds(gap), null);
});

test("the recorder's longest take is accepted", () => {
  const r = checkAudio(wav(120));
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual([r.format, r.mime, r.seconds], ["wav", "audio/wav", 120]);
  assert.ok(wav(120).length < MAX_UPLOAD_BYTES);
});

test("too long, too large, not audio or empty is refused with its status", () => {
  const long = checkAudio(wav(MAX_AUDIO_SECONDS + 1));
  assert.deepEqual(long.ok ? null : long.status, 413);
  // Small but long: an MP3 can fit under the size cap and is still refused for its length.
  const longMp3 = checkAudio(mp3(framesFor(MAX_AUDIO_SECONDS + 5)));
  assert.deepEqual(longMp3.ok ? null : longMp3.status, 413);
  const big = checkAudio(new Uint8Array(MAX_UPLOAD_BYTES + 1));
  assert.deepEqual(big.ok ? null : big.status, 413);
  const html = checkAudio(new TextEncoder().encode("<html></html>"));
  assert.deepEqual(html.ok ? null : html.status, 415);
  const empty = checkAudio(new Uint8Array(0));
  assert.deepEqual(empty.ok ? null : empty.status, 400);
  assert.equal(checkAudio(mp3(framesFor(10))).ok, true);
});

const streamOf = (chunks: number[]) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      for (const n of chunks) c.enqueue(new Uint8Array(n));
      c.close();
    },
  });
const post = (body: ReadableStream<Uint8Array> | Uint8Array<ArrayBuffer>, headers: Record<string, string> = {}) =>
  new Request("http://localhost/api/capture", { method: "POST", body, headers, duplex: "half" } as RequestInit);

test("the body is read up to the cap and no further", async () => {
  assert.equal((await readCapped(post(streamOf([1000, 1000])), 4096))?.length, 2000);
  // No Content-Length (a chunked upload): refused as soon as the bytes pass the cap.
  assert.equal(await readCapped(post(streamOf([3000, 3000, 3000])), 4096), null);
  // A Content-Length over the cap is refused before reading.
  assert.equal(await readCapped(post(new Uint8Array(10), { "content-length": "999999" }), 4096), null);
});

test("recordedAt: an entry sent late from the outbox keeps the time it was made", () => {
  const now = Date.parse("2026-10-19T02:00:00.000Z");
  // Typed on 17 Oct at 13:00 (+08), sent two days later once the phone was back online.
  assert.equal(recordedAtOf("2026-10-17T05:00:00.000Z", now)?.toISOString(), "2026-10-17T05:00:00.000Z");
  // A clock ahead of the server's is taken as now: never a capture from the future.
  assert.equal(recordedAtOf("2026-10-20T00:00:00.000Z", now)?.getTime(), now);
  // Older than the outbox keeps anything (plus a day), unreadable, or not a string: dated on arrival instead.
  assert.equal(recordedAtOf(new Date(now - MAX_AGE_MS - 2 * 86_400_000).toISOString(), now), undefined);
  assert.ok(recordedAtOf(new Date(now - MAX_AGE_MS).toISOString(), now));
  for (const bad of [undefined, null, "", "yesterday", "not a date", 1_760_000_000_000, "2026-10-17T05:00:00.000Z".repeat(3)]) assert.equal(recordedAtOf(bad, now), undefined);
});
