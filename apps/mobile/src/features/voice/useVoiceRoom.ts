// One voice session per screen (session.ts): created on mount, rendered from its snapshot, followed into the query
// cache (sync.ts), and left (room, mic, speech, foreground service) when the screen unmounts.
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, useSyncExternalStore } from "react";

import { VoiceSession, type VoiceDeps } from "./session";
import { syncVoiceSession } from "./sync";

export function useVoiceRoom(deps?: VoiceDeps) {
  const [session] = useState(() => new VoiceSession(deps));
  const queryClient = useQueryClient();
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  useEffect(() => {
    const stop = syncVoiceSession(session, queryClient);
    return () => {
      // Left first, so the session's end reaches the cache before the sync stops.
      session.dispose();
      stop();
    };
  }, [session, queryClient]);
  return { session, state };
}
