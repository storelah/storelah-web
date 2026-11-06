// Storelah's template specs, loaded at run time: the web's src/lib/templates/defaults.ts (what the seed writes today:
// Expenses and To-do) and the test-only agent/tests/fixtures/templates.ts (every template Storelah has seeded, the ones it
// no longer lists among them, which people still have apps made from). Both import only this package at run time, so
// tsx runs them here, while a static import would pull the web's "@/..." paths into this package's type-check.
import type { TemplateSpec } from "../src/templates/spec";

export type Seeded = { slug: string; spec: TemplateSpec };

const DEFAULTS = "../../../src/lib/templates/defaults.ts";
const FIXTURES = "../../../agent/tests/fixtures/templates.ts";

/** Every template Storelah has seeded, in the old seed order (Gym first): the old apps' specs. */
export async function seededSpecs(): Promise<Seeded[]> {
  const mod = (await import(FIXTURES)) as { ALL_TEMPLATES: Seeded[] };
  return mod.ALL_TEMPLATES;
}

/** What the seed writes today. */
export async function defaultSpecs(): Promise<Seeded[]> {
  const mod = (await import(DEFAULTS)) as { DEFAULT_TEMPLATES: Seeded[] };
  return mod.DEFAULT_TEMPLATES;
}
