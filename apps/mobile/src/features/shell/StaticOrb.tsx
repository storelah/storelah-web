import { MicDisc, MicGlyph } from "@/features/capture/StopFace";

/** The mic before the dock is there to record: the same white disc and wave glyph. The button around it carries the label. */
export function StaticOrb({ size }: { size: number }) {
  return (
    <MicDisc size={size}>
      <MicGlyph size={size} />
    </MicDisc>
  );
}
