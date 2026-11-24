import { STICKER_IDS } from "@storelah/shared/brand/stickers";

import { stageMarkOf } from "@/features/capture/CaptureProgress";
import { STAGES } from "@/features/capture/progress";
import { CAPTURE_CARD, SAVED_GREEN } from "@/ui/tokens";

describe("the capture card's stage marks (round 44)", () => {
  it("shows an outbox tray Sending, a light bulb Understanding, an inbox tray Saving, and the tick once saved", () => {
    expect([0, 1, 2, STAGES].map((s) => stageMarkOf(s))).toEqual(["outbox", "bulb", "inbox", "saved"]);
    // The three are the shared Fluent stickers; Saved is no sticker (not "check"): a plain tick.
    for (const id of ["outbox", "bulb", "inbox"]) expect(STICKER_IDS).toContain(id);
  });

  it("turns Apple's system green once saved, its words in the darker green", () => {
    expect(CAPTURE_CARD.light.ok.toLowerCase()).toBe("#34c759");
    expect(CAPTURE_CARD.light.okInk.toLowerCase()).toBe("#248a3d");
    expect(CAPTURE_CARD.dark.ok.toLowerCase()).toBe("#30d158");
    expect(CAPTURE_CARD.dark.okInk.toLowerCase()).toBe("#30d158");
    // One fact, once: the card's greens are the shared saved green.
    expect(CAPTURE_CARD.light.ok).toBe(SAVED_GREEN.light.fill);
    expect(CAPTURE_CARD.dark.okInk).toBe(SAVED_GREEN.dark.ink);
    const old = ["#1baf7a", "#0f7a52", "#22b582", "#4fd19e"];
    const now = Object.values(CAPTURE_CARD).flatMap((l) => [l.ok.toLowerCase(), l.okInk.toLowerCase()]);
    for (const hex of old) expect(now).not.toContain(hex);
  });
});
