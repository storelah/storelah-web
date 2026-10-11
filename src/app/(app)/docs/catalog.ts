/**
 * What the app builder can put on an app, and what a person can start from. Three sections: the templates (whole apps
 * to adopt, from the database: Storelah's defaults, then the community's), the components (each tagged with the kind
 * it belongs to, which the page shows as a small label where the kind changes) and the app icons (one entry, no
 * branch). Nothing here repeats what an earlier entry already shows.
 * The sidebar (DocsNav) draws docSections() as a BranchedMenu and the page (page.tsx) walks the same list, so the two
 * cannot drift apart.
 */
import type { ReactNode } from "react";
import type { IconSvgElement } from "@hugeicons/react";
import {
  Analytics01Icon,
  Calendar03Icon,
  CalendarCheckIn01Icon,
  ChartDecreaseIcon,
  DashboardSquare01Icon,
  FilterHorizontalIcon,
  FilterIcon,
  FireIcon,
  GridIcon,
  KanbanIcon,
  RankingIcon,
  Target02Icon,
  Note01Icon,
  TableIcon,
} from "@hugeicons/core-free-icons";

export type DocEntry = { value: string; label: string; icon: IconSvgElement | ReactNode; kind?: string };
/** A section with entries, or a single entry of its own (`value`, no children). */
export type DocSection = { label: string; value?: string; children?: DocEntry[] };

const COMPONENTS: DocSection = {
  label: "Components",
  children: [
    { value: "form", label: "Form", icon: Note01Icon, kind: "Inputs" },
    { value: "table", label: "Table", icon: TableIcon, kind: "Inputs" },
    { value: "filter-chips", label: "Filter chips", icon: FilterHorizontalIcon, kind: "Inputs" },
    { value: "summary-card", label: "Summary card", icon: DashboardSquare01Icon, kind: "Numbers" },
    { value: "goal", label: "Goal", icon: Target02Icon, kind: "Numbers" },
    { value: "streak", label: "Streak", icon: FireIcon, kind: "Numbers" },
    { value: "leaderboard", label: "Leaderboard", icon: RankingIcon, kind: "Numbers" },
    { value: "chart", label: "Chart", icon: Analytics01Icon, kind: "Charts" },
    { value: "funnel", label: "Funnel", icon: FilterIcon, kind: "Charts" },
    { value: "heatmap", label: "Heatmap", icon: GridIcon, kind: "Charts" },
    { value: "burndown", label: "Burndown", icon: ChartDecreaseIcon, kind: "Charts" },
    { value: "calendar", label: "Calendar", icon: Calendar03Icon, kind: "Lists" },
    { value: "upcoming", label: "Upcoming", icon: CalendarCheckIn01Icon, kind: "Lists" },
    { value: "kanban", label: "Board", icon: KanbanIcon, kind: "Lists" },
  ],
};

const APP_ICONS: DocSection = { label: "App icons", value: "app-icons" };

export const TEMPLATES = "Templates";

/** The sidebar and page anchor of a template's card. */
export const templateAnchor = (slug: string) => `template-${slug}`;

/** The sections in page order: the templates (left out while there are none), the components, the app icons. */
export function docSections(templates: DocEntry[]): DocSection[] {
  return [...(templates.length ? [{ label: TEMPLATES, children: templates }] : []), COMPONENTS, APP_ICONS];
}

/** Every anchored entry in page order: a section's children, or the section itself when it is a single entry. */
export const docIds = (sections: DocSection[]) => sections.flatMap((s) => (s.children ? s.children.map((c) => c.value) : s.value ? [s.value] : []));
