/**
 * A template in plain words. What its page says about it (templateCopy: its story, else its "good for" line, else its
 * description, and the things to say to it), the same on the web and the Expo app. And, read off its spec so it works
 * the same for Storelah's and anyone's: the tables it makes and their columns with a simple type hint, and the overview
 * cards with their kind ("What you'll store" and "What you'll see" on the Expo app's Build preview; the build
 * model's prompt lists the cards too), and the short "Stores workouts, weigh-ins" line on a gallery card. Pure: server
 * or client.
 */
import { isComponentType, KIND } from "../registry/components";
import type { TemplateField, TemplateSpec } from "./spec";
import { CURRENCIES } from "../money/currency";

/** Components that are about entering or listing entries, not something to look at on the Overview. */
const INPUTS = new Set(["form", "table", "filter_chips"]);

/** Choices named in a hint before "…". */
const CHOICES_SHOWN = 3;

/** Each currency setup offers by its symbol (money/currency.ts), and two more the templates may name. */
const CURRENCY_SIGN: Record<string, string> = { ...Object.fromEntries(CURRENCIES.map((c) => [c.code, c.symbol])), EUR: "€", GBP: "£" };

/** "choice: chest, back, legs…", "amount in RM", "number, kg", "date": what goes in the column. `choices`: how many to name. */
export function fieldHint(f: TemplateField, choices = CHOICES_SHOWN): string {
  const o = f.options ?? {};
  switch (f.type) {
    case "select": {
      const labels = (o.choices ?? []).map((c) => c.label.toLowerCase());
      const more = labels.length > choices ? "…" : "";
      return labels.length ? `choice: ${labels.slice(0, choices).join(", ")}${more}` : "choice";
    }
    case "currency":
      return o.currency ? `amount in ${CURRENCY_SIGN[o.currency] ?? o.currency}` : "amount";
    case "number":
      return o.unit ? `number, ${o.unit}` : "number";
    case "date":
      return "date";
    case "datetime":
      return "date and time";
    case "boolean":
      return "yes or no";
    case "location":
      return "place, with a map link";
    default:
      return "text";
  }
}

export type StoredTable = {
  key: string;
  label: string;
  description: string;
  fields: { key: string; label: string; hint: string }[];
};

/** Each table with its columns in order. */
export function storedTables(spec: TemplateSpec): StoredTable[] {
  return spec.collections.map((c) => ({
    key: c.key,
    label: c.label,
    description: c.description,
    fields: c.fields.map((f) => ({ key: f.key, label: f.label, hint: fieldHint(f) })),
  }));
}

/** "workouts, weigh-ins": the tables, for a card's one line. */
export const storesLine = (spec: TemplateSpec) => spec.collections.map((c) => c.label.toLowerCase()).join(", ");

/** What a component is called on the template page: KIND, with a chart's shape and plainer names for two. */
function kindOf(c: TemplateSpec["components"][number]): string {
  if (c.type === "chart") {
    const kind = (c.config as { kind?: string }).kind;
    return kind === "pie" ? "Pie chart" : kind === "line" ? "Line chart" : "Bar chart";
  }
  if (c.type === "summary_card") return "Number";
  if (c.type === "custom") return "Designed view";
  return isComponentType(c.type) ? KIND[c.type] : c.type;
}

export type SeenCard = { title: string; kind: string };

/** The Overview's cards in page order (forms, tables and filter chips left out), and how many forms and tables there are. */
export function overviewCards(spec: TemplateSpec): { cards: SeenCard[]; forms: number; tables: number } {
  return {
    cards: spec.components.filter((c) => !INPUTS.has(c.type)).map((c) => ({ title: c.title, kind: kindOf(c) })),
    forms: spec.components.filter((c) => c.type === "form").length,
    tables: spec.components.filter((c) => c.type === "table").length,
  };
}

type Told = { description: string; goodFor: string; story: string; examples: readonly string[] };

export type TemplateCopy = {
  /**
   * The line under the byline: the description, beside a "good for" paragraph only (that says who it suits, the
   * description what it does). A story tells what the description sums up, so beside one it is left out.
   */
  lead: string | null;
  /** The paragraph under the actions: its story, else its "good for" line, else its description; empty with none. */
  story: string;
  /** "Say it like this": the things to say, in order; none hides the section. */
  examples: readonly string[];
};

/** What a template's page says about it, each fact once (docs/design/design-system.md › One fact, once). */
export function templateCopy(t: Told): TemplateCopy {
  return {
    lead: !t.story && t.goodFor && t.description ? t.description : null,
    story: t.story || t.goodFor || t.description,
    examples: t.examples,
  };
}
