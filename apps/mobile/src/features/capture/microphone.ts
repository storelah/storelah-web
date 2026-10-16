// Opening the microphone for a capture, shared by both platform recorders (recorder.ts on iOS, recorder.android.ts):
// the permission, asked on a tap only and never ahead of time; how long an opening may take (OPEN_TIMEOUT_MS: Expo
// runs the native calls on one queue, so behind an opening that never answers every later call waits too); and
// deleting a take that is not kept.
//
// Android draws its permission dialog over the app and reports that as the app going to the background (iOS turns
// "inactive" for its prompt). Answering the prompt is part of the take, so the dock and the recorders check
// `askingForMicrophone()` before they end a take for leaving the app.
import { getRecordingPermissionsAsync, requestRecordingPermissionsAsync } from "expo-audio";
import { File } from "expo-file-system";

import { MicrophoneDeniedError, OPEN_TIMEOUT_MS } from "./recorder-config";

/** Deletes a recording file; one already gone (or never written) is fine. */
export function removeFile(uri: string | null) {
  if (!uri) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // Nothing to delete, or it went with the app's container: either way it is not kept.
  }
}

/** The microphone did not open in time (OPEN_TIMEOUT_MS). */
export const openTimedOut = () => new Error(`the microphone did not open within ${OPEN_TIMEOUT_MS} ms`);

/**
 * `work`'s answer, or `null` once it has taken OPEN_TIMEOUT_MS: the native call behind it may never answer. A failure
 * that comes in time is passed on.
 */
export async function inTime<T>(work: Promise<T>): Promise<{ answer: T } | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    work.then((answer) => ({ answer })),
    new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), OPEN_TIMEOUT_MS))),
  ]).finally(() => clearTimeout(timer));
}

/** Permission prompts on screen now. */
let asking = 0;

/** The system is asking the person for the microphone: its prompt is up. */
export const askingForMicrophone = () => asking > 0;

/** Asks for the microphone if it has to. Rejects with MicrophoneDeniedError when it is off. */
export async function ensureMicrophone() {
  // Only the check is timed: the prompt waits for the person.
  const checked = await inTime(getRecordingPermissionsAsync());
  if (!checked) throw openTimedOut();
  let permission = checked.answer;
  if (!permission.granted && permission.canAskAgain) {
    asking++;
    try {
      permission = await requestRecordingPermissionsAsync();
    } finally {
      asking--;
    }
  }
  if (!permission.granted) throw new MicrophoneDeniedError();
}
