// The Android capture recorder (src/features/capture/recorder.android.ts) over @siteed/expo-audio-studio's module: the
// pinned WAV options, the microphone opened on start only and always closed again, interruptions (lost audio focus, a
// lost microphone, the module stopping, leaving the app; not the permission dialog) reported once, and the level from
// the streamed samples.
import type { RecordingConfig, StartRecordingResult } from "@siteed/expo-audio-studio";
import { act, renderHook } from "@testing-library/react-native";
import { requireOptionalNativeModule } from "expo";
import * as Audio from "expo-audio";
import { AppState, type AppStateStatus } from "react-native";

import { WAV_FORMAT } from "@storelah/shared/capture/wav-format";

import { askingForMicrophone } from "@/features/capture/microphone";
import {
  ANDROID_RECORDER_OPTIONS,
  METER_MS,
  MicrophoneDeniedError,
  OPEN_TIMEOUT_MS,
} from "@/features/capture/recorder-config";
import {
  chunkLevel,
  createCaptureRecorder,
  fileUriOf,
  useCaptureRecorder,
  type StudioModule,
} from "@/features/capture/recorder.android";

jest.mock("expo", () => ({ requireOptionalNativeModule: jest.fn() }));

const mockDeleted: string[] = [];
jest.mock("expo-file-system", () => ({
  File: jest.fn().mockImplementation((uri: string) => ({
    uri,
    exists: true,
    delete: () => mockDeleted.push(uri),
  })),
}));

type AudioMock = typeof Audio & { __setPermission(granted: boolean, canAskAgain?: boolean): void };
const audio = Audio as AudioMock;
const granted = { granted: true, canAskAgain: true, status: "granted", expires: "never" };

const FILES = "file:/data/user/0/com.storelah.app/files";
/** Where take `n` is, as this recorder hands it on (`file:///…`). */
const takeUri = (n: number) => `file:///data/user/0/com.storelah.app/files/take-${n}.wav`;

type Listener = (event: unknown) => void;

/** A stand-in for the module: one recording at a time, its events, the file each take is written to. */
function makeStudio() {
  const listeners = new Map<string, Set<Listener>>();
  let takes = 0;
  let recording = false;
  let durationMs = 2_400;
  const emit = (event: string, payload: unknown) => listeners.get(event)?.forEach((l) => l(payload));
  async function open(_options: RecordingConfig): Promise<StartRecordingResult> {
    if (recording) throw Object.assign(new Error("Recording is already in progress"), { code: "ALREADY_RECORDING" });
    recording = true;
    return {
      fileUri: `${FILES}/take-${++takes}.wav`,
      mimeType: "audio/wav",
      channels: 1,
      bitDepth: 16,
      sampleRate: 16000,
    };
  }
  const native = {
    startRecording: jest.fn(open),
    stopRecording: jest.fn(async () => {
      if (!recording) throw Object.assign(new Error("Recording is not active"), { code: "NOT_RECORDING" });
      recording = false;
      // Its cleanup says so before the stop answers.
      emit("onRecordingInterrupted", { reason: "recordingStopped", isPaused: false });
      return {
        fileUri: `${FILES}/take-${takes}.wav`,
        filename: `take-${takes}.wav`,
        durationMs,
        size: 44 + durationMs * 32,
        mimeType: "audio/wav",
        channels: 1,
        bitDepth: 16 as const,
        sampleRate: 16000 as const,
      };
    }),
    addListener: jest.fn((event: string, listener: Listener) => {
      const set = listeners.get(event) ?? new Set<Listener>();
      listeners.set(event, set);
      set.add(listener);
      return { remove: () => void set.delete(listener) };
    }),
  };
  return {
    native,
    module: native as unknown as StudioModule,
    emit,
    listening: () => [...listeners.values()].reduce((n, set) => n + set.size, 0),
    isRecording: () => recording,
    setDuration: (ms: number) => void (durationMs = ms),
    /** Holds the next opening until the returned function lets it open, as a slow or stuck module would. */
    holdNextStart() {
      let release: () => void = () => {};
      native.startRecording.mockImplementationOnce(
        (options) => new Promise((resolve, reject) => (release = () => void open(options).then(resolve, reject))),
      );
      return () => release();
    },
  };
}

let studio = makeStudio();
let appStateHandler: ((s: AppStateStatus) => void) | null = null;
let appStateSpy: jest.SpyInstance | null = null;

beforeEach(() => {
  studio = makeStudio();
  mockDeleted.length = 0;
  appStateHandler = null;
  appStateSpy = jest.spyOn(AppState, "addEventListener").mockImplementation(((
    _e: string,
    h: (s: AppStateStatus) => void,
  ) => {
    appStateHandler = h;
    return { remove: () => (appStateHandler = null) };
  }) as unknown as typeof AppState.addEventListener);
});

afterEach(() => {
  jest.useRealTimers();
  appStateSpy?.mockRestore();
});

function make() {
  const onInterrupted = jest.fn();
  const rec = createCaptureRecorder(studio.module);
  const detach = rec.attach({ onInterrupted });
  return { rec, onInterrupted, detach };
}

const flush = () => new Promise<void>((resolve) => setImmediate(() => resolve()));
const coded = (code: string) => Object.assign(new Error(code), { code });
/** A chunk of `n` samples alternating at ±`dbfs` (its RMS is that level). */
const chunk = (dbfs: number, n = 800) => Array.from({ length: n }, (_, i) => (i % 2 ? 1 : -1) * 10 ** (dbfs / 20));

describe("recorder options", () => {
  it("records the server's WAV, 16 kHz mono PCM16, in the foreground only, streaming floats for the level", () => {
    expect(ANDROID_RECORDER_OPTIONS).toEqual({
      sampleRate: WAV_FORMAT.sampleRate,
      channels: WAV_FORMAT.channels,
      encoding: "pcm_16bit",
      output: { primary: { enabled: true, format: "wav" }, compressed: { enabled: false } },
      streamFormat: "float32",
      interval: METER_MS,
      enableProcessing: false,
      keepAwake: false,
      showNotification: false,
      android: { audioFocusStrategy: "interactive" },
      autoResumeAfterInterruption: false,
      deviceDisconnectionBehavior: "pause",
    });
  });

  it("reads a chunk's level as its RMS over the last 60 dB", () => {
    expect(chunkLevel([])).toBe(0);
    expect(chunkLevel(new Float32Array(800))).toBe(0);
    expect(chunkLevel(chunk(0))).toBeCloseTo(1);
    expect(chunkLevel(chunk(-30))).toBeCloseTo(0.5);
    expect(chunkLevel(chunk(-75))).toBe(0);
    // From `from` on: the header the module streams in front of the first chunk is not sound.
    const first = [...Array<number>(22).fill(0.6), ...Array<number>(800).fill(0)];
    expect(chunkLevel(first)).toBeGreaterThan(0.3);
    expect(chunkLevel(first, 22)).toBe(0);
  });

  it("hands files on as file:/// uris", () => {
    expect(fileUriOf(`${FILES}/take-1.wav`)).toBe(takeUri(1));
    expect(fileUriOf(takeUri(1))).toBe(takeUri(1));
    expect(fileUriOf("")).toBeNull();
    expect(fileUriOf(undefined)).toBeNull();
  });
});

describe("recording", () => {
  it("opens the microphone on start only, and stops into a WAV the outbox can file", async () => {
    const { rec, onInterrupted } = make();
    expect(studio.native.startRecording).not.toHaveBeenCalled();
    expect(Audio.getRecordingPermissionsAsync).not.toHaveBeenCalled();

    await rec.start();
    expect(studio.native.startRecording).toHaveBeenCalledWith(ANDROID_RECORDER_OPTIONS);
    expect(rec.isRecording()).toBe(true);

    const clip = await rec.stop();
    expect(studio.native.stopRecording).toHaveBeenCalledTimes(1);
    expect(clip).toEqual({ uri: takeUri(1), durationMs: 2_400, mime: "audio/wav" });
    expect(rec.isRecording()).toBe(false);
    expect(studio.isRecording()).toBe(false);
    expect(mockDeleted).toEqual([]);
    // The module's own "recordingStopped" during that stop is not an interruption.
    expect(onInterrupted).not.toHaveBeenCalled();
  });

  it("records each take into a new file", async () => {
    const { rec } = make();
    await rec.start();
    const first = await rec.stop();
    await rec.start();
    const second = await rec.stop();
    expect([first?.uri, second?.uri]).toEqual([takeUri(1), takeUri(2)]);
  });

  it("takes the length from the clock when the module reports none", async () => {
    jest.useFakeTimers({ now: 10_000, doNotFake: ["setImmediate"] });
    studio.setDuration(0);
    const { rec } = make();
    await rec.start();
    jest.advanceTimersByTime(1_500);
    expect((await rec.stop())?.durationMs).toBe(1_500);
  });

  it("asks for the microphone the first time, and refuses with a Settings hint when it is off", async () => {
    audio.__setPermission(false, true);
    const { rec } = make();
    await expect(rec.start()).rejects.toBeInstanceOf(MicrophoneDeniedError);
    expect(Audio.requestRecordingPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(studio.native.startRecording).not.toHaveBeenCalled();

    audio.__setPermission(false, false);
    (Audio.requestRecordingPermissionsAsync as jest.Mock).mockClear();
    await expect(rec.start()).rejects.toThrow("allow it in Settings to record");
    expect(Audio.requestRecordingPermissionsAsync).not.toHaveBeenCalled();
    expect(askingForMicrophone()).toBe(false);
  });

  it("a permission the module finds gone is the same Settings hint", async () => {
    studio.native.startRecording.mockRejectedValueOnce(coded("PERMISSION_DENIED"));
    const { rec } = make();
    await expect(rec.start()).rejects.toBeInstanceOf(MicrophoneDeniedError);
    expect(rec.isRecording()).toBe(false);
  });

  it("fails a take the module cannot open (busy, no audio focus), and the next one records", async () => {
    studio.native.startRecording.mockRejectedValueOnce(coded("AUDIO_FOCUS_ERROR"));
    const { rec } = make();
    await expect(rec.start()).rejects.toThrow("it could not be opened");
    expect(rec.isRecording()).toBe(false);
    await rec.start();
    expect(rec.isRecording()).toBe(true);
    await rec.stop();
  });

  it("gives a take up when the microphone never opens; one that opens later is closed at once, its file deleted", async () => {
    jest.useFakeTimers({ doNotFake: ["setImmediate"] });
    const release = studio.holdNextStart();
    const { rec } = make();
    const started = rec.start();
    const failed = expect(started).rejects.toThrow("it could not be opened");
    const stopped = rec.stop();
    await jest.advanceTimersByTimeAsync(OPEN_TIMEOUT_MS);
    await failed;
    expect(await stopped).toBeNull();
    expect(rec.isRecording()).toBe(false);
    expect(studio.native.stopRecording).not.toHaveBeenCalled();

    release();
    await flush();
    expect(studio.native.stopRecording).toHaveBeenCalledTimes(1);
    expect(studio.isRecording()).toBe(false);
    expect(mockDeleted).toEqual([takeUri(1)]);

    // And it records again.
    await rec.start();
    expect(rec.isRecording()).toBe(true);
    await rec.stop();
  });

  it("refuses a second start while one is running", async () => {
    const { rec } = make();
    await rec.start();
    await expect(rec.start()).rejects.toThrow("a recording is already running");
    await rec.stop();
  });

  it("stopped while still opening: waits for it, then stops", async () => {
    const { rec } = make();
    const started = rec.start();
    const stopped = rec.stop();
    await started;
    expect(await stopped).toEqual({ uri: takeUri(1), durationMs: 2_400, mime: "audio/wav" });
    expect(studio.native.stopRecording).toHaveBeenCalledTimes(1);
  });

  it("stop with nothing recording is a no-op", async () => {
    const { rec } = make();
    expect(await rec.stop()).toBeNull();
    expect(studio.native.stopRecording).not.toHaveBeenCalled();
  });

  it("cancel stops and deletes the recording", async () => {
    const { rec } = make();
    await rec.start();
    await rec.cancel();
    expect(studio.isRecording()).toBe(false);
    expect(mockDeleted).toEqual([takeUri(1)]);
  });

  it("keeps no half file when stopping fails", async () => {
    const { rec } = make();
    await rec.start();
    studio.native.stopRecording.mockRejectedValueOnce(coded("STOP_FAILED"));
    await expect(rec.stop()).rejects.toThrow("the recording could not be finished");
    expect(mockDeleted).toEqual([takeUri(1)]);
    expect(rec.isRecording()).toBe(false);
  });
});

describe("level", () => {
  it("reads each streamed chunk while recording, not the header in front of the first, and falls to 0 at the stop", async () => {
    const { rec } = make();
    const seen: number[] = [];
    rec.onLevel((l) => seen.push(l));
    studio.emit("AudioData", { position: 0, pcmFloat32: chunk(-30) });
    expect(seen).toEqual([]);

    await rec.start();
    studio.emit("AudioData", { position: 0, pcmFloat32: [...Array<number>(22).fill(0.6), ...chunk(-75)] });
    studio.emit("AudioData", { position: 50, pcmFloat32: chunk(-30) });
    expect(rec.level()).toBeCloseTo(0.5);
    await rec.stop();
    studio.emit("AudioData", { position: 100, pcmFloat32: chunk(0) });

    expect(seen).toHaveLength(3);
    expect(seen[0]).toBe(0);
    expect(seen[1]).toBeCloseTo(0.5);
    expect(seen[2]).toBe(0);
    expect(rec.level()).toBe(0);
  });
});

describe("interruptions", () => {
  it.each(["audioFocusLoss", "phoneCall", "deviceDisconnected", "deviceSwitchFailed"])(
    "%s pauses the take: reported once",
    async (reason) => {
      const { rec, onInterrupted } = make();
      await rec.start();
      studio.emit("onRecordingInterrupted", { reason, isPaused: true });
      studio.emit("onRecordingInterrupted", { reason, isPaused: true });
      expect(onInterrupted).toHaveBeenCalledTimes(1);
      await rec.stop();
    },
  );

  it("the module stopping by itself mid-take is reported", async () => {
    const { rec, onInterrupted } = make();
    await rec.start();
    studio.emit("onRecordingInterrupted", { reason: "recordingStopped", isPaused: false });
    expect(onInterrupted).toHaveBeenCalledTimes(1);
  });

  it("focus or a microphone coming back is not an interruption, nor anything outside a take", async () => {
    const { rec, onInterrupted } = make();
    studio.emit("onRecordingInterrupted", { reason: "audioFocusLoss", isPaused: true });
    await rec.start();
    studio.emit("onRecordingInterrupted", { reason: "audioFocusGain", isPaused: false });
    studio.emit("onRecordingInterrupted", { reason: "deviceFallback", isPaused: false });
    studio.emit("onRecordingInterrupted", { reason: "deviceConnected", isPaused: false });
    await rec.stop();
    studio.emit("onRecordingInterrupted", { reason: "audioFocusLoss", isPaused: true });
    expect(onInterrupted).not.toHaveBeenCalled();
  });

  it("leaving the app mid-recording is reported", async () => {
    const { rec, onInterrupted } = make();
    await rec.start();
    appStateHandler?.("background");
    appStateHandler?.("background");
    expect(onInterrupted).toHaveBeenCalledTimes(1);
    await rec.stop();
  });

  it("the permission dialog, which Android reports as leaving the app, is not: the take records once it is answered", async () => {
    audio.__setPermission(false, true);
    let answer: (v: unknown) => void = () => {};
    (Audio.requestRecordingPermissionsAsync as jest.Mock).mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)),
    );
    const { rec, onInterrupted } = make();
    const started = rec.start();
    await flush();
    expect(askingForMicrophone()).toBe(true);
    appStateHandler?.("background");
    answer(granted);
    appStateHandler?.("active");
    await started;
    expect(askingForMicrophone()).toBe(false);
    expect(onInterrupted).not.toHaveBeenCalled();
    expect(rec.isRecording()).toBe(true);

    // Leaving for real still ends it.
    appStateHandler?.("background");
    expect(onInterrupted).toHaveBeenCalledTimes(1);
    await rec.stop();
  });

  it("leaving the app while the microphone opens closes it as soon as it is open, keeping nothing", async () => {
    const release = studio.holdNextStart();
    const { rec, onInterrupted } = make();
    const started = rec.start();
    await flush();
    expect(studio.native.startRecording).toHaveBeenCalledTimes(1);
    appStateHandler?.("background");
    expect(onInterrupted).toHaveBeenCalledTimes(1);
    release();
    await started;
    expect(rec.isRecording()).toBe(false);
    expect(studio.native.stopRecording).toHaveBeenCalledTimes(1);
    expect(studio.isRecording()).toBe(false);
    expect(mockDeleted).toEqual([takeUri(1)]);
    expect(await rec.stop()).toBeNull();
  });

  it("leaving the app before the microphone is asked for never opens it", async () => {
    let check: (v: unknown) => void = () => {};
    (Audio.getRecordingPermissionsAsync as jest.Mock).mockImplementationOnce(
      () => new Promise((resolve) => (check = resolve)),
    );
    const { rec, onInterrupted } = make();
    const started = rec.start();
    appStateHandler?.("background");
    check(granted);
    await started;
    expect(onInterrupted).toHaveBeenCalledTimes(1);
    expect(studio.native.startRecording).not.toHaveBeenCalled();
    expect(rec.isRecording()).toBe(false);
  });

  it("the next recording reports its own interruption", async () => {
    const { rec, onInterrupted } = make();
    await rec.start();
    studio.emit("onRecordingInterrupted", { reason: "audioFocusLoss", isPaused: true });
    await rec.stop();
    await rec.start();
    appStateHandler?.("background");
    expect(onInterrupted).toHaveBeenCalledTimes(2);
    await rec.stop();
  });
});

describe("useCaptureRecorder", () => {
  const nativeModule = requireOptionalNativeModule as jest.Mock;

  it("records through the module, listening only while mounted; unmounting mid-take throws it away", async () => {
    nativeModule.mockReturnValue(studio.module);
    const onInterrupted = jest.fn();
    const { result, rerender, unmount } = renderHook(() => useCaptureRecorder({ onInterrupted }));
    expect(nativeModule).toHaveBeenCalledWith("AudioStudio");
    const rec = result.current!;
    rerender({});
    expect(result.current).toBe(rec);
    expect(studio.listening()).toBe(2);

    await act(async () => rec.start());
    studio.emit("onRecordingInterrupted", { reason: "audioFocusLoss", isPaused: true });
    expect(onInterrupted).toHaveBeenCalledTimes(1);

    unmount();
    await act(flush);
    expect(studio.listening()).toBe(0);
    expect(studio.native.stopRecording).toHaveBeenCalledTimes(1);
    expect(mockDeleted).toEqual([takeUri(1)]);
  });

  it("is null without the module (Expo Go): the dock offers typing instead", () => {
    nativeModule.mockReturnValue(null);
    const { result } = renderHook(() => useCaptureRecorder({ onInterrupted: () => {} }));
    expect(result.current).toBeNull();
  });
});
