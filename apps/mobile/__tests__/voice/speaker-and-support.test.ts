// The phone's voice for the agent (speaker.ts: expo-speech, the shared sentence/language/voice logic, settings in kv),
// whether this build can hold a voice session (livekit.ts: never Expo Go), the Android foreground service seam, and
// the native config a session needs (app.config.ts: background audio, the microphone service permission).
import Constants, { ExecutionEnvironment } from "expo-constants";
import * as Speech from "expo-speech";
import { NativeModules } from "react-native";
import * as LiveKit from "@livekit/react-native";

import { loadLiveKit, unavailableText, voiceAvailability, __resetLiveKit } from "@/features/voice/livekit";
import { loadSpeechSettings, NativeSpeaker, toVoiceOption } from "@/features/voice/speaker";
import { kv } from "@/lib/kv";

const speech = Speech as unknown as {
  utterances: { text: string; options: { language?: string; voice?: string } }[];
  __setVoices: (v: Speech.Voice[]) => void;
};

const flush = () => new Promise<void>((r) => setImmediate(() => r()));

describe("NativeSpeaker", () => {
  it("speaks each sentence as soon as it is complete, in its language and chosen voice", async () => {
    speech.__setVoices([
      { identifier: "en.samantha", name: "Samantha", quality: Speech.VoiceQuality.Enhanced, language: "en-US" },
      { identifier: "en.daniel", name: "Daniel", quality: Speech.VoiceQuality.Default, language: "en-GB" },
      { identifier: "ms.amira", name: "Amira", quality: Speech.VoiceQuality.Default, language: "ms-MY" },
    ]);
    const on = { speaking: jest.fn(), sample: jest.fn(), voices: jest.fn() };
    const sp = new NativeSpeaker(on, "my");
    sp.init();
    await flush();
    expect(on.voices).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ name: "Samantha (Enhanced)" })]),
    );

    sp.feed("a1", "Saved 40 to Expenses. Saya ");
    expect(speech.utterances.map((u) => u.text)).toEqual(["Saved 40 to Expenses."]);
    // Automatic: the enhanced English voice.
    expect(speech.utterances[0].options.voice).toBe("en.samantha");
    expect(on.speaking).toHaveBeenLastCalledWith(true);
    sp.feed("a1", "dah simpan untuk awak");
    sp.end("a1");
    expect(speech.utterances[1]).toMatchObject({
      text: "Saya dah simpan untuk awak",
      options: { voice: "ms.amira", language: "ms-MY" },
    });

    sp.setVoice("en", "en.daniel");
    sp.feed("a2", "Done. ");
    expect(speech.utterances[2].options.voice).toBe("en.daniel");
    expect(kv.get("storelah:voiceSpeech")).toEqual({ voices: { en: "en.daniel", ms: null }, echoGuard: true });
  });

  it("drops the rest of a cut-off segment", () => {
    const on = { speaking: jest.fn(), sample: jest.fn(), voices: jest.fn() };
    const sp = new NativeSpeaker(on, null);
    sp.feed("a1", "First sentence. ");
    expect(sp.speaking).toBe(true);
    sp.cancel();
    expect(Speech.stop).toHaveBeenCalled();
    expect(on.speaking).toHaveBeenLastCalledWith(false);
    sp.feed("a1", "Second sentence. ");
    sp.end("a1");
    expect(speech.utterances).toHaveLength(1);
  });

  it("reads stored settings back, the echo guard on unless turned off", () => {
    expect(loadSpeechSettings()).toEqual({ voices: { en: null, ms: null }, echoGuard: true });
    kv.set("storelah:voiceSpeech", { voices: { en: "x", ms: null }, echoGuard: false });
    expect(loadSpeechSettings()).toEqual({ voices: { en: "x", ms: null }, echoGuard: false });
    expect(
      toVoiceOption({ identifier: "v", name: "Karen", quality: Speech.VoiceQuality.Default, language: "en-AU" }),
    ).toEqual({ uri: "v", name: "Karen", lang: "en-AU", local: true });
  });
});

describe("voice availability", () => {
  const env = Constants as { executionEnvironment: ExecutionEnvironment };
  const initial = env.executionEnvironment;
  afterEach(() => {
    env.executionEnvironment = initial;
    delete (NativeModules as Record<string, unknown>).LivekitReactNativeModule;
    __resetLiveKit();
  });

  it("is never available in Expo Go", () => {
    env.executionEnvironment = ExecutionEnvironment.StoreClient;
    (NativeModules as Record<string, unknown>).LivekitReactNativeModule = {};
    const a = voiceAvailability();
    expect(a).toEqual({ ok: false, reason: "expo-go" });
    expect(unavailableText(a)).toMatch(/Expo Go/);
  });

  it("needs LiveKit's native module in the build", () => {
    env.executionEnvironment = ExecutionEnvironment.Standalone;
    expect(voiceAvailability()).toEqual({ ok: false, reason: "not-built" });
    (NativeModules as Record<string, unknown>).LivekitReactNativeModule = {};
    expect(voiceAvailability()).toEqual({ ok: true });
    expect(unavailableText({ ok: true })).toBeNull();
  });

  it("loads LiveKit lazily, registers its globals once and mutes the iOS microphone silently", () => {
    expect(LiveKit.registerGlobals).not.toHaveBeenCalled();
    const a = loadLiveKit();
    const b = loadLiveKit();
    expect(a).toBe(b);
    expect(LiveKit.registerGlobals).toHaveBeenCalledTimes(1);
    expect(typeof a.client.Room).toBe("function");
    // The echo guard mutes around every line the phone speaks: no system sound each time.
    expect(LiveKit.AudioDeviceModule.setMuteMode).toHaveBeenCalledTimes(1);
    expect(LiveKit.AudioDeviceModule.setMuteMode).toHaveBeenCalledWith(LiveKit.AudioEngineMuteMode.InputMixer);
  });
});

describe("background session", () => {
  it("keeps audio running in the background on iOS and declares the microphone service on Android", () => {
    const config = require("../../app.config").default({ config: {} });
    expect(config.ios.infoPlist.UIBackgroundModes).toEqual(["audio"]);
    expect(config.android.permissions).toEqual(
      expect.arrayContaining([
        "android.permission.FOREGROUND_SERVICE",
        "android.permission.FOREGROUND_SERVICE_MICROPHONE",
      ]),
    );
    expect(config.plugins).toContain("@livekit/react-native-expo-plugin");
  });

  it("starts the Android microphone service once per session and stops it", () => {
    const start = jest.fn();
    const stop = jest.fn();
    jest.isolateModules(() => {
      jest.doMock("expo", () => ({ requireOptionalNativeModule: () => ({ start, stop }) }));
      jest.replaceProperty(require("react-native").Platform, "OS", "android");
      const { sessionService } = require("@/features/voice/session-service");
      sessionService.start();
      sessionService.start();
      sessionService.stop();
      sessionService.stop();
    });
    expect(start).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledWith("Voice session", expect.any(String));
    expect(stop).toHaveBeenCalledTimes(1);
  });
});
