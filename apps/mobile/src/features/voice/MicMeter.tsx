// Feeds the session the local mic level: LiveKit's native volume processor on the published track
// (`useTrackVolume`), loaded with the rest of LiveKit. Mounted only while the session is connected with the mic on,
// so the hook it calls never changes between renders. Draws nothing. The session sets the readings aside while the
// echo guard holds the mic (session.ts).
import { useEffect } from "react";
import type { LocalAudioTrack } from "livekit-client";

import { loadLiveKit } from "./livekit";

const useTrackVolume = (track: LocalAudioTrack) => loadLiveKit().native.useTrackVolume(track);

export function MicMeter({ track, onLevel }: { track: LocalAudioTrack; onLevel: (level: number) => void }) {
  const volume = useTrackVolume(track);
  useEffect(() => {
    onLevel(volume);
  }, [volume, onLevel]);
  return null;
}
