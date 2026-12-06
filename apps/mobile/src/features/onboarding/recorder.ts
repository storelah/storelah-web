// The first-open tour's mic (round 93): the dock's own state machine, veil, drawer, waveform and "Tap to send" run as
// they always do (DockProvider takes this recorder while the tour is on), but nothing records and nothing is sent. The
// microphone is never opened, so no permission is asked; the words are the tour's script (./store.ts listen), the
// voice a made-up level; sending lands the line on the phone only (./store.ts heard).
import type { DockRecorder } from "@/features/capture/Dock";

import { heard, listen } from "./store";

/** A level for the waveform every so often: a soft voice that rises and falls. */
const LEVEL_MS = 60;
export const demoLevel = (t: number): number => 0.3 + 0.3 * Math.abs(Math.sin(t / 180)) * Math.abs(Math.sin(t / 470));

export const tourRecorder: DockRecorder = {
  start: async () => listen(),
  finish: async (send, _appId, recordId) => heard(send, recordId ?? null),
  onLevel: (cb) => {
    const from = Date.now();
    const timer = setInterval(() => cb(demoLevel(Date.now() - from)), LEVEL_MS);
    return () => clearInterval(timer);
  },
};
