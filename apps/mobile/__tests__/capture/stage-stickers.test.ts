import { STAGE_STICKERS, stageMarkOf, stickerXml } from "@/features/capture/stage-stickers";
import { STAGES } from "@/features/capture/progress";
import { CAPTURE_CARD } from "@/ui/tokens";

describe("the capture card's stage marks (round 44)", () => {
  it("shows an outbox tray Sending, a light bulb Understanding, an inbox tray Saving, and the tick once saved", () => {
    expect([0, 1, 2, STAGES].map((s) => stageMarkOf(s, STAGES))).toEqual(["send", "think", "save", "saved"]);
  });

  it("fills every sticker's tones from the card's look, in light and dark", () => {
    for (const scheme of ["light", "dark"] as const) {
      for (const kind of Object.keys(STAGE_STICKERS) as (keyof typeof STAGE_STICKERS)[]) {
        const xml = stickerXml(kind, CAPTURE_CARD[scheme].sticker);
        expect(xml).not.toMatch(/\{\w+\}/);
        expect(xml).toContain(CAPTURE_CARD[scheme].sticker.brand);
        expect(xml.startsWith('<svg viewBox="2 2 28 28"')).toBe(true);
      }
    }
  });

  it("turns Apple's system green once saved, its words in the darker green", () => {
    expect(CAPTURE_CARD.light.ok).toBe("#34c759");
    expect(CAPTURE_CARD.light.okInk).toBe("#248a3d");
    expect(CAPTURE_CARD.dark.ok).toBe("#30d158");
    expect(CAPTURE_CARD.dark.okInk).toBe("#30d158");
    const old = ["#1baf7a", "#0f7a52", "#22b582", "#4fd19e"];
    expect(Object.values(CAPTURE_CARD).flatMap((l) => [l.ok, l.okInk])).not.toEqual(expect.arrayContaining(old));
  });
});
