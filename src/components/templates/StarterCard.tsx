/**
 * Starters (Storelah's general bases: an expense tracker, a to-do list…) as compact cards: a line glyph, the name and
 * one generic line. On the Build page under "Create your table", and under the gallery's "Starters" chip. Each card
 * opens the starter's page (/templates/[slug]), where "Use as base" makes the app. No state: renders on the server.
 */
import Link from "next/link";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import {
  Book02Icon,
  CheckmarkSquare02Icon,
  Clock01Icon,
  Coffee02Icon,
  DropletIcon,
  Dumbbell01Icon,
  FireIcon,
  FavouriteIcon,
  Medicine02Icon,
  Moon02Icon,
  PiggyBankIcon,
  Restaurant01Icon,
  Table01Icon,
  Target02Icon,
  Wallet01Icon,
  Wrench01Icon,
} from "@hugeicons/core-free-icons";
import { cx } from "@/components/ui";
import type { TemplateSummary } from "@/lib/templates/templates";
import { templateHref } from "./links";

/** The seeded starters' glyphs, by slug. */
const BY_SLUG: Record<string, IconSvgElement> = {
  "expense-tracker": Wallet01Icon,
  "event-budget": Target02Icon,
  "savings-goals": PiggyBankIcon,
  "todo-list": CheckmarkSquare02Icon,
  "habit-tracker": FireIcon,
  "workout-log": Dumbbell01Icon,
  "food-log": Restaurant01Icon,
  "sleep-log": Moon02Icon,
  "water-tracker": DropletIcon,
  "medication-schedule": Medicine02Icon,
  "reading-list": Book02Icon,
  "upkeep-schedule": Wrench01Icon,
};

/** Otherwise by the app icon it carries, else a table. */
const BY_ICON: Record<string, IconSvgElement> = {
  wallet: Wallet01Icon,
  piggy_bank: PiggyBankIcon,
  target: Target02Icon,
  check: CheckmarkSquare02Icon,
  fire: FireIcon,
  dumbbell: Dumbbell01Icon,
  coffee: Coffee02Icon,
  sleep: Moon02Icon,
  heart: FavouriteIcon,
  clock: Clock01Icon,
  book: Book02Icon,
  tool: Wrench01Icon,
};

const glyphOf = (t: Pick<TemplateSummary, "slug" | "icon">) => BY_SLUG[t.slug] ?? (t.icon ? BY_ICON[t.icon] : undefined) ?? Table01Icon;

export function StarterCard({ template }: { template: Pick<TemplateSummary, "slug" | "name" | "description" | "icon"> }) {
  return (
    <Link
      href={templateHref(template.slug)}
      className="group flex flex-col gap-3 rounded-[var(--radius-lg)] bg-surface/60 p-4 text-left sm:p-5 transition-colors duration-200 outline-none hover:bg-surface focus-visible:ring-4 focus-visible:ring-surface-2"
    >
      <HugeiconsIcon icon={glyphOf(template)} size={20} strokeWidth={1.6} className="text-ink-3 transition-colors group-hover:text-ink" />
      <span className="space-y-1">
        <span className="block text-sm text-ink">{template.name}</span>
        <span className="line-clamp-2 text-xs leading-5 text-ink-3">{template.description}</span>
      </span>
    </Link>
  );
}

/** The starters as a grid: two across on a phone (twelve stacked would bury the templates below), three from md. */
export function StarterGrid({ starters, className }: { starters: Pick<TemplateSummary, "slug" | "name" | "description" | "icon">[]; className?: string }) {
  return (
    <div className={cx("grid grid-cols-2 gap-3 md:grid-cols-3", className)}>
      {starters.map((t) => (
        <StarterCard key={t.slug} template={t} />
      ))}
    </div>
  );
}
