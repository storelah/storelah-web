// Storelah's seeded template specs (the web's src/lib/templates/defaults.ts), loaded at run time: that file imports only
// this package at run time, so tsx runs it here, while a static import would pull the web's "@/..." paths into this
// package's type-check.
import type { TemplateSpec } from "../src/templates/spec";

export type Seeded = { slug: string; spec: TemplateSpec };

const DEFAULTS = "../../../src/lib/templates/defaults.ts";

export async function seededSpecs(): Promise<Seeded[]> {
  const mod = (await import(DEFAULTS)) as { DEFAULT_TEMPLATES: Seeded[] };
  return mod.DEFAULT_TEMPLATES;
}
