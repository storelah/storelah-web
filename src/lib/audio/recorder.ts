/**
 * Browser microphone capture that produces a 16 kHz mono WAV blob (WAV_FORMAT, the only audio POST /api/capture takes).
 * The microphone's raw samples are collected by an AudioWorklet (src/lib/audio/pcm-worklet.ts), as the phone app
 * records linear PCM, so speech-to-text never hears codec artefacts, and the browser's noise suppression and gain control
 * are off (see MIC). They are written as a WAV at the microphone's rate, which Web Audio then decodes, and so resamples,
 * to 16 kHz. A browser without AudioWorklet (or a context Safari will not start) falls back to MediaRecorder at a high
 * Opus bit rate, decoded the same way.
 *
 * Privacy: the microphone is opened only when the person taps to record, and closed the moment that recording ends
 * (sent or thrown away), so the browser's "microphone in use" indicator is on exactly while they are recording. It is
 * never opened ahead of time (on hover or focus) and never kept open between entries.
 */
import { WAV_FORMAT } from "@storelah/shared/capture/wav-format";
import { PCM_WORKLET_PROCESSOR, pcmWorkletUrl } from "@/lib/audio/pcm-worklet";
import { encodeWav, joinFrames } from "@/lib/audio/wav";

/**
 * `level()` is the live input loudness, 0..1, for meters and animation.
 * `stop()` finishes and returns the WAV; `cancel()` discards the audio without decoding it.
 */
export type Recorder = { stop: () => Promise<Blob>; cancel: () => void; level: () => number };

/**
 * As close to the raw microphone as the phone app records: the browser's noise suppression and automatic gain smear and
 * pump quiet syllables, which costs the transcription more than the room noise they remove. Echo cancellation stays on:
 * the dock is on every page, and a log's playback (Logs' mini player, an app's capture log) can still be playing when
 * someone taps record, and without it that old entry would be transcribed into the new one.
 */
const MIC: MediaTrackConstraints = { channelCount: 1, echoCancellation: true, noiseSuppression: false, autoGainControl: false };

/** How long stop() waits for the worklet to hand over its last batch (it answers within a render quantum when running). */
const FLUSH_TIMEOUT_MS = 300;
/** How long a recording waits for a suspended context to resume before falling back to MediaRecorder. */
const RESUME_TIMEOUT_MS = 250;
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/** Fallback MediaRecorder: the first container the browser records, at a bit rate well above its speech default. */
const FALLBACK_TYPES = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"];
const FALLBACK_BITS_PER_SECOND = 128_000;

/** The stream of the recording in progress, if any. */
let open: MediaStream | null = null;

/** Closes the microphone now (the recording ended, the page was hidden, or the button went away). */
export function releaseMicrophone() {
  open?.getTracks().forEach((t) => t.stop());
  open = null;
}

/** The audio half of a recording: `stop()` resolves with the bytes to decode, `cancel()` drops them. */
type Capture = { stop: () => Promise<ArrayBuffer>; cancel: () => void };

export async function startRecording(): Promise<Recorder> {
  // Made before the first await, inside the tap, so Safari lets it run.
  const ctx = new AudioContext();
  void ctx.resume().catch(() => undefined);
  // The worklet is added before the microphone opens (from a Blob URL, so it takes milliseconds, not a fetch): the
  // capture node is then connected in the same task the stream arrives in, and no leading sample is lost.
  const worklet = await (ctx.audioWorklet?.addModule(pcmWorkletUrl()).then(
    () => true,
    () => false,
  ) ?? false);
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: MIC });
  } catch (e) {
    void ctx.close().catch(() => undefined);
    throw e;
  }
  open = stream;

  // The recording is over: the audio graph and the microphone both close.
  const done = () => {
    void ctx.close().catch(() => undefined);
    stream.getTracks().forEach((t) => t.stop());
    if (open === stream) open = null;
  };

  let capture: Capture;
  let analyser: AnalyserNode;
  try {
    const source = ctx.createMediaStreamSource(stream);
    analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    capture = worklet ? pcmCapture(ctx, source) : compressedCapture(stream);
    // Safari can suspend or interrupt the context while it switches the audio session over to the microphone. A
    // context that still is not running delivers no worklet frames, so that recording falls back to MediaRecorder.
    const running = () => ctx.state === "running";
    if (worklet && !running()) {
      await Promise.race([ctx.resume().catch(() => undefined), wait(RESUME_TIMEOUT_MS)]);
      if (!running()) {
        capture.cancel();
        capture = compressedCapture(stream);
      }
    }
  } catch (e) {
    // Could not record after all: the microphone closes again at once.
    done();
    throw e;
  }
  const samples = new Float32Array(analyser.fftSize);

  return {
    cancel: () => {
      capture.cancel();
      done();
    },
    level: () => {
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const v of samples) sum += v * v;
      // Speech RMS sits around 0.02-0.2; stretch it so normal talking reaches the upper half.
      return Math.min(1, Math.sqrt(sum / samples.length) * 6);
    },
    stop: async () => {
      let audio: ArrayBuffer;
      try {
        audio = await capture.stop();
      } finally {
        done();
      }
      return toWav(audio);
    },
  };
}

/** Raw Float32 frames from the AudioWorklet, written as a PCM WAV at the context's (the microphone's) rate. */
function pcmCapture(ctx: AudioContext, source: MediaStreamAudioSourceNode): Capture {
  const node = new AudioWorkletNode(ctx, PCM_WORKLET_PROCESSOR, {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [1],
    channelCount: 1,
    channelCountMode: "explicit",
    channelInterpretation: "speakers",
  });
  const frames: Float32Array[] = [];
  let flushed: (() => void) | undefined;
  node.port.onmessage = (e: MessageEvent<Float32Array | "flushed">) => {
    if (e.data === "flushed") flushed?.();
    else frames.push(e.data);
  };
  source.connect(node);
  // The node only writes silence; wiring it to the destination keeps every browser pulling audio through it.
  node.connect(ctx.destination);
  const detach = () => {
    node.port.onmessage = null;
    source.disconnect(node);
    node.disconnect();
  };
  return {
    cancel: detach,
    stop: async () => {
      await new Promise<void>((resolve) => {
        flushed = resolve;
        node.port.postMessage("flush");
        void wait(FLUSH_TIMEOUT_MS).then(resolve);
      });
      detach();
      const pcm = joinFrames(frames);
      if (pcm.length === 0) throw new Error("No audio was captured.");
      return encodeWav(pcm, ctx.sampleRate).buffer;
    },
  };
}

/** Fallback without AudioWorklet: MediaRecorder at a high Opus bit rate (its default is tuned for calls, not transcripts). */
function compressedCapture(stream: MediaStream): Capture {
  const mimeType = FALLBACK_TYPES.find((t) => MediaRecorder.isTypeSupported?.(t));
  const rec = new MediaRecorder(stream, { ...(mimeType && { mimeType }), audioBitsPerSecond: FALLBACK_BITS_PER_SECOND });
  const chunks: BlobPart[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.start();
  return {
    cancel: () => {
      rec.ondataavailable = null;
      if (rec.state !== "inactive") rec.stop();
    },
    stop: () =>
      new Promise<ArrayBuffer>((resolve, reject) => {
        rec.onstop = () => {
          const audio = new Blob(chunks, { type: rec.mimeType });
          if (audio.size === 0) return reject(new Error("No audio was captured."));
          audio.arrayBuffer().then(resolve, reject);
        };
        rec.stop();
      }),
  };
}

const TARGET_RATE = WAV_FORMAT.sampleRate;

/**
 * The recording as 16 kHz mono WAV. This runs between the stop tap and the upload, so it is on the capture's critical
 * path: decoding into a 16 kHz OfflineAudioContext resamples while it decodes (Web Audio decodes to its context's
 * rate, through the browser's band-limited resampler), with no realtime AudioContext to open and no render pass. A
 * browser that refuses that falls back to the render path below.
 */
async function toWav(data: ArrayBuffer): Promise<Blob> {
  try {
    // decodeAudioData detaches the buffer it is given: the fallback keeps its own copy.
    const decoded = await new OfflineAudioContext(1, 1, TARGET_RATE).decodeAudioData(data.slice(0));
    if (decoded.sampleRate === TARGET_RATE) return wavBlob(mixToMono(decoded));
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
  return wavBlob(rendered.getChannelData(0));
}

const wavBlob = (samples: Float32Array) => new Blob([encodeWav(samples, TARGET_RATE)], { type: "audio/wav" });
