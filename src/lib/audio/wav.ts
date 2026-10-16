/**
 * The web recorder's PCM helpers, kept free of browser APIs so they run under node:test
 * (agent/tests/web-recorder-wav.test.ts). The upload must match WAV_FORMAT (16 kHz mono PCM16), the format
 * POST /api/capture checks for (src/lib/ingest/upload.ts `checkAudio`).
 */
import { WAV_FORMAT } from "@storelah/shared/capture/wav-format";

/** The frames the microphone delivered, in order, as one buffer. */
export function joinFrames(frames: readonly Float32Array[]): Float32Array {
  let length = 0;
  for (const f of frames) length += f.length;
  const out = new Float32Array(length);
  let at = 0;
  for (const f of frames) {
    out.set(f, at);
    at += f.length;
  }
  return out;
}

/**
 * Float samples (-1..1, clamped) as a mono 16-bit PCM WAV at `sampleRate`. The upload is always WAV_FORMAT's rate; the
 * recorder also writes one at the microphone's own rate, which the browser then decodes (and so resamples) to 16 kHz.
 */
export function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array<ArrayBuffer> {
  const bytesPerSample = WAV_FORMAT.bitsPerSample / 8;
  const blockAlign = WAV_FORMAT.channels * bytesPerSample;
  const dataBytes = samples.length * blockAlign;
  const out = new Uint8Array(44 + dataBytes);
  const view = new DataView(out.buffer);
  const writeString = (offset: number, s: string) => [...s].forEach((ch, i) => view.setUint8(offset + i, ch.charCodeAt(0)));
  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, WAV_FORMAT.audioFormat, true);
  view.setUint16(22, WAV_FORMAT.channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, WAV_FORMAT.bitsPerSample, true);
  writeString(36, "data");
  view.setUint32(40, dataBytes, true);
  let offset = 44;
  for (const s of samples) {
    const clamped = Math.max(-1, Math.min(1, s));
    // Rounded, not truncated (setInt16 truncates), so a Float32 sample that is a 16-bit level keeps exactly that level.
    view.setInt16(offset, Math.round(clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff), true);
    offset += 2;
  }
  return out;
}
