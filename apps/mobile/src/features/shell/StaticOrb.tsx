import { MicRest } from "@/features/capture/StopFace";

/**
 * The mic before the dock is there to record: its round glass with the microphone in the dock's ink. The button around
 * it carries the label.
 */
export function StaticOrb({ size }: { size: number }) {
  return <MicRest size={size} />;
}
