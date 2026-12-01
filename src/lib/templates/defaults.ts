/**
 * Storelah's default templates, seeded by scripts/templates-seed.ts (tenant_id null, author "Storelah"). Storelah lists
 * only verified templates, one at a time: today Expenses and To-do (docs/architecture/template-foundation.md, "Expenses
 * only" and "To-do"). Both are built from blocks, their specs in packages/shared/src/templates/{expenses,todo}.ts. The
 * seed takes every other Storelah template off the gallery; apps made from them keep working. Their specs live on, for
 * the tests and tools only, in agent/tests/fixtures/templates.ts. Each default is a full TemplateSpec that passes
 * lintBlueprint and the registry with no warnings.
 */
import type { TemplateCategory } from "@/lib/db/schema";
import { AINA_EXAMPLES, AINA_STORY, EXPENSES_V2 } from "@storelah/shared/templates/expenses";
import { aina, AINA_ADDED, AINA_SPENDING, TODAY } from "@storelah/shared/templates/expenses-sample";
import { LIM_EXAMPLES, LIM_STORY, TO_DO_SPEC } from "@storelah/shared/templates/todo";
import { limSample, TO_DO_TODAY } from "@storelah/shared/templates/todo-sample";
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
  spec: { ...EXPENSES_V2, preview: { today: TODAY, facts: aina(), records: { expenses: AINA_SPENDING }, added: { expenses: AINA_ADDED } } },
};

/** To-do needs no setup: "Use this template" makes it as it is. Its page draws Lim's week around 15 November. */
const lim = limSample(TO_DO_TODAY);
const todo: DefaultTemplate = {
  slug: "todo",
  name: "To-do",
  description: TO_DO_SPEC.app.description,
  goodFor: "Anyone keeping work and life to-dos in their head, who wants to see what's on each day.",
  story: LIM_STORY,
  examples: LIM_EXAMPLES,
  category: "other",
  spec: {
    ...TO_DO_SPEC,
    preview: {
      today: TO_DO_TODAY,
      records: { work: lim.work.rows, personal: lim.personal.rows },
      added: { work: lim.work.added, personal: lim.personal.added },
    },
  },
};

/** Everything the seed writes and the gallery lists, in gallery order: Expenses, then To-do. */
export const DEFAULT_TEMPLATES: DefaultTemplate[] = [finance, todo];
