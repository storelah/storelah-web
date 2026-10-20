/**
 * What POST /api/capture accepts, checked before anything is stored or sent to speech-to-text. Pure functions apart
 * from readCapped, so they are unit-tested (agent/tests/capture-upload.test.ts).
 *
 *  - size: the route reads the body with a byte cap (MAX_UPLOAD_BYTES; a Content-Length over it is refused before
 *    reading), so an oversized or never-ending upload is never buffered whole. That holds because /api/capture is left
 *    out of the proxy's matcher (src/proxy.ts): a proxied request's body is buffered by Next before the route runs.
 *    The recorder's longest take (120 s of 16 kHz mono 16-bit WAV, src/components/CaptureDock.tsx MAX_RECORDING_MS) is
 *    about 3.84 MB.
 *  - format: decided from the bytes, never from the browser's MIME type: a WAV exactly as the recorder writes it
 *    (src/lib/audio/recorder.ts: PCM, 16 kHz, mono, 16-bit), or an MP3 made only of MPEG audio frames (an ID3v2 tag
 *    in front and an ID3v1 tag at the end allowed). Anything else is refused.
 *  - length: at most MAX_AUDIO_SECONDS. A WAV's comes from the bytes present at the fixed 32,000 bytes/s (its header's
 *    sizes and rates are checked, never trusted); an MP3's is the sum of every frame's duration.
 *  - typed text: at most MAX_TEXT_CHARS.
 *  - recordedAt: when the entry was made (recordedAtOf), so one sent late from the outbox is dated when it was said.
 */
import { MAX_AGE_MS } from "@storelah/shared/capture/outbox-core";
import { WAV_FORMAT } from "@storelah/shared/capture/wav-format";

/** Largest request body accepted (multipart framing included). */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
/** Largest JSON body for a typed entry. */
export const MAX_JSON_BYTES = 16 * 1024;
/** Longest recording accepted: the recorder stops at 120 s; a little headroom for encoder rounding. */
export const MAX_AUDIO_SECONDS = 125;
/** Longest typed entry. */
export const MAX_TEXT_CHARS = 2000;

export type AudioFormat = "wav" | "mp3";
export const AUDIO_MIME: Record<AudioFormat, "audio/wav" | "audio/mpeg"> = { wav: "audio/wav", mp3: "audio/mpeg" };

/** The only WAV taken: what the recorders write (the phone's recorder options read the same shared constant). */
export { WAV_FORMAT };
const WAV_BLOCK_ALIGN = (WAV_FORMAT.channels * WAV_FORMAT.bitsPerSample) / 8;
const WAV_BYTE_RATE = WAV_FORMAT.sampleRate * WAV_BLOCK_ALIGN;

const ascii = (b: Uint8Array, at: number, s: string) => b.length >= at + s.length && [...s].every((ch, i) => b[at + i] === ch.charCodeAt(0));

/** The audio format the bytes claim to be (by their first bytes), or null. checkAudio then parses them fully. */
export function sniffAudio(b: Uint8Array): AudioFormat | null {
  if (ascii(b, 0, "RIFF") && ascii(b, 8, "WAVE")) return "wav";
  if (ascii(b, 0, "ID3")) return "mp3";
  if (mpegFrameAt(b, 0)) return "mp3";
  return null;
}

/** The fields of a WAV's "fmt " chunk. */
type WavFmt = { audioFormat: number; channels: number; sampleRate: number; byteRate: number; blockAlign: number; bitsPerSample: number };

/**
 * A RIFF/WAVE file's chunks walked up to its "data" chunk (any others, such as iOS's JUNK and FLLR, skipped): the
 * "fmt " fields read before it (null when none came first or it is cut short), and where the samples start and how
 * many bytes the header says they take (never checked here). Null when the bytes are not a RIFF/WAVE file, carry a
 * second "fmt " chunk before "data" or have no "data" chunk. wavSeconds (strict) and the speech-to-text timeout
 * (src/lib/ai/asr.ts audioSeconds, lenient) both read it.
 */
export function wavLayout(b: Uint8Array): { fmt: WavFmt | null; dataStart: number; dataSize: number } | null {
  if (!ascii(b, 0, "RIFF") || !ascii(b, 8, "WAVE")) return null;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let fmt: WavFmt | null = null;
  let sawFmt = false;
  let at = 12;
  while (at + 8 <= b.length) {
    const size = view.getUint32(at + 4, true);
    if (ascii(b, at, "fmt ")) {
      if (sawFmt) return null;
      sawFmt = true;
      if (size >= 16 && at + 24 <= b.length) {
        fmt = {
          audioFormat: view.getUint16(at + 8, true),
          channels: view.getUint16(at + 10, true),
          sampleRate: view.getUint32(at + 12, true),
          byteRate: view.getUint32(at + 16, true),
          blockAlign: view.getUint16(at + 20, true),
          bitsPerSample: view.getUint16(at + 22, true),
        };
      }
    }
    if (ascii(b, at, "data")) return { fmt, dataStart: at + 8, dataSize: size };
    at += 8 + size + (size % 2);
  }
  return null;
}

/**
 * Seconds of audio in a WAV in the recorder's format; null for any other WAV (another encoding, rate, channel count
 * or sample size, or a byte rate / block align that does not match them) or an unreadable header. The length is the
 * bytes after the "data" chunk header at the fixed byte rate, so a forged size or rate in the header cannot shorten it.
 */
export function wavSeconds(b: Uint8Array): number | null {
  const layout = wavLayout(b);
  const fmt = layout?.fmt;
  if (!layout || !fmt) return null;
  const ok =
    fmt.audioFormat === WAV_FORMAT.audioFormat &&
    fmt.channels === WAV_FORMAT.channels &&
    fmt.sampleRate === WAV_FORMAT.sampleRate &&
    fmt.byteRate === WAV_BYTE_RATE &&
    fmt.blockAlign === WAV_BLOCK_ALIGN &&
    fmt.bitsPerSample === WAV_FORMAT.bitsPerSample;
  return ok ? (b.length - layout.dataStart) / WAV_BYTE_RATE : null;
}

// MPEG audio frame headers: bitrates in kbit/s by "<MPEG-1 ? 1 : 2>-<layer>", sample rates by version bits.
const BITRATES: Record<string, number[]> = {
  "1-1": [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
  "1-2": [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
  "1-3": [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  "2-1": [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
  "2-2": [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
  "2-3": [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
const SAMPLE_RATES: Record<number, number[]> = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

/** The MPEG audio frame whose header is at `at`: its length in bytes and its duration; null when there is none. */
function mpegFrameAt(b: Uint8Array, at: number): { bytes: number; seconds: number } | null {
  if (at + 4 > b.length || b[at] !== 0xff || (b[at + 1] & 0xe0) !== 0xe0) return null;
  const version = (b[at + 1] >> 3) & 0b11; // 3 = MPEG-1, 2 = MPEG-2, 0 = MPEG-2.5, 1 reserved
  const layer = 4 - ((b[at + 1] >> 1) & 0b11); // bits 3 = Layer I, 2 = II, 1 = III, 0 reserved (-> 4)
  const index = (b[at + 2] >> 4) & 0b1111;
  const rate = (b[at + 2] >> 2) & 0b11;
  const padding = (b[at + 2] >> 1) & 1;
  if (version === 1 || layer === 4 || index === 0 || index === 15 || rate === 3) return null;
  const bps = BITRATES[`${version === 3 ? 1 : 2}-${layer}`][index] * 1000;
  const sr = SAMPLE_RATES[version][rate];
  if (layer === 1) return { bytes: (Math.floor((12 * bps) / sr) + padding) * 4, seconds: 384 / sr };
  if (layer === 2) return { bytes: Math.floor((144 * bps) / sr) + padding, seconds: 1152 / sr };
  const mpeg1 = version === 3;
  return { bytes: Math.floor(((mpeg1 ? 144 : 72) * bps) / sr) + padding, seconds: (mpeg1 ? 1152 : 576) / sr };
}

/**
 * Seconds of an MP3: the sum of the duration of every frame, walked header to header after any ID3v2 tag. Null when
 * anything but frames follows (an ID3v1 tag, the last 128 bytes, is allowed) or there is no frame at all. A last frame
 * cut short counts whole.
 */
export function mp3Seconds(b: Uint8Array): number | null {
  let at = 0;
  if (ascii(b, 0, "ID3")) {
    if (b.length < 10) return null;
    // ID3v2 size: four 7-bit bytes, plus the 10-byte header (and a 10-byte footer when flagged).
    const size = ((b[6] & 0x7f) << 21) | ((b[7] & 0x7f) << 14) | ((b[8] & 0x7f) << 7) | (b[9] & 0x7f);
    at = 10 + size + (b[5] & 0x10 ? 10 : 0);
  }
  let seconds = 0;
  let frames = 0;
  while (at < b.length) {
    if (b.length - at === 128 && ascii(b, at, "TAG")) break;
    const frame = mpegFrameAt(b, at);
    if (!frame || frame.bytes <= 4) return null;
    seconds += frame.seconds;
    frames++;
    at += frame.bytes;
  }
  return frames > 0 ? seconds : null;
}

export type AudioCheck = { ok: true; format: AudioFormat; mime: "audio/wav" | "audio/mpeg"; seconds: number } | { ok: false; status: 400 | 413 | 415; error: string };

/** Whether the uploaded bytes are a recording this route takes. */
export function checkAudio(b: Uint8Array): AudioCheck {
  if (b.length === 0) return { ok: false, status: 400, error: "audio file missing" };
  if (b.length > MAX_UPLOAD_BYTES) return { ok: false, status: 413, error: tooLong() };
  const format = sniffAudio(b);
  if (!format) return { ok: false, status: 415, error: "That recording is not in a format we can read." };
  const seconds = format === "wav" ? wavSeconds(b) : mp3Seconds(b);
  if (seconds === null) return { ok: false, status: 415, error: "That recording is not in a format we can read." };
  if (seconds > MAX_AUDIO_SECONDS) return { ok: false, status: 413, error: tooLong() };
  return { ok: true, format, mime: AUDIO_MIME[format], seconds };
}

const tooLong = () => `That recording is too long. Keep it under ${Math.floor((MAX_AUDIO_SECONDS - 5) / 60)} minutes.`;

export const TEXT_TOO_LONG = `That entry is too long. Keep it under ${MAX_TEXT_CHARS.toLocaleString("en-US")} characters.`;

/**
 * The request body, read up to `max` bytes. Null when it is larger (by Content-Length, or once more than `max` bytes
 * have arrived): the rest is never read.
 */
export async function readCapped(req: Request, max: number): Promise<Uint8Array<ArrayBuffer> | null> {
  const declared = Number(req.headers.get("content-length") ?? NaN);
  if (Number.isFinite(declared) && declared > max) return null;
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

/** A day of slack past the outbox's own limit, for a phone whose clock is a little behind. */
const RECORDED_AT_SLACK_MS = 24 * 60 * 60_000;

/**
 * When the entry was made, from the upload's `recordedAt` (an ISO 8601 instant: the outbox item's createdAt), so an
 * entry that waited in the outbox (offline, held back by Retry-After) is dated by when it was said rather than when it
 * arrived. A time ahead of the server's clock is taken as now (never a capture from the future); an unreadable one,
 * or one older than the outbox keeps anything (MAX_AGE_MS, plus a day), is ignored: the entry is dated on arrival.
 */
export function recordedAtOf(v: unknown, now = Date.now()): Date | undefined {
  if (typeof v !== "string" || v.length > 40) return undefined;
  const at = Date.parse(v);
  if (!Number.isFinite(at) || at < now - MAX_AGE_MS - RECORDED_AT_SLACK_MS) return undefined;
  return new Date(Math.min(at, now));
}
