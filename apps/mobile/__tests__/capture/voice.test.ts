// The dock's voice adapter (src/features/capture/voice.ts): a finished recording is filed into the capture queue by its
// path, a thrown-away one is deleted, and nothing is filed for a recording that never started or a signed-out user.
import type { CaptureQueue } from "@storelah/shared/capture/queue-core";

import type { CaptureRecorder } from "@/features/capture/recorder-config";
import { dockRecorder } from "@/features/capture/voice";

function recorder(clip: Awaited<ReturnType<CaptureRecorder["stop"]>> = null) {
  const off = jest.fn();
  return {
    start: jest.fn(async () => {}),
    stop: jest.fn(async () => clip),
    cancel: jest.fn(async () => {}),
    isRecording: jest.fn(() => false),
    level: jest.fn(() => 0),
    onLevel: jest.fn(() => off),
    off,
  } satisfies CaptureRecorder & { off: jest.Mock };
}

const queue = () => ({ submit: jest.fn(async () => {}) }) as unknown as CaptureQueue & { submit: jest.Mock };

const clip = { uri: "file:///docs/rec-1.wav", durationMs: 2400, mime: "audio/wav" as const };

describe("dockRecorder", () => {
  it("files a sent recording by its path into the open app", async () => {
    const rec = recorder(clip);
    const q = queue();
    const dock = dockRecorder(rec, q);
    await dock.start();
    expect(rec.start).toHaveBeenCalledTimes(1);
    await dock.finish(true, "app-1");
    expect(rec.stop).toHaveBeenCalledTimes(1);
    expect(q.submit).toHaveBeenCalledWith({
      kind: "voice",
      file: { uri: "file:///docs/rec-1.wav", type: "audio/wav" },
      appId: "app-1",
    });
  });

  it("leaves appId out with no app open", async () => {
    const q = queue();
    await dockRecorder(recorder(clip), q).finish(true, null);
    expect(q.submit).toHaveBeenCalledWith({ kind: "voice", file: { uri: clip.uri, type: "audio/wav" } });
  });

  it("deletes a discarded recording and files nothing", async () => {
    const rec = recorder(clip);
    const q = queue();
    await dockRecorder(rec, q).finish(false, "app-1");
    expect(rec.cancel).toHaveBeenCalledTimes(1);
    expect(rec.stop).not.toHaveBeenCalled();
    expect(q.submit).not.toHaveBeenCalled();
  });

  it("files nothing when the recording never started, or when no one is signed in", async () => {
    const q = queue();
    await dockRecorder(recorder(null), q).finish(true, null);
    expect(q.submit).not.toHaveBeenCalled();

    const rec = recorder(clip);
    await dockRecorder(rec, null).finish(true, "app-1");
    expect(rec.cancel).toHaveBeenCalledTimes(1);
    expect(rec.stop).not.toHaveBeenCalled();
  });

  it("passes the recorder's level through, with its unsubscribe", () => {
    const rec = recorder();
    const cb = jest.fn();
    const off = dockRecorder(rec, queue()).onLevel?.(cb);
    expect(rec.onLevel).toHaveBeenCalledWith(cb);
    expect(off).toBe(rec.off);
  });

  it("lets a failed stop reach the dock (it says the entry was not saved)", async () => {
    const rec = recorder(clip);
    rec.stop.mockRejectedValueOnce(new Error("the recording could not be finished"));
    const q = queue();
    await expect(dockRecorder(rec, q).finish(true, null)).rejects.toThrow("could not be finished");
    expect(q.submit).not.toHaveBeenCalled();
  });
});
