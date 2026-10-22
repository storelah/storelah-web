// A card's status in its corner, in one of two quiet forms: a soft tinted pill ("1 overdue", "4-day streak") or a grey
// note with no pill ("RM 97/day").
import { StatusBadge as GlanceBadge } from "@/renderer/GlanceParts";
import { Text } from "@/ui/Text";
import { TEXT, type StatusTone } from "@/ui/tokens";

/** The status colour at 10 % behind its words in that colour, no outline, 12/16 Medium. */
export function StatusBadge({ label, tone, testID }: { label: string; tone: StatusTone; testID?: string }) {
  return (
    <GlanceBadge tone={tone} testID={testID ?? "status-badge"}>
      {label}
    </GlanceBadge>
  );
}

/** A grey 14/20 Medium note in the corner, with no pill. */
export function StatusNote({ text, testID }: { text: string; testID?: string }) {
  return (
    <Text tabular tone="ink3" style={TEXT.label} numberOfLines={1} testID={testID ?? "status-note"}>
      {text}
    </Text>
  );
}
