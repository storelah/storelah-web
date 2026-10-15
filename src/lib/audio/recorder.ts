/**
 * Browser microphone capture that produces a 16 kHz mono WAV blob.
 * MediaRecorder gives us webm/ogg, which the speech-to-text models do not accept, so the
 * recording is decoded with WebAudio, downsampled, and re-encoded as PCM WAV.
 *
 * Privacy: the microphone is opened only when the person taps to record, and closed the moment that recording ends
 * (sent or thrown away), so the browser's "microphone in use" indicator is on exactly while they are recording. It is
 * never opened ahead of time (on hover or focus) and never kept open between entries.
 */

/**
 * `level()` is the live input loudness, 0..1, for meters and animation.
 * `stop()` finishes and returns the WAV; `cancel()` discards the audio without decoding it.
 */
export type Recorder = { stop: () => Promise<Blob>; cancel: () => void; level: () => number };

/** The stream of the recording in progress, if any. */
let open: MediaStream | null = null;

/** Closes the microphone now (the recording ended, the page was hidden, or the button went away). */
export function releaseMicrophone() {
  open?.getTracks().forEach((t) => t.stop());
  open = null;
}

export async function startRecording(): Promise<Recorder> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  open = stream;
  const chunks: BlobPart[] = [];
  let rec: MediaRecorder;
  let meter: AudioContext | undefined;
  let analyser: AnalyserNode;
  try {
    rec = new MediaRecorder(stream);
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.start();
    meter = new AudioContext();
    analyser = meter.createAnalyser();
    analyser.fftSize = 512;
    meter.createMediaStreamSource(stream).connect(analyser);
  } catch (e) {
    // Could not record after all: the microphone closes again at once.
    void meter?.close().catch(() => undefined);
    stream.getTracks().forEach((t) => t.stop());
    if (open === stream) open = null;
    throw e;
  }
  const samples = new Float32Array(analyser.fftSize);

  // The recording is over: the meter and the microphone both close.
  const done = () => {
    void meter.close().catch(() => undefined);
    stream.getTracks().forEach((t) => t.stop());
    if (open === stream) open = null;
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

/**
 * The recording as 16 kHz mono WAV. This runs between the stop tap and the upload, so it is on the capture's critical
 * path: decoding into a 16 kHz OfflineAudioContext resamples while it decodes (Web Audio decodes to its context's
 * rate), with no realtime AudioContext to open and no render pass. A browser that refuses that falls back to the
 * render path below.
 */
async function toWav(input: Blob): Promise<Blob> {
  const data = await input.arrayBuffer();
  try {
    // decodeAudioData detaches the buffer it is given: the fallback keeps its own copy.
    const decoded = await new OfflineAudioContext(1, 1, TARGET_RATE).decodeAudioData(data.slice(0));
    if (decoded.sampleRate === TARGET_RATE) return encodeWav(mixToMono(decoded), TARGET_RATE);
  } catch {
    // Fall through to the render path.
  }
  return renderWav(data);
}

function mixToMono(buffer: AudioBuffer): Float32Array {
  if (buffer.numberOfChannels === 1) return buffer.getChannelData(0);
  const out = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const ch = buffer.getChannelData(c);
    for (let i = 0; i < out.length; i++) out[i] += ch[i] / buffer.numberOfChannels;
  }
  return out;
}

async function renderWav(data: ArrayBuffer): Promise<Blob> {
  const ctx = new AudioContext();
  const decoded = await ctx.decodeAudioData(data);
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
