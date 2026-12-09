// What setup has been told so far, kept across its screens. Coming in through `openSetup` starts afresh, so what was typed
// goes with leaving, and the screens on their way out keep what they show. The client key is minted once per draft, so a
// Start sent twice makes one app. An answer changed after a Start was sent (one that failed, or whose reply never came)
// mints a new key: the same key would find the app made with the old answers.
import { randomUUID } from "expo-crypto";
import type { useRouter } from "expo-router";
import { create } from "zustand";

import { DEFAULT_CURRENCY, type CurrencyCode } from "@storelah/shared/money/currency";
import { EXPENSES_SLUG, EXPENSES_START_COMMITMENTS } from "@storelah/shared/templates/expenses";
import type { Answer, ListRow } from "@storelah/shared/templates/setup";
import type { TemplateSetup } from "@storelah/shared/templates/spec";

import { LINKS } from "@/lib/links";

/** Where the day wheel opens, as the prototype's does. */
const DEFAULT_DAY = 25;

type SetupDraft = {
  slug: string | null;
  clientKey: string;
  answers: Record<string, Answer>;
  /** The currency picked under the salary (round 64): the money step's default until another is. */
  currency: CurrencyCode;
  /** A Start went out with this key. */
  sent: boolean;
  /**
   * Starts with a percent step at its default (decision 2 in the design) and Expenses' two starting commitments; the
   * savings amount waits to be picked.
   */
  begin: (slug: string, setup: TemplateSetup) => void;
  answer: (name: string, value: Answer) => void;
  pickCurrency: (code: CurrencyCode) => void;
  /** Start is sending the answers with the key. */
  markSent: () => void;
  reset: () => void;
};

/** The rows a template's list opens with: Expenses' commitments start from Rent and a car loan (round 95), others empty. */
const startingRows = (slug: string, answer: string): ListRow[] =>
  slug === EXPENSES_SLUG && answer === "commitments" ? EXPENSES_START_COMMITMENTS.map((row) => ({ ...row })) : [];

function startingAnswers(slug: string, setup: TemplateSetup): Record<string, Answer> {
  const answers: Record<string, Answer> = {};
  for (const step of setup.steps) {
    if (step.kind === "percent") answers[step.answer] = step.default;
    if (step.kind === "dayWheel") answers[step.answer] = DEFAULT_DAY;
    if (step.kind === "list") answers[step.answer] = startingRows(slug, step.answer);
  }
  return answers;
}

/** The currency setup opens on: its money step's default, else ringgit. */
const startingCurrency = (setup: TemplateSetup): CurrencyCode => {
  const step = setup.steps.find((s) => s.kind === "money" && s.currency);
  return step?.kind === "money" && step.currency ? step.currency.default : DEFAULT_CURRENCY;
};

export const useSetupDraft = create<SetupDraft>()((set, get) => ({
  slug: null,
  clientKey: "",
  answers: {},
  currency: DEFAULT_CURRENCY,
  sent: false,
  begin: (slug, setup) => {
    if (get().slug !== slug)
      set({
        slug,
        clientKey: randomUUID(),
        answers: startingAnswers(slug, setup),
        currency: startingCurrency(setup),
        sent: false,
      });
  },
  answer: (name, value) =>
    set((s) => {
      if (JSON.stringify(s.answers[name]) === JSON.stringify(value)) return s;
      return { answers: { ...s.answers, [name]: value }, ...(s.sent ? { clientKey: randomUUID(), sent: false } : {}) };
    }),
  pickCurrency: (code) =>
    set((s) =>
      s.currency === code ? s : { currency: code, ...(s.sent ? { clientKey: randomUUID(), sent: false } : {}) },
    ),
  markSent: () => set({ sent: true }),
  reset: () => set({ slug: null, clientKey: "", answers: {}, currency: DEFAULT_CURRENCY, sent: false }),
}));

/** Into a template's setup, from its first step. */
export function openSetup(router: Pick<ReturnType<typeof useRouter>, "push">, slug: string, firstStep: string) {
  useSetupDraft.getState().reset();
  router.push(LINKS.setup(slug, firstStep));
}
