// The rules live in the shared package; this path binds the web app's Ajv validator into lintComponent (T05b moves it).
import { lintComponent as lintWith, type RuleCollection, type RuleComponent } from "@storelah/shared/registry/rules";
import { validateComponentConfig } from "./validate";

export * from "@storelah/shared/registry/rules";

export const lintComponent = (comp: RuleComponent, collections: Map<string, RuleCollection>, where: string): string[] =>
  lintWith(comp, collections, where, validateComponentConfig);
