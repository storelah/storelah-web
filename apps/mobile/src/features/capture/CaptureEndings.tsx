// What the dock does once a capture ends in something other than an entry added (round 76, v99; founder, 1 Dec), for
// a capture made here and now (never one reported late):
//
//  - `no_place` (words that fit none of the apps): the card goes after Understanding and "Where should this go?" opens
//    (WhereSheet.tsx);
//  - `changed` (a spoken change made): its values are marked for the wash (change-wash.tsx) and the undo ring offers to
//    take "Changed" back (features/shell/UndoRing.tsx, 4 s), sending the values from before back (PATCH
//    /api/records/:id). A change from a preview's mic lands on that preview, which redraws in place; one the dock mic
//    heard opens that entry's preview over the page;
//  - `change_locked` (a change aimed at a locked number: a commitment, the savings plan): nothing changed; the card goes
//    and that number's own checked Change step opens with what was heard filled in (LockedChange, lockedPrefill: the
//    commitment found by its row's id, its amount, day and end, the plan's savings, and the pay month either starts
//    from). Nothing changes until it is confirmed there. When nothing heard has a place there, the step opens anyway
//    and a toast says what was heard.
//
// A refused change (`change_refused`) stays on its card, in amber, saying why (unsavedOf).
import { useRouter } from "expo-router";
import { useCallback, useEffect } from "react";
import { create } from "zustand";

import { captureOutcome, type ChangedEntry } from "@storelah/shared/capture/held-reason";
import type { CommandFacts } from "@storelah/shared/money/commands";
import { openChange, type ChangeOpening, type DraftCommitment } from "@storelah/shared/money/draft";
import { nameKey } from "@storelah/shared/money/schedule";
import type { MonthDay, Ymd } from "@storelah/shared/money/ymd";
import type { TemplateEngine } from "@storelah/shared/templates/spec";

import { changePath } from "@/features/numbers/open-change";
import { useNumbersDraft } from "@/features/numbers/draft";
import { useFlowToast } from "@/features/numbers/FlowToast";
import { EntryDrawer } from "@/features/record/RowDrawer";
import { useUndo } from "@/features/shell/UndoRing";
import { failureText } from "@/lib/api/client";
import { useAppBundle } from "@/lib/api/queries/apps";
import { useMoneyFacts } from "@/lib/api/queries/money";
import { useUpdateRecord } from "@/lib/api/queries/records";
import { LINKS } from "@/lib/links";
import { haptic } from "@/ui/haptics";
import { LookProvider, lookOf } from "@/ui/tokens";

import { markChange } from "./change-wash";
import { dismissCard } from "./JobCardStack";
import type { CaptureCard } from "./queue";
import { WhereSheet } from "./WhereSheet";

/** What a voice change says as it lands (board svApply). */
export const CHANGED = "Changed";

/** Cards whose ending was acted on (by key), so a card drawn again never opens its sheet twice. */
const acted = new Set<string>();

/** A locked change to open, with the words it was heard in (said in a toast when none of it has a place there). */
type Locked = { change: ChangedEntry; heard: string };
/** What is open for an ending: the words "Where should this go?" asks about, a changed entry's preview, a locked change. */
type Open = { where: string | null; opened: ChangedEntry | null; locked: Locked | null };
const NONE: Open = { where: null, opened: null, locked: null };
export const useCaptureEndings = create<Open & { set: (patch: Partial<Open>) => void }>()((set) => ({
  ...NONE,
  set: (patch) => set(patch),
}));

/** Forgets what was acted on and closes what is open (tests). */
export function resetCaptureEndings(): void {
  acted.clear();
  useCaptureEndings.setState(NONE);
}

/** The ending a live card calls for, or null: only a card that ended here and now, with its capture's view. */
export function endingOf(card: CaptureCard): "where" | "changed" | "locked" | null {
  if (card.late || !card.result || (card.state !== "filed" && card.state !== "failed")) return null;
  switch (card.result.outcome ?? captureOutcome(card.result.capture)) {
    case "no_place":
      return "where";
    case "changed":
      return card.result.changed ? "changed" : null;
    case "change_locked":
      return card.result.changed ? "locked" : null;
    default:
      return null;
  }
}

export function CaptureEndings({
  cards,
  onDismiss,
}: {
  cards: readonly CaptureCard[];
  onDismiss: (key: string) => void;
}) {
  const { where, opened, locked, set } = useCaptureEndings();
  const say = useFlowToast((s) => s.say);
  const offerUndo = useUndo((s) => s.offerUndo);
  const update = useUpdateRecord();

  const undo = useCallback(
    (c: ChangedEntry) => {
      update
        .mutateAsync({ id: c.recordId, collectionId: c.collectionId, data: { ...c.before } })
        .catch((e: unknown) => {
          haptic.error();
          say(failureText(e));
        });
    },
    [update, say],
  );

  useEffect(() => {
    for (const card of cards) {
      const ending = endingOf(card);
      if (!ending || acted.has(card.key)) continue;
      acted.add(card.key);
      const view = card.result!;
      if (ending === "where") {
        // The card goes after Understanding: the sheet asks instead.
        dismissCard(card.key, onDismiss);
        set({ where: card.heard.trim() || view.transcript || view.capture.transcript });
      } else if (ending === "changed") {
        const c = view.changed!;
        markChange(c.recordId, c.before);
        offerUndo(CHANGED, () => undo(c));
        // Heard by the dock mic: its entry's preview opens over the page. From a preview's mic it is already open.
        if (!card.recordId) set({ opened: c });
      } else {
        dismissCard(card.key, onDismiss);
        set({
          locked: {
            change: view.changed!,
            heard: card.heard.trim() || view.transcript || view.capture.transcript || "",
          },
        });
      }
    }
  }, [cards, onDismiss, offerUndo, undo, set]);

  return (
    <>
      {/* Keyed by its words: a later capture's words open it afresh, on the choice. */}
      {where !== null ? <WhereSheet key={where} words={where} onClose={() => set({ where: null })} /> : null}
      {opened ? <ChangedPreview change={opened} onClose={() => set({ opened: null })} /> : null}
      {locked ? (
        <LockedChange change={locked.change} heard={locked.heard} onDone={() => set({ locked: null })} />
      ) : null}
    </>
  );
}

/** The entry a dock change changed, its preview opened over the page once its app's bundle is here. */
function ChangedPreview({ change, onClose }: { change: ChangedEntry; onClose: () => void }) {
  const bundle = useAppBundle(change.appSlug).data;
  const table = bundle?.collections.find((c) => c.id === change.collectionId)?.key;
  if (!bundle || !table) return null;
  return (
    <LookProvider look={lookOf(bundle.app.templateSlug)}>
      <EntryDrawer bundle={bundle} table={table} target={{ kind: "row", id: change.recordId }} onClose={onClose} />
    </LookProvider>
  );
}

/** What a locked change fills in on its step (`filled` false: nothing heard has a place there). */
export type LockedPrefill = { commits?: DraftCommitment[]; save?: number; when?: Ymd; filled: boolean };

const isYmd = (v: unknown): v is Ymd => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const monthDay = (v: unknown): MonthDay | null => {
  if (v === "last") return "last";
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d{1,2}$/.test(v.trim()) ? Number(v) : NaN;
  return Number.isInteger(n) && n >= 1 && n <= 31 ? n : null;
};

/**
 * What a change heard for a locked number fills in on that number's Change step, over what the step opens on (`base`,
 * openChange): for a commitment, the one whose row the change names (by its id, never its name: two rows of one name
 * are one commitment), its new amount, day and end; for the plan, its new savings in RM (sen in the draft); and for
 * either, the pay month the change starts from (`when`, the When wheel's first pick). Only what changed.
 */
export function lockedPrefill(
  change: ChangedEntry,
  facts: Pick<CommandFacts, "commitments">,
  base: ChangeOpening,
  pick: "commits" | "save",
): LockedPrefill {
  const after = change.after;
  const when = isYmd(after.from) ? after.from : undefined;
  if (pick === "save") {
    const save = typeof after.save === "number" ? Math.round(after.save * 100) : undefined;
    return { ...(save === undefined ? {} : { save }), ...(when ? { when } : {}), filled: save !== undefined || !!when };
  }
  const row = facts.commitments.find((r) => r.id === change.recordId);
  const patch: Partial<DraftCommitment> = {};
  if (typeof after.amount === "number") patch.amount = Math.round(after.amount * 100);
  const day = monthDay(after.day);
  if (day !== null) patch.day = day;
  if ("until" in after && (after.until === null || isYmd(after.until))) patch.until = after.until;
  const key = row ? nameKey(row.what) : null;
  const found = !!key && base.commits.some((c) => nameKey(c.what) === key);
  const changes = found && Object.keys(patch).length > 0;
  return {
    ...(changes ? { commits: base.commits.map((c) => (nameKey(c.what) === key ? { ...c, ...patch } : c)) } : {}),
    ...(when && found ? { when } : {}),
    filled: changes || (!!when && found),
  };
}

/** What the toast says when nothing heard could be filled in: the words, so the person sees what to put in. */
export const heardToast = (heard: string) =>
  heard ? `Heard “${heard}”. Fill it in here.` : "Fill in the change here.";

/**
 * A change aimed at a locked number: that number's own Change step (as its Settings tile opens it, open-change.ts),
 * opened on the app's numbers with what was heard filled in (lockedPrefill). The step's own checks and confirm do the
 * rest; nothing changed before. When nothing heard has a place there, it opens all the same and says what was heard.
 */
function LockedChange({ change, heard, onDone }: { change: ChangedEntry; heard: string; onDone: () => void }) {
  const router = useRouter();
  const bundle = useAppBundle(change.appSlug);
  const facts = useMoneyFacts(change.appSlug);
  const say = useFlowToast((s) => s.say);
  const done = !!bundle.data && !!facts.data;
  const failed = (bundle.isError && !bundle.data) || (facts.isError && !facts.data);
  useEffect(() => {
    if (failed) {
      say(failureText(bundle.error ?? facts.error));
      onDone();
      return;
    }
    if (!done) return;
    const config = bundle.data!.app.config as { engine?: TemplateEngine } & Parameters<typeof changePath>[0];
    const key = bundle.data!.collections.find((c) => c.id === change.collectionId)?.key;
    const pick = key && config?.engine?.tables.plan === key ? "save" : "commits";
    const path = changePath(config, pick);
    if (!path) {
      onDone();
      return;
    }
    const draft = useNumbersDraft.getState();
    const base = openChange(facts.data!);
    draft.open(change.appSlug, base, path);
    const { filled, ...fill } = lockedPrefill(change, facts.data!, base, pick);
    draft.set(fill);
    if (!filled) say(heardToast(heard));
    router.push(LINKS.numbers(change.appSlug, path[0]));
    onDone();
    // Once, when both are here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, failed]);
  return null;
}
