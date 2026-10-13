/**
 * What POST /api/capture accepts, checked before anything is stored or sent to speech-to-text. Pure functions apart
 * from readCapped, so they are unit-tested (agent/tests/capture-upload.test.ts).
 *
 *  - size: the body is read with a byte cap (MAX_UPLOAD_BYTES; a Content-Length over it is refused before reading),
 *    so an oversized or never-ending upload is never buffered whole. The recorder's longest take (120 s of 16 kHz mono
 *    16-bit WAV, src/components/CaptureDock.tsx MAX_RECORDING_MS) is about 3.84 MB.
 *  - format: decided from the bytes (RIFF/WAVE, or an MP3's ID3 tag / MPEG frame), never from the browser's MIME type.
 *  - length: at most MAX_AUDIO_SECONDS, read from the WAV header (or estimated from the MP3's first frame bitrate).
 *  - typed text: at most MAX_TEXT_CHARS.
 */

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

const ascii = (b: Uint8Array, at: number, s: string) => b.length >= at + s.length && [...s].every((ch, i) => b[at + i] === ch.charCodeAt(0));

/** The audio format the bytes are, or null. */
export function sniffAudio(b: Uint8Array): AudioFormat | null {
  if (ascii(b, 0, "RIFF") && ascii(b, 8, "WAVE")) return "wav";
  if (ascii(b, 0, "ID3")) return "mp3";
  if (mpegFrameAt(b, 0)) return "mp3";
  return null;
}

/** Seconds of audio in a PCM WAV, from its "fmt " byte rate and "data" size; null when the header is unreadable. */
export function wavSeconds(b: Uint8Array): number | null {
  if (!ascii(b, 0, "RIFF") || !ascii(b, 8, "WAVE")) return null;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let byteRate = 0;
  let at = 12;
  while (at + 8 <= b.length) {
    const size = view.getUint32(at + 4, true);
    if (ascii(b, at, "fmt ") && at + 20 <= b.length) byteRate = view.getUint32(at + 16, true);
    if (ascii(b, at, "data")) {
      if (!byteRate) return null;
      // The header's size can be a placeholder (0 or 0xFFFFFFFF from a streaming encoder): count what is really there.
      const present = b.length - (at + 8);
      const dataBytes = size === 0 || size > present ? present : size;
      return dataBytes / byteRate;
    }
    at += 8 + size + (size % 2);
  }
  return null;
}

// MPEG audio frame header (first frame): bitrate tables in kbit/s, by [version is MPEG-1][layer].
const BITRATES: Record<string, number[]> = {
  "1-1": [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
  "1-2": [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
  "1-3": [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  "2-1": [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
  "2-2": [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
  "2-3": [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};

/** The bitrate (bit/s) of a valid MPEG audio frame header at `at`, else null. */
function mpegFrameAt(b: Uint8Array, at: number): number | null {
  if (at + 4 > b.length || b[at] !== 0xff || (b[at + 1] & 0xe0) !== 0xe0) return null;
  const version = (b[at + 1] >> 3) & 0b11; // 3 = MPEG-1, 2 = MPEG-2, 0 = MPEG-2.5, 1 reserved
  const layer = (b[at + 1] >> 1) & 0b11; // 3 = Layer I, 2 = II, 1 = III, 0 reserved
  const index = (b[at + 2] >> 4) & 0b1111;
  const rate = (b[at + 2] >> 2) & 0b11;
  if (version === 1 || layer === 0 || index === 0 || index === 15 || rate === 3) return null;
  const kbps = BITRATES[`${version === 3 ? 1 : 2}-${4 - layer}`][index];
  return kbps ? kbps * 1000 : null;
}

/** Estimated seconds of an MP3 (size / first frame's bitrate, after any ID3v2 tag); null when no frame is found. */
export function mp3Seconds(b: Uint8Array): number | null {
  let at = 0;
  if (ascii(b, 0, "ID3") && b.length >= 10) {
    // ID3v2 size: four 7-bit bytes, plus the 10-byte header (and a 10-byte footer when flagged).
    const size = ((b[6] & 0x7f) << 21) | ((b[7] & 0x7f) << 14) | ((b[8] & 0x7f) << 7) | (b[9] & 0x7f);
    at = 10 + size + (b[5] & 0x10 ? 10 : 0);
  }
  // A few bytes of padding may sit before the first frame.
  for (const end = Math.min(b.length, at + 4096); at < end; at++) {
    const bps = mpegFrameAt(b, at);
    if (bps) return ((b.length - at) * 8) / bps;
  }
  return null;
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
