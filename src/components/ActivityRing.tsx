"use client";

/**
 * The record button's activity ring: the Animate UI radial menu as a READ-ONLY status display (`interactive={false}`),
 * showing what the agent is doing right now, for transparency. Nothing on it is clickable and it never blocks the page.
 *
 * One wedge per activity (src/lib/audio/activity.ts): Listening, Thinking, Reading your data, Saving, Replying, Fixing.
 * Every activity going on is lit at once with a gentle pulse (thinking while reading the person's data lights both);
 * the centre carries one short live line ("Saving to Expenses", "Reading Expenses…", "Replying") and, once the intent
 * model has answered, the intent split ("Question 82% · Entry 14%"). A finished state ("Saved to Expenses") holds
 * steady, then the dock lets it fade.
 */
import { AudioLines, Brain, DatabaseSearch, Ear, PencilLine, Save, type LucideIcon } from "lucide-react";
import { RadialMenu } from "@/components/animate-ui/components/community/radial-menu";
import { cn } from "@/lib/utils";
import { ACTIVITIES, ACTIVITY_LABEL, activityId, type Activity, type RingView } from "@/lib/audio/activity";

const ICONS: Record<Activity, LucideIcon> = {
  listening: Ear,
  thinking: Brain,
  reading: DatabaseSearch,
  saving: Save,
  replying: AudioLines,
  fixing: PencilLine,
};

const ITEMS = ACTIVITIES.map((a) => ({ id: activityId(a), label: ACTIVITY_LABEL[a], icon: ICONS[a] }));

/**
 * Ring geometry per variant. `full`: 208 px across, fits a 360 px phone with room on both sides (a 100 px centre).
 * `compact`: 160 px (an 80 px centre), above the voice panel or on a short screen. `inline`: 52 px, folded into the
 * voice panel's header when there is no height to spare (no centre text; the header carries the words).
 */
const GEOMETRY = {
  full: { size: 208, outerRingWidth: 8, outerGap: 6, bandWidth: 34, innerGap: 6, iconSize: 16 },
  compact: { size: 160, outerRingWidth: 6, outerGap: 4, bandWidth: 26, innerGap: 4, iconSize: 14 },
  inline: { size: 52, outerRingWidth: 3, outerGap: 2, bandWidth: 13, innerGap: 2, iconSize: 8 },
} as const;
export type RingVariant = keyof typeof GEOMETRY;
export const ACTIVITY_RING_SIZE = GEOMETRY.full.size;

export function ActivityRing({ view, variant = "full", className }: { view: RingView | null; variant?: RingVariant; className?: string }) {
  const g = GEOMETRY[variant];
  return (
    <RadialMenu
      interactive={false}
      trigger={false}
      palette="tokens"
      open={view != null}
      label={view ? `What the agent is doing: ${view.label}` : "What the agent is doing"}
      menuItems={ITEMS}
      activeIds={(view?.active ?? []).map(activityId)}
      pulse={!view?.done}
      {...g}
      // The inline ring sits flat in the panel's header: no drop shadow.
      positionerClassName={cn(variant === "inline" && "shrink-0 [&>div]:shadow-none", className)}
      center={view && variant !== "inline" ? <Centre view={view} compact={variant === "compact"} /> : null}
    />
  );
}

/** The live line, and the intent split under it (one line per intent, so it fits the 100 px centre). */
function Centre({ view, compact }: { view: RingView; compact?: boolean }) {
  const parts = view.caption ? view.caption.split(" · ") : [];
  return (
    <div className={cn("flex w-full flex-col items-center text-center", compact ? "gap-0.5 px-1" : "gap-1 px-2")}>
      <p className={cn("line-clamp-2 font-medium leading-tight text-ink", compact ? "text-[11px]" : "text-[12px]")}>{view.label}</p>
      {parts.length > 0 && (
        <p className={cn("leading-tight text-ink-3", compact ? "text-[9px]" : "text-[10px]")}>
          {parts.map((p) => (
            <span key={p} className="block whitespace-nowrap tabular-nums">
              {p}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
