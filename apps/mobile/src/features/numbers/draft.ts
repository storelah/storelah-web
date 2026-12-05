// What a change has been told so far, across its screens (`poc.html` S.draft): the rows and savings it opened on, what's been
// done to them, and the source it's about. It lasts until the change is saved or left.
import { create } from "zustand";

import type { ChangeOpening, DraftCommitment } from "@storelah/shared/money/draft";
import type { MonthDay, Ymd } from "@storelah/shared/money/ymd";

type NumbersDraft = {
  slug: string | null;
  base: ChangeOpening | null;
  commits: DraftCommitment[];
  /** The savings each pay month, in sen (revision 10: an amount, never a share). */
  save: number;
  /** The source New amount, New day or This stopped is about. */
  sourceId: string | null;
  /** Its new amount, in sen. */
  amount: number;
  day: MonthDay;
  /** The row "Fix this row" corrects. */
  fixId: string | null;
  /** The date a change was heard to start from (a spoken change of a locked number): the When wheel opens on its pay month. */
  when: Ymd | null;
  /** The screens of this change, for its steps. */
  path: readonly string[];
  /**
   * The commitment whose own sheet the list opens on, by name: a commitment preview's Expand (round 93, board
   * `svExpand` "commit"); null for the list alone.
   */
  focus: string | null;
  open: (slug: string, base: ChangeOpening, path: readonly string[], fixId?: string, focus?: string) => void;
  forSource: (sourceId: string, day: MonthDay, path: readonly string[]) => void;
  set: (patch: Partial<Pick<NumbersDraft, "commits" | "save" | "amount" | "day" | "when">>) => void;
  reset: () => void;
};

export const useNumbersDraft = create<NumbersDraft>()((set) => ({
  slug: null,
  base: null,
  commits: [],
  save: 0,
  sourceId: null,
  amount: 0,
  day: 1,
  fixId: null,
  when: null,
  path: [],
  focus: null,
  open: (slug, base, path, fixId, focus) =>
    set({
      slug,
      base,
      commits: base.commits,
      save: base.save,
      path,
      sourceId: null,
      amount: 0,
      fixId: fixId ?? null,
      when: null,
      focus: focus ?? null,
    }),
  forSource: (sourceId, day, path) => set({ sourceId, day, path, fixId: null, when: null, focus: null }),
  set: (patch) => set(patch),
  reset: () =>
    set({
      slug: null,
      base: null,
      commits: [],
      save: 0,
      sourceId: null,
      amount: 0,
      path: [],
      fixId: null,
      when: null,
      focus: null,
    }),
}));
