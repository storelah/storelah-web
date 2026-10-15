/**
 * Browser microphone capture. `stop()` hands over exactly what MediaRecorder recorded (WebM/Opus on Chrome and Android,
 * MP4/AAC on Safari, Ogg/Opus on Firefox) the moment it ends: nothing is decoded or re-encoded on the device, so the
 * upload can start at once and is ~3-4 KB per second of speech instead of WAV's 32 KB. The server re-encodes it for
 * speech-to-text (src/lib/audio/transcode.ts). Opus at 32 kbps keeps speech intact for the transcript.
 *
 * Privacy: the microphone is opened only when the person taps to record, and closed the moment that recording ends
 * (sent or thrown away), so the browser's "microphone in use" indicator is on exactly while they are recording. It is
 * never opened ahead of time (on hover or focus) and never kept open between entries.
 */

/**
 * `level()` is the live input loudness, 0..1, for meters and animation.
 * `stop()` finishes and returns the recording; `cancel()` discards it.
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
    rec = new MediaRecorder(stream, recorderOptions());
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
          const audio = new Blob(chunks, { type: rec.mimeType || chunks.find((c): c is Blob => c instanceof Blob)?.type || "" });
          if (audio.size === 0) return reject(new Error("No audio was captured."));
          resolve(audio);
        };
        rec.stop();
      }),
  };
}

/** Speech at 32 kbps: well past what a transcript needs, and a tenth of WAV. */
const AUDIO_BITS_PER_SECOND = 32_000;

/** Opus in WebM where the browser has it (Chrome, Android, Firefox, recent Safari), else MP4/AAC, else its default. */
const PREFERRED = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4;codecs=mp4a.40.2", "audio/mp4"];

function recorderOptions(): MediaRecorderOptions {
  const mimeType = typeof MediaRecorder.isTypeSupported === "function" ? PREFERRED.find((t) => MediaRecorder.isTypeSupported(t)) : undefined;
  return { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: AUDIO_BITS_PER_SECOND };
}
