// Expenses waits on Home as a Set up poster (round 93, the founder's 6 Dec "To-do in, Expenses after setup"): a new
// account starts with To-do (the server adds it with the workspace), and while the account has no Expenses the shelf
// leads with Expenses' poster saying "Set up", which opens its setup. Pure, so the tour's script reads it too.

/** Expenses' template (its slug is the older "personal-finance", as `lookOf` keys it) and To-do's. */
export const EXPENSES_TEMPLATE = "personal-finance" as const;
export const TODO_TEMPLATE = "todo" as const;

/** The name on the Set up poster's pill: Expenses' template's. */
export const EXPENSES_NAME = "Expenses";

/** The Set up poster's place on the shelf, as a glide names it (`landOn`): no app's slug has a colon. */
export const SET_UP_SLUG = `set-up:${EXPENSES_TEMPLATE}`;

/** What the Set up poster says where a figure goes, and what VoiceOver hears for it. */
export const SET_UP = { figure: "Set up", label: (name: string) => `Set up ${name}`, hint: "Opens its setup" } as const;

/** Whether the shelf shows the Set up poster: the apps are read (never while they load or failed) and none is Expenses. */
export const needsExpensesSetUp = (apps: readonly { templateSlug?: string | null }[] | undefined): boolean =>
  !!apps && !apps.some((a) => a.templateSlug === EXPENSES_TEMPLATE);
