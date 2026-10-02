/**
 * Browser microphone capture that produces a 16 kHz mono WAV blob.
 * MediaRecorder gives us webm/ogg, which the speech-to-text models do not accept, so the
 * recording is decoded with WebAudio, downsampled, and re-encoded as PCM WAV.
 *
 * Opening the microphone (getUserMedia) is the slow part, 100 to 500 ms, and it would eat the
 * first syllables. So the stream is kept warm: `warmMicrophone()` opens it ahead of the press
 * (on hover, focus, or right after a recording) and `startRecording()` reuses it, which makes the
 * start of a recording instant. The warm stream is released after WARM_IDLE_MS without use, so the
 * browser's "microphone in use" indicator does not stay on for long.
 */

/**
 * `level()` is the live input loudness, 0..1, for meters and animation.
 * `stop()` finishes and returns the WAV; `cancel()` discards the audio without decoding it.
 */
export type Recorder = { stop: () => Promise<Blob>; cancel: () => void; level: () => number };

const WARM_IDLE_MS = 90_000;

let warm: MediaStream | null = null;
let warming: Promise<MediaStream> | null = null;
let idleTimer: ReturnType<typeof setTimeout> | undefined;

function live(stream: MediaStream | null): stream is MediaStream {
  return !!stream && stream.getAudioTracks().some((t) => t.readyState === "live");
}

function scheduleRelease() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(releaseMicrophone, WARM_IDLE_MS);
}

/** Opens the microphone ahead of time (idempotent). Resolves when it is ready. */
export function warmMicrophone(): Promise<MediaStream> {
  if (live(warm)) {
    scheduleRelease();
    return Promise.resolve(warm);
  }
  if (!warming) {
    warming = navigator.mediaDevices
      .getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
      .then((s) => {
        warm = s;
        scheduleRelease();
        return s;
      })
      .finally(() => {
        warming = null;
      });
  }
  return warming;
}

/** Closes the warm microphone now (idle timeout, page hidden, or the user is done). */
export function releaseMicrophone() {
  clearTimeout(idleTimer);
  warm?.getTracks().forEach((t) => t.stop());
  warm = null;
}

/** True when a press would start recording with no wait. */
export function microphoneReady(): boolean {
  return live(warm);
}

export async function startRecording(): Promise<Recorder> {
  const stream = await warmMicrophone();
  clearTimeout(idleTimer); // never release while recording
  const chunks: BlobPart[] = [];
  const rec = new MediaRecorder(stream);
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.start();

  const meter = new AudioContext();
  const analyser = meter.createAnalyser();
  analyser.fftSize = 512;
  meter.createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);

  // The stream stays warm for the next entry; only the meter is closed.
  const done = () => {
    void meter.close().catch(() => undefined);
    scheduleRelease();
  };

  return {
    cancel: () => {
      rec.onstop = done;
      if (rec.state !== "inactive") rec.stop();
      else done();
    },
    level: () => {
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const v of samples) sum += v * v;
      // Speech RMS sits around 0.02-0.2; stretch it so normal talking reaches the upper half.
      return Math.min(1, Math.sqrt(sum / samples.length) * 6);
    },
    stop: () =>
      new Promise<Blob>((resolve, reject) => {
        rec.onstop = async () => {
          done();
          const audio = new Blob(chunks, { type: rec.mimeType });
          if (audio.size === 0) return reject(new Error("No audio was captured."));
          try {
            resolve(await toWav(audio));
          } catch (e) {
            reject(e);
          }
        };
        rec.stop();
      }),
  };
}

const TARGET_RATE = 16000;

async function toWav(input: Blob): Promise<Blob> {
  const ctx = new AudioContext();
  const decoded = await ctx.decodeAudioData(await input.arrayBuffer());
  await ctx.close();
  const frames = Math.ceil(decoded.duration * TARGET_RATE);
  const offline = new OfflineAudioContext(1, frames, TARGET_RATE);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start();
  const rendered = await offline.startRendering();
  return encodeWav(rendered.getChannelData(0), TARGET_RATE);
}

function encodeWav(samples: Float32Array, sampleRate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeString = (offset: number, s: string) => [...s].forEach((ch, i) => view.setUint8(offset + i, ch.charCodeAt(0)));
  writeString(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, samples.length * 2, true);
  let offset = 44;
  for (const s of samples) {
    const clamped = Math.max(-1, Math.min(1, s));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }
  return new Blob([buffer], { type: "audio/wav" });
}
