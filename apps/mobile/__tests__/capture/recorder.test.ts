// The capture recorder (src/features/capture/recorder.ts): the pinned WAV options, the audio mode set while recording
// and always reset after, the microphone opened on start only, interruptions (a call, a media-services reset,
// leaving the app) reported once, and the input level from metering.
import { renderHook } from "@testing-library/react-native";
import * as Audio from "expo-audio";
import { AppState, type AppStateStatus } from "react-native";

import {
  IDLE_AUDIO_MODE,
  METER_MS,
  MicrophoneDeniedError,
  meterLevel,
  OPEN_TIMEOUT_MS,
  RECORDER_OPTIONS,
  RECORDING_AUDIO_MODE,
} from "@/features/capture/recorder-config";
import { createCaptureRecorder, useCaptureRecorder, type NativeRecorder } from "@/features/capture/recorder";

const mockDeleted: string[] = [];
const mockMissing = new Set<string>();
jest.mock("expo-file-system", () => ({
  File: jest.fn().mockImplementation((uri: string) => ({
    uri,
    get exists() {
      return !mockMissing.has(uri);
    },
    delete: () => mockDeleted.push(uri),
  })),
}));

type AudioMock = typeof Audio & {
  __setPermission(granted: boolean, canAskAgain?: boolean): void;
  __setRecorderState(key: string, value: unknown): void;
  __emitStatus(status: unknown): void;
  __recorder: unknown;
};
const audio = Audio as AudioMock;
type Mocked = "prepareToRecordAsync" | "record" | "stop" | "getStatus";
const native = audio.__recorder as Omit<NativeRecorder, Mocked> & Record<Mocked, jest.Mock>;
const setMode = Audio.setAudioModeAsync as jest.Mock;
const setActive = Audio.setIsAudioActiveAsync as jest.Mock;

let appStateHandler: ((s: AppStateStatus) => void) | null = null;
const removeAppState = jest.fn();
let appStateSpy: jest.SpyInstance | null = null;

beforeEach(() => {
  mockDeleted.length = 0;
  mockMissing.clear();
  appStateHandler = null;
  removeAppState.mockClear();
  appStateSpy = jest.spyOn(AppState, "addEventListener").mockImplementation(((
    _e: string,
    h: (s: AppStateStatus) => void,
  ) => {
    appStateHandler = h;
    return { remove: removeAppState };
  }) as unknown as typeof AppState.addEventListener);
});

afterEach(() => {
  jest.useRealTimers();
  appStateSpy?.mockRestore();
});

function make() {
  const onInterrupted = jest.fn();
  const rec = createCaptureRecorder(native);
  const detach = rec.attach({ onInterrupted });
  return { rec, onInterrupted, detach };
}

const flush = () => new Promise<void>((resolve) => setImmediate(() => resolve()));

/** The modes passed to setAudioModeAsync, in order. */
const modes = () => setMode.mock.calls.map(([m]) => m);

describe("recorder options", () => {
  it("records the server's WAV: LINEARPCM 16 kHz mono 16-bit little-endian integers, with metering", () => {
    expect(RECORDER_OPTIONS).toMatchSnapshot();
    expect(RECORDER_OPTIONS).toMatchObject({
      extension: ".wav",
      sampleRate: 16000,
      numberOfChannels: 1,
      isMeteringEnabled: true,
      ios: {
        extension: ".wav",
        sampleRate: 16000,
        outputFormat: "lpcm",
        linearPCMBitDepth: 16,
        linearPCMIsBigEndian: false,
        linearPCMIsFloat: false,
      },
    });
  });

  it("records with the session to itself and resets to playback-only mixing", () => {
    expect(RECORDING_AUDIO_MODE).toEqual({
      allowsRecording: true,
      playsInSilentMode: true,
      interruptionMode: "doNotMix",
      shouldPlayInBackground: false,
      allowsBackgroundRecording: false,
    });
    expect(IDLE_AUDIO_MODE).toMatchObject({ allowsRecording: false, interruptionMode: "mixWithOthers" });
  });

  it("maps metering dBFS to 0..1 over the last 60 dB", () => {
    expect(meterLevel(-60)).toBe(0);
    expect(meterLevel(-30)).toBe(0.5);
    expect(meterLevel(0)).toBe(1);
    expect(meterLevel(-160)).toBe(0);
    expect(meterLevel(6)).toBe(1);
    expect(meterLevel(undefined)).toBe(0);
    expect(meterLevel(Number.NEGATIVE_INFINITY)).toBe(0);
  });
});

describe("recording", () => {
  it("opens the microphone on start only, and resets the audio mode after stop", async () => {
    const { rec } = make();
    expect(native.prepareToRecordAsync).not.toHaveBeenCalled();
    expect(Audio.getRecordingPermissionsAsync).not.toHaveBeenCalled();

    await rec.start();
    expect(native.prepareToRecordAsync).toHaveBeenCalledWith(RECORDER_OPTIONS);
    expect(native.record).toHaveBeenCalledTimes(1);
    expect(modes()).toEqual([RECORDING_AUDIO_MODE]);
    expect(rec.isRecording()).toBe(true);

    audio.__setRecorderState("durationMillis", 2_400);
    const clip = await rec.stop();
    expect(native.stop).toHaveBeenCalledTimes(1);
    expect(clip).toEqual({ uri: "file:///mock/recording-1.wav", durationMs: 2_400, mime: "audio/wav" });
    expect(modes()).toEqual([RECORDING_AUDIO_MODE, IDLE_AUDIO_MODE]);
    expect(setActive).toHaveBeenLastCalledWith(false);
    expect(rec.isRecording()).toBe(false);
    expect(mockDeleted).toEqual([]);
  });

  it("records each take into a new file", async () => {
    const { rec } = make();
    await rec.start();
    const first = await rec.stop();
    await rec.start();
    const second = await rec.stop();
    expect(first?.uri).not.toBe(second?.uri);
  });

  it("asks for the microphone the first time, and refuses with a Settings hint when it is off", async () => {
    audio.__setPermission(false, true);
    const { rec } = make();
    await expect(rec.start()).rejects.toBeInstanceOf(MicrophoneDeniedError);
    expect(Audio.requestRecordingPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(native.prepareToRecordAsync).not.toHaveBeenCalled();
    expect(native.record).not.toHaveBeenCalled();
    // The session was never set for recording, so there is nothing to reset.
    expect(setMode).not.toHaveBeenCalled();

    audio.__setPermission(false, false);
    (Audio.requestRecordingPermissionsAsync as jest.Mock).mockClear();
    await expect(rec.start()).rejects.toThrow("allow it in Settings to record");
    expect(Audio.requestRecordingPermissionsAsync).not.toHaveBeenCalled();
  });

  it("resets the audio mode and deletes the file when the recorder cannot be opened", async () => {
    native.record.mockImplementationOnce(() => {
      throw new Error("RecordingDisabledException");
    });
    const { rec } = make();
    await expect(rec.start()).rejects.toThrow("it could not be opened");
    expect(modes()).toEqual([RECORDING_AUDIO_MODE, IDLE_AUDIO_MODE]);
    expect(mockDeleted).toEqual(["file:///mock/recording-1.wav"]);
    expect(rec.isRecording()).toBe(false);
    // And it can record again.
    await rec.start();
    expect(rec.isRecording()).toBe(true);
    await rec.stop();
  });

  it("gives a take up when the microphone never opens, so stop answers and the next take can start", async () => {
    jest.useFakeTimers({ doNotFake: ["setImmediate"] });
    let answer: () => void = () => {};
    native.prepareToRecordAsync.mockImplementationOnce(() => new Promise<void>((resolve) => (answer = resolve)));
    const { rec } = make();
    const started = rec.start();
    const failed = expect(started).rejects.toThrow("it could not be opened");
    const stopped = rec.stop();
    await jest.advanceTimersByTimeAsync(OPEN_TIMEOUT_MS);
    await failed;
    expect(await stopped).toBeNull();
    expect(native.record).not.toHaveBeenCalled();
    expect(rec.isRecording()).toBe(false);
    expect(modes()).toEqual([RECORDING_AUDIO_MODE, IDLE_AUDIO_MODE]);

    // The opening answers after all: its session is put back again and nothing it set up is kept.
    native.prepareToRecordAsync.mockClear();
    answer();
    await flush();
    expect(modes()).toEqual([RECORDING_AUDIO_MODE, IDLE_AUDIO_MODE, IDLE_AUDIO_MODE]);
    expect(native.record).not.toHaveBeenCalled();

    // And it records again.
    await rec.start();
    expect(rec.isRecording()).toBe(true);
    await rec.stop();
  });

  it("reports a microphone that never opens although the session reset is stuck behind it, and so does the next take", async () => {
    // Expo runs these native calls on one queue: behind an opening that never answers, nothing else answers either.
    jest.useFakeTimers({ doNotFake: ["setImmediate"] });
    native.prepareToRecordAsync.mockImplementationOnce(() => new Promise<void>(() => {}));
    setMode.mockImplementationOnce(async () => {}).mockImplementationOnce(() => new Promise<void>(() => {}));
    const { rec } = make();
    const started = rec.start();
    const failed = expect(started).rejects.toThrow("it could not be opened");
    const stopped = rec.stop();
    await jest.advanceTimersByTimeAsync(OPEN_TIMEOUT_MS);
    await failed;
    expect(await stopped).toBeNull();
    expect(modes()).toEqual([RECORDING_AUDIO_MODE, IDLE_AUDIO_MODE]);

    // The next take waits for that reset no longer than a take waits for the microphone, and never opens behind it.
    const again = rec.start();
    const failedAgain = expect(again).rejects.toThrow("it could not be opened");
    await jest.advanceTimersByTimeAsync(OPEN_TIMEOUT_MS);
    await failedAgain;
    expect(native.prepareToRecordAsync).toHaveBeenCalledTimes(1);
    expect(rec.isRecording()).toBe(false);
  });

  it("a take whose audio session answers only after it was given up never prepares a file", async () => {
    jest.useFakeTimers({ doNotFake: ["setImmediate"] });
    const { rec } = make();
    // An earlier take, sent: its file is still the recorder's until the next prepare.
    await rec.start();
    const sent = await rec.stop();
    native.prepareToRecordAsync.mockClear();
    setMode.mockClear();

    let answerMode: () => void = () => {};
    setMode.mockImplementationOnce(() => new Promise<void>((resolve) => (answerMode = resolve)));
    const started = rec.start();
    const failed = expect(started).rejects.toThrow("it could not be opened");
    await jest.advanceTimersByTimeAsync(OPEN_TIMEOUT_MS);
    await failed;

    // The session call answers after all: nothing is prepared on the shared recorder, the session is put back,
    // and the earlier take's file is left alone.
    answerMode();
    await flush();
    expect(native.prepareToRecordAsync).not.toHaveBeenCalled();
    expect(native.record).toHaveBeenCalledTimes(1);
    expect(modes()).toEqual([RECORDING_AUDIO_MODE, IDLE_AUDIO_MODE, IDLE_AUDIO_MODE]);
    expect(mockDeleted).not.toContain(sent?.uri);
    expect(rec.isRecording()).toBe(false);
  });

  it("a given-up take's late audio session never touches the take recording by then", async () => {
    jest.useFakeTimers({ doNotFake: ["setImmediate"] });
    let answerMode: () => void = () => {};
    setMode.mockImplementationOnce(() => new Promise<void>((resolve) => (answerMode = resolve)));
    const { rec } = make();
    const started = rec.start();
    const failed = expect(started).rejects.toThrow("it could not be opened");
    await jest.advanceTimersByTimeAsync(OPEN_TIMEOUT_MS);
    await failed;

    // Tapped again: this take opens and records.
    await rec.start();
    expect(rec.isRecording()).toBe(true);
    expect(native.prepareToRecordAsync).toHaveBeenCalledTimes(1);
    const live = native.uri;

    // Now the first take's session call answers: no second prepare swaps a new file in under the live take, and
    // the session it records with stays set.
    answerMode();
    await flush();
    expect(native.prepareToRecordAsync).toHaveBeenCalledTimes(1);
    expect(native.uri).toBe(live);
    expect(modes().at(-1)).toBe(RECORDING_AUDIO_MODE);
    expect(rec.isRecording()).toBe(true);

    audio.__setRecorderState("durationMillis", 1_200);
    const clip = await rec.stop();
    expect(clip).toEqual({ uri: live, durationMs: 1_200, mime: "audio/wav" });
    expect(mockDeleted).toEqual([]);
  });

  it("gives a take up when the permission check never answers", async () => {
    jest.useFakeTimers({ doNotFake: ["setImmediate"] });
    (Audio.getRecordingPermissionsAsync as jest.Mock).mockImplementationOnce(() => new Promise(() => {}));
    const { rec } = make();
    const started = rec.start();
    const failed = expect(started).rejects.toThrow("it could not be opened");
    await jest.advanceTimersByTimeAsync(OPEN_TIMEOUT_MS);
    await failed;
    expect(native.prepareToRecordAsync).not.toHaveBeenCalled();
    expect(setMode).not.toHaveBeenCalled();
    expect(rec.isRecording()).toBe(false);
  });

  it("refuses a second start while one is running", async () => {
    const { rec } = make();
    await rec.start();
    await expect(rec.start()).rejects.toThrow("already running");
    expect(native.prepareToRecordAsync).toHaveBeenCalledTimes(1);
    await rec.stop();
  });

  it("stopped while still starting: waits for it, then stops", async () => {
    const { rec } = make();
    const started = rec.start();
    const clip = await rec.stop();
    await started;
    expect(native.record).toHaveBeenCalledTimes(1);
    expect(native.stop).toHaveBeenCalledTimes(1);
    expect(clip?.uri).toBe("file:///mock/recording-1.wav");
    expect(rec.isRecording()).toBe(false);
  });

  it("stop with nothing recording is a no-op", async () => {
    const { rec } = make();
    expect(await rec.stop()).toBeNull();
    expect(native.stop).not.toHaveBeenCalled();
    expect(setMode).not.toHaveBeenCalled();
  });

  it("cancel stops, deletes the recording and resets the audio mode", async () => {
    const { rec } = make();
    await rec.start();
    await rec.cancel();
    expect(native.stop).toHaveBeenCalledTimes(1);
    expect(mockDeleted).toEqual(["file:///mock/recording-1.wav"]);
    expect(modes()).toEqual([RECORDING_AUDIO_MODE, IDLE_AUDIO_MODE]);
  });

  it("still resets the audio mode when stopping fails, and keeps no half file", async () => {
    native.stop.mockRejectedValueOnce(new Error("boom"));
    const { rec } = make();
    await rec.start();
    await expect(rec.stop()).rejects.toThrow("could not be finished");
    expect(modes()).toEqual([RECORDING_AUDIO_MODE, IDLE_AUDIO_MODE]);
    expect(mockDeleted).toEqual(["file:///mock/recording-1.wav"]);
    expect(rec.isRecording()).toBe(false);
  });

  it("retries a failed audio-mode reset when the app is active again", async () => {
    const { rec } = make();
    await rec.start();
    setMode.mockRejectedValueOnce(new Error("session busy"));
    await rec.stop();
    expect(modes()).toEqual([RECORDING_AUDIO_MODE, IDLE_AUDIO_MODE]);
    appStateHandler?.("active");
    appStateHandler?.("active");
    await flush();
    expect(modes()).toEqual([RECORDING_AUDIO_MODE, IDLE_AUDIO_MODE, IDLE_AUDIO_MODE]);
    appStateHandler?.("active");
    await flush();
    expect(setMode).toHaveBeenCalledTimes(3);
  });
});

describe("level", () => {
  it("reads metering every METER_MS while recording and falls to 0 when it stops", async () => {
    jest.useFakeTimers();
    const { rec } = make();
    const seen: number[] = [];
    const off = rec.onLevel((l) => seen.push(l));
    await rec.start();
    audio.__setRecorderState("metering", -30);
    jest.advanceTimersByTime(METER_MS);
    expect(rec.level()).toBe(0.5);
    audio.__setRecorderState("metering", -6);
    jest.advanceTimersByTime(METER_MS);
    expect(rec.level()).toBeCloseTo(0.9);
    await rec.stop();
    expect(rec.level()).toBe(0);
    expect(seen[0]).toBe(0.5);
    expect(seen.at(-1)).toBe(0);
    off();
    const count = seen.length;
    await rec.start();
    jest.advanceTimersByTime(METER_MS * 3);
    expect(seen.length).toBe(count);
    await rec.stop();
    // No timer left behind.
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe("interruptions", () => {
  it("a call pauses the recorder: reported once", async () => {
    jest.useFakeTimers();
    const { rec, onInterrupted } = make();
    await rec.start();
    jest.advanceTimersByTime(METER_MS);
    expect(onInterrupted).not.toHaveBeenCalled();
    // expo-audio pauses AVAudioRecorder on an audio-session interruption without an event.
    audio.__setRecorderState("isRecording", false);
    jest.advanceTimersByTime(METER_MS * 4);
    expect(onInterrupted).toHaveBeenCalledTimes(1);
    // The owner stops it: what was said before the call is kept.
    const clip = await rec.stop();
    expect(clip?.uri).toBe("file:///mock/recording-1.wav");
    expect(modes().at(-1)).toEqual(IDLE_AUDIO_MODE);
  });

  it("a media-services reset or a recorder error is reported", async () => {
    const { rec, onInterrupted } = make();
    await rec.start();
    rec.onStatus({ id: "r", isFinished: true, hasError: true, error: "reset", url: null, mediaServicesDidReset: true });
    rec.onStatus({ id: "r", isFinished: true, hasError: true, error: "again", url: null });
    expect(onInterrupted).toHaveBeenCalledTimes(1);
    await rec.stop();
  });

  it("after a media-services reset, the new empty file expo-audio prepared is deleted and the take kept", async () => {
    const { rec } = make();
    await rec.start();
    audio.__setRecorderState("url", "file:///mock/replacement.wav");
    const clip = await rec.stop();
    expect(clip?.uri).toBe("file:///mock/recording-1.wav");
    expect(mockDeleted).toEqual(["file:///mock/replacement.wav"]);
  });

  it("status updates outside a recording (its own stop) are not interruptions", async () => {
    const { rec, onInterrupted } = make();
    rec.onStatus({ id: "r", isFinished: true, hasError: false, error: null, url: "file:///x.wav" });
    await rec.start();
    await rec.stop();
    rec.onStatus({ id: "r", isFinished: true, hasError: false, error: null, url: "file:///x.wav" });
    expect(onInterrupted).not.toHaveBeenCalled();
  });

  it("leaving the app mid-recording is reported (not 'inactive': the permission prompt, Control Center)", async () => {
    const { rec, onInterrupted } = make();
    await rec.start();
    appStateHandler?.("inactive");
    expect(onInterrupted).not.toHaveBeenCalled();
    appStateHandler?.("background");
    appStateHandler?.("background");
    expect(onInterrupted).toHaveBeenCalledTimes(1);
    await rec.stop();
  });

  it("leaving the app while the permission prompt is up does not end the take: it opens once the prompt is answered", async () => {
    audio.__setPermission(false, true);
    let answer: (v: unknown) => void = () => {};
    (Audio.requestRecordingPermissionsAsync as jest.Mock).mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)),
    );
    const { rec, onInterrupted } = make();
    const started = rec.start();
    await flush();
    appStateHandler?.("background");
    answer({ granted: true, canAskAgain: true, status: "granted", expires: "never" });
    await started;
    expect(onInterrupted).not.toHaveBeenCalled();
    expect(native.record).toHaveBeenCalledTimes(1);
    await rec.stop();
  });

  it("leaving the app while it is still starting never opens the microphone", async () => {
    let grant: (v: unknown) => void = () => {};
    (Audio.getRecordingPermissionsAsync as jest.Mock).mockImplementationOnce(
      () => new Promise((resolve) => (grant = resolve)),
    );
    const { rec, onInterrupted } = make();
    const started = rec.start();
    appStateHandler?.("background");
    grant({ granted: true, canAskAgain: true, status: "granted", expires: "never" });
    await started;
    expect(onInterrupted).toHaveBeenCalledTimes(1);
    expect(native.record).not.toHaveBeenCalled();
    expect(rec.isRecording()).toBe(false);
    expect(await rec.stop()).toBeNull();
  });

  it("the next recording reports its own interruption", async () => {
    const { rec, onInterrupted } = make();
    await rec.start();
    appStateHandler?.("background");
    await rec.stop();
    await rec.start();
    appStateHandler?.("background");
    expect(onInterrupted).toHaveBeenCalledTimes(2);
    await rec.stop();
  });
});

describe("useCaptureRecorder", () => {
  it("records through expo-audio's recorder with the pinned options and passes status events on", async () => {
    const onInterrupted = jest.fn();
    const { result } = renderHook(() => useCaptureRecorder({ onInterrupted }));
    expect(Audio.useAudioRecorder).toHaveBeenCalledWith(RECORDER_OPTIONS, expect.any(Function));
    const rec = result.current!;
    await rec.start();
    audio.__emitStatus({ id: "r", isFinished: true, hasError: true, error: "x", url: null });
    expect(onInterrupted).toHaveBeenCalledTimes(1);
    await rec.stop();
  });

  it("unmounting mid-recording throws the recording away and resets the audio mode", async () => {
    const { result, unmount } = renderHook(() => useCaptureRecorder({ onInterrupted: () => {} }));
    await result.current!.start();
    unmount();
    await flush();
    expect(native.stop).toHaveBeenCalledTimes(1);
    expect(mockDeleted).toEqual(["file:///mock/recording-1.wav"]);
    expect(modes().at(-1)).toEqual(IDLE_AUDIO_MODE);
    expect(removeAppState).toHaveBeenCalled();
  });

  it("keeps one recorder across renders", () => {
    const { result, rerender } = renderHook(() => useCaptureRecorder({ onInterrupted: () => {} }));
    const first = result.current;
    rerender({});
    expect(result.current).toBe(first);
  });
});
