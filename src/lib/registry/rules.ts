// The rules live in the shared package and default to its validator seam; this path still passes the web Ajv validator explicitly.
import { lintComponent as lintWith, type RuleCollection, type RuleComponent } from "@storelah/shared/registry/rules";
import { validateComponentConfig } from "./validate";

export * from "@storelah/shared/registry/rules";

export const lintComponent = (comp: RuleComponent, collections: Map<string, RuleCollection>, where: string): string[] =>
  lintWith(comp, collections, where, validateComponentConfig);
