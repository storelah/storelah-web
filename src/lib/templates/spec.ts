// The template spec and its checks are pure and live in the shared package (the Expo app reads them too); this path
// stays for the web importers and passes the web's Ajv validator explicitly, as before the move.
import { checkTemplateSpec as checkWith, type SpecCheck } from "@storelah/shared/templates/spec";
import { ajvStrict } from "@/lib/registry/validate";

export * from "@storelah/shared/templates/spec";

export const checkTemplateSpec = (value: unknown): SpecCheck => checkWith(value, ajvStrict);

/** What stops `pnpm templates:seed` writing a spec: its errors, and any warning, as a default draws none. */
export function seedProblems(spec: unknown): string[] {
  const check = checkTemplateSpec(spec);
  return check.ok ? check.warnings : [...check.errors, ...check.warnings];
}
