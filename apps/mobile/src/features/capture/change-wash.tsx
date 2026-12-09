// The values a change just moved (round 76; a hand edit's too since round 93): the entry's preview, redrawn in place or
// opened on it, rolls only those, once (round 94, the founder: "i do not like the blue temporarily bg colour"; no colour
// flash: ui/RollText.tsx slides only the characters that changed). Which ones: the preview's words now against its words
// with the values from before the change, slot by slot (the title, the amount, each line and badge by its label, View
// info's lines), so a value shown nowhere rolls nothing. A change of something View info holds opens it (RowDrawer).
import { create } from "zustand";

import type { RowViewModel } from "@/features/record/preview";

/** How long after a change its preview still rolls what it moved when it first shows (as store/row-in.ts). */
export const CHANGE_WASH_WINDOW_MS = 10_000;

/** What a change says as it lands, with Undo: a voice change's (board svApply) and, since round 93, a hand edit's. */
export const CHANGED = "Changed";

/** A change that just landed: its entry, its values before, and when. */
export type ChangeMark = { recordId: string; before: Readonly<Record<string, unknown>>; at: number };

export const useChangeWash = create<{ mark: ChangeMark | null; set: (mark: ChangeMark | null) => void }>()((set) => ({
  mark: null,
  set: (mark) => set({ mark }),
}));

/** Marks a change of `recordId` that just landed, with its values before. */
export const markChange = (recordId: string, before: Readonly<Record<string, unknown>>, at = Date.now()) =>
  useChangeWash.getState().set({ recordId, before, at });

/** The change mark of `recordId` while it is still to be rolled; else null. */
export function useChangeMark(recordId: string): ChangeMark | null {
  return useChangeWash((s) =>
    s.mark?.recordId === recordId && Date.now() - s.mark.at <= CHANGE_WASH_WINDOW_MS ? s.mark : null,
  );
}

/** A preview's slots by key: "title", "amount", and each line's, badge's and folded line's label. */
function slotsOf(model: RowViewModel): Map<string, string> {
  const slots = new Map<string, string>([
    ["title", model.title],
    ["amount", model.amount],
  ]);
  for (const line of model.rows) slots.set(`row:${line.label}`, line.text);
  for (const line of model.badges) slots.set(`badge:${line.label}`, line.text);
  for (const line of model.more) slots.set(`more:${line.label}`, line.text);
  return slots;
}

/**
 * The slots whose words differ between the preview now and as it read before the change. Round 97: View info's too (a
 * to-do's priority lives there now), so the preview opens it to show the change (RowDrawer); its times never differ,
 * as `then` is drawn with the row's own times.
 */
export function changedSlots(now: RowViewModel, then: RowViewModel): ReadonlySet<string> {
  const before = slotsOf(then);
  const out = new Set<string>();
  for (const [key, text] of slotsOf(now)) if (text && before.get(key) !== text) out.add(key);
  return out;
}

/**
 * What a preview rolls (round 94: no colour flash): each changed slot's words before the change, and the mark's time (a
 * later change of the same entry rolls again).
 */
export type PreviewRoll = { from: ReadonlyMap<string, string>; at: number };

/** The preview's roll for `mark`: its words now against `then`, the preview drawn with the values from before. */
export function previewRoll(
  mark: ChangeMark,
  now: RowViewModel,
  then: (before: Readonly<Record<string, unknown>>) => RowViewModel,
): PreviewRoll {
  const before = then(mark.before);
  const was = slotsOf(before);
  const from = new Map<string, string>();
  for (const slot of changedSlots(now, before)) from.set(slot, was.get(slot) ?? "");
  return { from, at: mark.at };
}
