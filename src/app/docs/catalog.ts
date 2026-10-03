/**
 * What the app builder can put on an app, split by how it is made:
 *  - non-generative: our own components; the model picks them and fills their config, the look never changes.
 *    The builder's components, then the blocks a block view is composed from, each block with its variants;
 *  - generative: a React file the model writes for one request (the "code" component), shown by examples.
 * The sidebar (DocsNav) draws this as a BranchedMenu and the page (page.tsx) renders an anchored section per
 * entry, in this order, so the two cannot drift apart.
 */
import type { IconSvgElement } from "@hugeicons/react";
import {
  Analytics01Icon,
  ChartBarLineIcon,
  Loading03Icon,
  PaintBoardIcon,
  SmileIcon,
  StarIcon,
  Tag01Icon,
  TextIcon,
  Calendar03Icon,
  DashboardSquare01Icon,
  FireIcon,
  GridViewIcon,
  Invoice01Icon,
  Medicine02Icon,
  Note01Icon,
  PiggyBankIcon,
  ReceiptDollarIcon,
  TableIcon,
  Timer02Icon,
} from "@hugeicons/core-free-icons";

export type DocEntry = { value: string; label: string; icon: IconSvgElement };
export type DocSection = { label: string; blurb: string; children: DocEntry[] };

export const DOC_SECTIONS: DocSection[] = [
  {
    label: "Non-generative",
    blurb:
      "Components drawn by our own code, placed by the app builder when it builds an app. The model only chooses which component and fills its settings, so every app shares the same shapes.",
    children: [
      { value: "form", label: "Form", icon: Note01Icon },
      { value: "table", label: "Table", icon: TableIcon },
      { value: "chart", label: "Chart", icon: Analytics01Icon },
      { value: "summary-card", label: "Summary card", icon: DashboardSquare01Icon },
      { value: "calendar", label: "Calendar", icon: Calendar03Icon },
    ],
  },
  {
    label: "Block views",
    blurb:
      "Also non-generative. “Design a view” with “From blocks” composes a view from these blocks, drawn by our own code: the model picks blocks and fills them, so it is fast and cannot break, but every block view is made of the same shapes.",
    children: [
      { value: "block-hero", label: "Hero", icon: StarIcon },
      { value: "block-stat", label: "Stat", icon: DashboardSquare01Icon },
      { value: "block-progress", label: "Progress", icon: Loading03Icon },
      { value: "block-badge", label: "Badge", icon: Tag01Icon },
      { value: "block-icon", label: "Icon", icon: SmileIcon },
      { value: "block-bars", label: "Bars", icon: ChartBarLineIcon },
      { value: "block-chart", label: "Chart", icon: Analytics01Icon },
      { value: "block-text", label: "Text", icon: TextIcon },
      { value: "block-repeat", label: "Repeat", icon: GridViewIcon },
      { value: "block-look", label: "Look", icon: PaintBoardIcon },
    ],
  },
  {
    label: "Generative",
    blurb:
      "Bespoke views from “Design a view” with “Bespoke”. The model writes one React file for the request, and it runs in a sandbox with the app's data and colours. There is no fixed list: these are examples of what it can draw. Each is hand-written to the same rules the model follows (same imports, same checks) and drawn live.",
    children: [
      { value: "gen-budget-gauge", label: "Budget gauge", icon: Timer02Icon },
      { value: "gen-savings-jars", label: "Savings jars", icon: PiggyBankIcon },
      { value: "gen-workout-heatmap", label: "Workout heatmap", icon: FireIcon },
      { value: "gen-invoice-timeline", label: "Invoice timeline", icon: Invoice01Icon },
      { value: "gen-dose-clock", label: "Dose clock", icon: Medicine02Icon },
      { value: "gen-receipt", label: "Monthly receipt", icon: ReceiptDollarIcon },
    ],
  },
];

export const DOC_IDS = DOC_SECTIONS.flatMap((s) => s.children.map((c) => c.value));
