// Android has no capture recorder yet: expo-audio's Android recorder writes AAC/3GP, never the 16 kHz PCM16 WAV the
// server takes (src/lib/ingest/upload.ts). T38b adds one on @siteed/expo-audio-studio once its WAV passes
// `checkAudio()`. Until then the hook answers null, so the dock hides the microphone and offers "type instead".
import type { UseCaptureRecorder } from "./recorder-config";

export const useCaptureRecorder: UseCaptureRecorder = () => null;
