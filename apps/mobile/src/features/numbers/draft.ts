// What a change has been told so far, across its screens (`poc.html` S.draft): the rows and share it opened on, what's been
// done to them, and the source it's about. It lasts until the change is saved or left.
import { create } from "zustand";

import type { ChangeOpening, DraftCommitment } from "@storelah/shared/money/draft";
import type { MonthDay } from "@storelah/shared/money/ymd";

type NumbersDraft = {
  slug: string | null;
  base: ChangeOpening | null;
  commits: DraftCommitment[];
  keep: number;
  /** The source New amount, New day or This stopped is about. */
  sourceId: string | null;
  /** Its new amount, in sen. */
  amount: number;
  day: MonthDay;
  /** The row "Fix this row" corrects. */
  fixId: string | null;
  /** Where on the app's page she came from, for "Nothing changed" to take her back. */
  origin: { view: string; table?: string } | null;
  comeFrom: (view: string, table?: string) => void;
  /** The screens of this change, for its steps. */
  path: readonly string[];
  open: (slug: string, base: ChangeOpening, path: readonly string[], fixId?: string) => void;
  forSource: (sourceId: string, day: MonthDay, path: readonly string[]) => void;
  set: (patch: Partial<Pick<NumbersDraft, "commits" | "keep" | "amount" | "day">>) => void;
  reset: () => void;
};

export const useNumbersDraft = create<NumbersDraft>()((set) => ({
  slug: null,
  base: null,
  commits: [],
  keep: 0,
  sourceId: null,
  amount: 0,
  day: 1,
  fixId: null,
  origin: null,
  comeFrom: (view, table) => set({ origin: { view, table } }),
  path: [],
  open: (slug, base, path, fixId) =>
    set({ slug, base, commits: base.commits, keep: base.keep, path, sourceId: null, amount: 0, fixId: fixId ?? null }),
  forSource: (sourceId, day, path) => set({ sourceId, day, path, fixId: null }),
  set: (patch) => set(patch),
  reset: () => set({ slug: null, base: null, commits: [], keep: 0, sourceId: null, amount: 0, path: [], fixId: null }),
}));
