// Keeps a voice session alive with the app in the background. iOS: the `audio` background mode (app.config.ts), so the
// LiveKit audio session keeps running; nothing to start. Android: a microphone foreground service with an ongoing
// notification (modules/voice-session), started once the session's microphone is open and stopped when it ends. It
// runs for voice sessions only: dock captures end when the app leaves the foreground.
import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

type VoiceSessionModule = { start(title: string, text: string): void; stop(): void };

const native = (): VoiceSessionModule | null =>
  Platform.OS === "android" ? requireOptionalNativeModule<VoiceSessionModule>("StorelahVoiceSession") : null;

let running = false;

export const sessionService = {
  start() {
    if (running) return;
    try {
      native()?.start("Voice session", "Storelah is listening. Tap to return.");
      running = true;
    } catch {
      // Without the service the session still runs while the app is open.
    }
  },
  stop() {
    if (!running) return;
    running = false;
    try {
      native()?.stop();
    } catch {}
  },
};
