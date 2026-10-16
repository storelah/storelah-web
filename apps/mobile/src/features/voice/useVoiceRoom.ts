// One voice session per screen (session.ts): created on mount, rendered from its snapshot, and left (room, mic,
// speech, foreground service) when the screen unmounts.
import { useEffect, useState, useSyncExternalStore } from "react";

import { VoiceSession, type VoiceDeps } from "./session";

export function useVoiceRoom(deps?: VoiceDeps) {
  const [session] = useState(() => new VoiceSession(deps));
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  useEffect(() => () => session.dispose(), [session]);
  return { session, state };
}
