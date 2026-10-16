/**
 * The web recorder's PCM helpers (src/lib/audio/wav.ts): the WAV it uploads must pass the server's own check
 * (src/lib/ingest/upload.ts `checkAudio`, WAV_FORMAT), and the samples must survive the capture worklet's batching
 * (public/pcm-capture-worklet.js) and 16-bit encoding.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { WAV_FORMAT } from "@storelah/shared/capture/wav-format";
import { checkAudio, wavSeconds } from "@/lib/ingest/upload";
import { encodeWav, joinFrames } from "@/lib/audio/wav";

const sine = (seconds: number, rate: number, hz = 440, amp = 0.5) =>
  Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / rate));

test("a 16 kHz recording is the WAV the capture upload takes", () => {
  const wav = encodeWav(sine(2.5, WAV_FORMAT.sampleRate), WAV_FORMAT.sampleRate);
  const check = checkAudio(wav);
  assert.equal(check.ok, true);
  assert.equal(check.ok && check.format, "wav");
  assert.equal(wavSeconds(wav), 2.5);
  const v = new DataView(wav.buffer);
  assert.equal(v.getUint16(20, true), WAV_FORMAT.audioFormat);
  assert.equal(v.getUint16(22, true), WAV_FORMAT.channels);
  assert.equal(v.getUint32(24, true), WAV_FORMAT.sampleRate);
  assert.equal(v.getUint16(34, true), WAV_FORMAT.bitsPerSample);
  assert.equal(wav.length, 44 + 2.5 * WAV_FORMAT.sampleRate * 2);
});

test("the microphone-rate intermediate WAV is self-consistent but is not uploadable as is (it must be resampled)", () => {
  const wav = encodeWav(sine(1, 48000), 48000);
  const v = new DataView(wav.buffer);
  assert.equal(v.getUint32(24, true), 48000);
  assert.equal(v.getUint32(28, true), 96000); // byte rate
  assert.equal(v.getUint16(32, true), 2); // block align
  assert.equal(v.getUint32(40, true), 96000); // data bytes
  assert.equal(checkAudio(wav).ok, false);
});

test("samples are written as 16-bit PCM, clamped to full scale", () => {
  const wav = encodeWav(Float32Array.from([0, 0.5, -0.5, 1, -1, 2, -2]), WAV_FORMAT.sampleRate);
  const v = new DataView(wav.buffer);
  const pcm = Array.from({ length: 7 }, (_, i) => v.getInt16(44 + i * 2, true));
  assert.deepEqual(pcm, [0, 16383, -16384, 32767, -32768, 32767, -32768]);
});

test("worklet batches join in order without gaps", () => {
  const all = sine(0.3, 48000);
  const frames = [all.slice(0, 4096), all.slice(4096, 8192), all.slice(8192)];
  assert.deepEqual(joinFrames(frames), all);
  assert.equal(joinFrames([]).length, 0);
});

/** public/pcm-capture-worklet.js, run in a sandbox with a stand-in AudioWorkletProcessor and message port. */
function loadWorklet() {
  const posted: unknown[] = [];
  let Processor: (new () => { process: (inputs: Float32Array[][]) => boolean; port: { onmessage: (() => void) | null } }) | undefined;
  class AudioWorkletProcessor {
    port = { onmessage: null as (() => void) | null, postMessage: (m: unknown) => posted.push(m) };
  }
  const source = readFileSync(join(process.cwd(), "public/pcm-capture-worklet.js"), "utf8");
  runInNewContext(source, { AudioWorkletProcessor, Float32Array, Math, registerProcessor: (name: string, cls: typeof Processor) => {
    assert.equal(name, "pcm-capture");
    Processor = cls;
  } });
  assert.ok(Processor);
  return { node: new Processor(), posted };
}

test("the capture worklet hands over every sample, in batches, and flushes the tail on request", () => {
  const { node, posted } = loadWorklet();
  const all = sine(0.2, 48000); // 9600 frames: two full 4096 batches and a 1408-frame tail
  for (let i = 0; i < all.length; i += 128) assert.equal(node.process([[all.subarray(i, i + 128)]]), true);
  assert.equal(node.process([[]]), true); // no input connected yet
  assert.equal(posted.length, 2);
  node.port.onmessage?.();
  assert.equal(posted.at(-1), "flushed");
  const batches = posted.filter((m): m is Float32Array => m instanceof Float32Array);
  assert.deepEqual(batches.map((b) => b.length), [4096, 4096, 1408]);
  assert.deepEqual(joinFrames(batches), all);
});
