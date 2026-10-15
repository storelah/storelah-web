// LiveKit, loaded on first use (09-RISKS-AND-DECISIONS.md R11): the WebRTC native module exists only in a development
// or store build, never in Expo Go, so nothing here is imported at the top of a screen. `voiceAvailability()` says
// whether this binary can hold a voice session at all; `loadLiveKit()` requires @livekit/react-native, registers its
// globals once (WebRTC, the audio session's automatic configuration), sets how iOS mutes the microphone, and hands back
// livekit-client's room API.
import Constants, { ExecutionEnvironment } from "expo-constants";
import { NativeModules, Platform } from "react-native";

export type LiveKit = {
  client: typeof import("livekit-client");
  native: typeof import("@livekit/react-native");
};

export type VoiceAvailability = { ok: true } | { ok: false; reason: "expo-go" | "not-built" };

/** Expo Go ships without LiveKit's native module; a dev build made before LiveKit was added lacks it too. */
export function voiceAvailability(): VoiceAvailability {
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return { ok: false, reason: "expo-go" };
  if (!NativeModules.LivekitReactNativeModule) return { ok: false, reason: "not-built" };
  return { ok: true };
}

/** Why voice is unavailable, in words. */
export function unavailableText(a: VoiceAvailability): string | null {
  if (a.ok) return null;
  return a.reason === "expo-go"
    ? "Voice sessions need the Storelah app itself; Expo Go can't open them."
    : "This build of the app has no voice support.";
}

let loaded: LiveKit | null = null;

export function loadLiveKit(): LiveKit {
  if (loaded) return loaded;
  // Required here, not imported at the top: the modules touch native code as soon as they load.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const native = require("@livekit/react-native") as LiveKit["native"];
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const client = require("livekit-client") as LiveKit["client"];
  native.registerGlobals();
  // A muted track mutes the audio engine's input on iOS, and the echo guard mutes around every line the phone speaks
  // (session.ts). The default way (voice processing) plays the system's mute and unmute sounds each time; the input
  // mixer mutes fast and silently, the engine kept running. Process-wide, so set once, before any session connects.
  if (Platform.OS === "ios") {
    void native.AudioDeviceModule.setMuteMode(native.AudioEngineMuteMode.InputMixer).catch(() => {});
  }
  loaded = { client, native };
  return loaded;
}

/** Test hook: forget the loaded modules. */
export function __resetLiveKit() {
  loaded = null;
}
