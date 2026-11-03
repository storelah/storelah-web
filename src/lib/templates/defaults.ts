/**
 * Storelah's default templates, seeded by scripts/templates-seed.ts (tenant_id null, author "Storelah"). Storelah lists
 * only verified templates, one at a time: today that is Expenses alone (docs/architecture/template-foundation.md,
 * "Expenses only"). Expenses is built from blocks, its spec in packages/shared/src/templates/expenses.ts. The seed takes
 * every other Storelah template off the gallery; apps made from them keep working. Their specs live on, for the tests
 * and tools only, in agent/tests/fixtures/templates.ts. Each default is a full TemplateSpec that passes lintBlueprint
 * and the registry with no warnings.
 */
import type { TemplateCategory } from "@/lib/db/schema";
import { AINA_EXAMPLES, AINA_STORY, EXPENSES_V2 } from "@storelah/shared/templates/expenses";
import { aina, AINA_SPENDING, TODAY } from "@storelah/shared/templates/expenses-sample";
import type { TemplateSpec } from "./spec";

export type DefaultTemplate = {
  slug: string;
  name: string;
  description: string;
  /** Who or what it is for, in a line or two: its page's paragraph when it has no story. */
  goodFor: string;
  /**
   * One person's use of it in a short paragraph, told on its page in place of goodFor. None: the
   * page falls back to goodFor, then the description.
   */
  story?: string;
  /** Things to say to it, as a person would say them ("Squat 3x8 at 80"): its page's "Say it like this". None: no such section. */
  examples?: string[];
  category: TemplateCategory;
  /** A general base, not a specific case. */
  starter?: boolean;
  spec: TemplateSpec;
};

/** Expenses is the one template only setup can start (docs/design/expenses-template/README.md). Its page draws Aina's month. */
const finance: DefaultTemplate = {
  slug: "personal-finance",
  name: "Expenses",
  description: "What you can spend each day until your next payday.",
  goodFor: "Anyone paid monthly who wants to know what is left to spend today.",
  story: AINA_STORY,
  examples: AINA_EXAMPLES,
  category: "money",
  spec: { ...EXPENSES_V2, preview: { today: TODAY, facts: aina(), records: { expenses: AINA_SPENDING } } },
};

/** Everything the seed writes and the gallery lists: Expenses alone. */
export const DEFAULT_TEMPLATES: DefaultTemplate[] = [finance];
