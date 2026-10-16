// What the capture recorder records and how it shares the phone's audio (03-ARCHITECTURE.md "Recorder (iOS)" and
// "Audio mode"), kept apart from the platform files (recorder.ts on iOS, recorder.android.ts) so both answer to the
// same contract and the options are snapshot-tested on their own.
//
// The file must be what POST /api/capture takes (src/lib/ingest/upload.ts `checkAudio`, WAV_FORMAT in @storelah/shared/capture/wav-format): RIFF/WAVE, PCM
// (format 1), 16000 Hz, 1 channel, 16-bit little-endian integers. AVAudioRecorder writes exactly that for a `.wav`
// with these LINEARPCM settings (plus an `FLLR` padding chunk before `data`, which the server skips). Anything else
// (44.1 kHz, stereo, float, WAVE_FORMAT_EXTENSIBLE) is refused with 415.
import { WAV_FORMAT } from "@storelah/shared/capture/wav-format";
import { AudioQuality, IOSOutputFormat, type AudioMode, type RecordingOptions } from "expo-audio";

/** The server's WAV (16 kHz mono PCM16), read from the same WAV_FORMAT its upload check uses. */
export const SAMPLE_RATE = WAV_FORMAT.sampleRate;
export const CHANNELS = WAV_FORMAT.channels;
export const BIT_DEPTH = WAV_FORMAT.bitsPerSample;

export const RECORDER_OPTIONS: RecordingOptions = {
  extension: ".wav",
  sampleRate: SAMPLE_RATE,
  numberOfChannels: CHANNELS,
  // The PCM rate itself (16 000 × 16 × 1); AVAudioRecorder ignores a bit rate for linear PCM.
  bitRate: SAMPLE_RATE * BIT_DEPTH * CHANNELS,
  // The orb's waveform reads the input level while recording.
  isMeteringEnabled: true,
  // Documents, not Caches: a recording waiting in the outbox must survive the system clearing caches.
  directory: "document",
  ios: {
    extension: ".wav",
    sampleRate: SAMPLE_RATE,
    outputFormat: IOSOutputFormat.LINEARPCM,
    audioQuality: AudioQuality.MAX,
    linearPCMBitDepth: BIT_DEPTH,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  // Never used: Android records through recorder.android.ts (T38b). expo-audio's Android recorder cannot write WAV.
  android: { extension: ".wav", sampleRate: SAMPLE_RATE, outputFormat: "default", audioEncoder: "default" },
  web: {},
};

/**
 * While recording: the session records, plays through the silent switch, and takes the audio to itself (music
 * pauses, so it is not recorded under the speech). No background recording: leaving the app ends the recording.
 */
export const RECORDING_AUDIO_MODE: Partial<AudioMode> = {
  allowsRecording: true,
  playsInSilentMode: true,
  interruptionMode: "doNotMix",
  shouldPlayInBackground: false,
  allowsBackgroundRecording: false,
};

/** After recording: back to playback only, mixing with other apps, so the recording leaves nothing behind. */
export const IDLE_AUDIO_MODE: Partial<AudioMode> = {
  allowsRecording: false,
  playsInSilentMode: true,
  interruptionMode: "mixWithOthers",
  shouldPlayInBackground: false,
  allowsBackgroundRecording: false,
};

/** How often the level is read while recording (20 a second; the waveform eases between readings). */
export const METER_MS = 50;
/**
 * How long the microphone may take to open once it is allowed (the audio session and the recorder; the permission
 * prompt is not counted). Past it the take is given up: an opening that never answers (the simulator while its Mac
 * has not allowed the microphone, a wedged audio daemon) must not leave the dock "recording" nothing, nor every
 * later take waiting behind it.
 */
export const OPEN_TIMEOUT_MS = 5_000;
/** The quietest level the waveform shows; anything below reads as silence (04-DESIGN-SYSTEM.md "Skia"). */
export const METER_FLOOR_DB = -60;

/** The input level 0..1 from the recorder's metering in dBFS: `clamp((dB + 60) / 60)`. No reading is silence. */
export function meterLevel(db: number | null | undefined): number {
  if (db == null || !Number.isFinite(db)) return 0;
  return Math.min(1, Math.max(0, (db - METER_FLOOR_DB) / -METER_FLOOR_DB));
}

/** A finished recording: a WAV file on this phone, waiting to be filed into the outbox (T40b). */
export type RecordedClip = { uri: string; durationMs: number; mime: "audio/wav" };

/** The microphone permission is off; the person has to turn it on in Settings. */
export class MicrophoneDeniedError extends Error {
  constructor() {
    super("allow it in Settings to record");
    this.name = "MicrophoneDeniedError";
  }
}

/**
 * One recording at a time. The microphone opens only in `start` (a tap) and closes in `stop` or `cancel`, which also
 * reset the audio mode. Leaving the app or an audio-session interruption (a call, Siri, media services reset) is
 * reported through `onInterrupted` once per recording; the owner then stops it (sent) or cancels it (thrown away).
 */
export type CaptureRecorder = {
  /** Asks for the microphone if it has to, then records. Rejects when it cannot (no permission, busy, no session). */
  start(): Promise<void>;
  /** Stops and returns the recording; null when nothing was recording (or it never started). */
  stop(): Promise<RecordedClip | null>;
  /** Stops and deletes the recording. */
  cancel(): Promise<void>;
  isRecording(): boolean;
  /** The last input level, 0..1. */
  level(): number;
  /** Runs `cb` with every level reading while recording (every METER_MS); returns the unsubscribe. */
  onLevel(cb: (level: number) => void): () => void;
};

export type RecorderCallbacks = {
  /** The recording was cut off by the system or by leaving the app: stop it now (or throw it away). */
  onInterrupted: () => void;
};

/** The hook both platform files export: a recorder, or null where this phone cannot record a WAV the server takes. */
export type UseCaptureRecorder = (callbacks: RecorderCallbacks) => CaptureRecorder | null;
