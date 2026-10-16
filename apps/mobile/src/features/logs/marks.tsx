// What a Logs entry leads with and says (web LogsFeed Lead/outcomeOf), kept in one place for the three things that
// draw it: the feed's rows, the capture detail sheet's header, and the icon legend, so the legend can never explain a
// mark the rows do not show.
import type { ReactElement } from "react";

import { AppIcon } from "@/features/apps/AppIcon";
import type { IconName } from "@/ui/Icon";
import type { Tone } from "@/ui/tokens";

import { Tile } from "./LogRow";

/** Each status as an icon shape, a tone and words, so it never rests on colour alone (web CaptureLog STATUS). */
export const STATUS: Record<string, { icon: IconName; tone: Tone; text: string }> = {
  processing: { icon: "refresh", tone: "ink3", text: "Working on it" },
  saved: { icon: "check", tone: "ok", text: "Saved" },
  confirmed: { icon: "check", tone: "ok", text: "Saved" },
  needs_confirmation: { icon: "help", tone: "warn", text: "Needs confirming" },
  failed: { icon: "close", tone: "ink3", text: "Not saved" },
  discarded: { icon: "minus", tone: "ink3", text: "Discarded" },
};

/** The parts of an entry its marks read: a Logs row, or a capture as GET /api/captures/:id gives it. */
export type MarkSubject = {
  id: string;
  status: string;
  transcript: string | null;
  appSlug: string | null;
  appName: string | null;
  appIcon: string | null;
};

export const isSaved = (c: Pick<MarkSubject, "status">) => c.status === "saved" || c.status === "confirmed";

/**
 * The entry's lead (the app it went into, else its status tile), what the lead says aloud, and the words after the
 * time (none when the app's icon already says it). `onSurface` puts the tile on the canvas colour, for a row whose own
 * background is already the surface (a highlighted row).
 */
export function describe(
  c: MarkSubject,
  onSurface = false,
  testID?: string,
): { lead: ReactElement; leadLabel: string; outcome: string } {
  const s = STATUS[c.status] ?? STATUS.failed;
  if (isSaved(c) && c.appSlug && c.appName) {
    return {
      lead: <AppIcon app={{ slug: c.appSlug, name: c.appName, icon: c.appIcon }} size={40} />,
      leadLabel: `Saved to ${c.appName}`,
      outcome: "",
    };
  }
  return {
    lead: <Tile icon={s.icon} tone={s.tone} onSurface={onSurface} testID={testID} />,
    leadLabel: s.text,
    outcome: s.text,
  };
}

/** What was heard or typed, in quotes; or what stands in for it while there is nothing. */
export function titleOf(c: Pick<MarkSubject, "transcript" | "status">) {
  if (c.transcript) return `“${c.transcript}”`;
  return c.status === "processing" ? "Listening back…" : "Nothing heard";
}
