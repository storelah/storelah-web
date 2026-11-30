import { MicRest } from "@/features/capture/StopFace";

/** The mic before the dock is there to record: its round glass with the blue microphone. The button around it carries the label. */
export function StaticOrb({ size }: { size: number }) {
  return <MicRest size={size} />;
}
