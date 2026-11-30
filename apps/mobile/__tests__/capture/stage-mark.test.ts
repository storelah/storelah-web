import { checkpointMark, CHECKPOINT_MARKS, MARK_BOX, MARK_LINE } from "@/features/capture/CaptureProgress";
import { STAGES } from "@/features/capture/progress";
import { CAPTURE_CARD, SAVED_GREEN } from "@/ui/tokens";

describe("the capture card's checkpoint marks (board v92, round 68)", () => {
  it("marks each checkpoint with its own stage: an arrow up, three dots, and the tick on the last", () => {
    expect(STAGES).toBe(3);
    expect([0, 1, 2].map(checkpointMark)).toEqual(["sending", "understanding", "saved"]);
    // Phosphor Regular shapes on a 24 grid, drawn at 12 with a 1.25 line (no Fluent stickers any more).
    expect(CHECKPOINT_MARKS.sending.lines).toBe("M12 20.25V3.75M5.25 10.5 12 3.75l6.75 6.75");
    expect(CHECKPOINT_MARKS.understanding.dots).toHaveLength(3);
    expect(CHECKPOINT_MARKS.saving.lines).toBe("M12 3.75v16.5M5.25 13.5 12 20.25l6.75-6.75");
    expect(CHECKPOINT_MARKS.saved.lines).toBe("M3.75 13.5 9 18.75 21 6.75");
    expect([MARK_BOX, MARK_LINE]).toEqual([12, 1.25]);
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
