/**
 * A template's Overview drawn from its spec and made-up entries (sampleRecords), with no database: the template
 * pages and the "publish your app as a template" preview. A template never carries anyone's entries, so this always
 * draws the samples, never the publisher's data.
 *
 * The same components as the real app, with the props the real loaders would give them, in the cards the shared
 * previewOverview computes (the Expo app draws the same cards): the Overview's component types in page order, filter
 * chips above their cards, each with its data from the sample entries. They sit in the same masonry bento, without
 * dragging (StaticBento), in the app's palette (activeTheme: the chart colours and colour cards, and the accent tokens
 * on the box).
 *
 * - "full": the Overview an app made from the template opens on. Like the app, it leaves out forms and tables (they
 *   live in its My data view). Filter chips are drawn inert.
 * - "thumb": a small picture of the first six cards for a gallery card: laid out at a wide page's width, scaled down,
 *   inert and hidden from assistive tech (the card around it names the template). Charts are drawn as light static
 *   SVG instead of mounting ECharts, so a gallery of thumbs stays cheap.
 *
 * A Server Component; the interactive pieces inside (charts, the bento's packing) are client components.
 */
import type { CSSProperties, ReactNode } from "react";
import { activeTheme, themeVars } from "@/lib/themes";
import type { TemplateSpec } from "@/lib/templates/spec";
import { previewOverview, type PreviewCard } from "@storelah/shared/templates/preview-overview";
import { tileOf } from "@/components/renderer/bento";
import { Fit } from "@/components/renderer/Fit";
import { StaticBento, type BentoTile } from "@/components/renderer/SortableBento";
import { viewFor } from "@/components/renderer/views";
import { ScaledBox } from "./ScaledBox";

/** The width a thumb's page is laid out at before it is scaled down. */
const THUMB_WIDTH = 1040;

/**
 * `memoKey`: names this spec for previewOverview's process-wide memo (a template's slug and updatedAt: its spec never
 * changes without the latter). Without one, the preview is computed afresh (a draft being published).
 */
export function TemplatePreview({ spec, today, variant = "full", memoKey }: { spec: TemplateSpec; today: string; variant?: "full" | "thumb"; memoKey?: string }) {
  const thumb = variant === "thumb";
  const theme = activeTheme({ color: spec.app.color ?? null, themed: spec.app.themed ?? true });
  const colors = theme?.chart;
  const style = theme ? (Object.fromEntries(themeVars(theme)) as CSSProperties) : undefined;

  const tiles = previewOverview(spec, today, { thumb, memoKey }).map((card): BentoTile => {
    const { size, fit } = tileOf(card.comp);
    const drawn = draw(card);
    return {
      id: card.comp.id,
      size,
      className: "flex min-w-0 flex-col [&>*]:grow",
      node: fit ? <Fit width={fit}>{drawn}</Fit> : drawn,
    };
  });

  /** The card through its type's view, with the data computed from the sample entries, or why it cannot be drawn. */
  function draw({ comp, col, result }: PreviewCard): ReactNode {
    const view = viewFor(comp.type);
    if (!result.ok) return <Problem>{result.error}</Problem>;
    if (!view || !col) return <Problem>No preview for {comp.type}</Problem>;
    return view.render(result.data, {
      mode: thumb ? "thumb" : "preview",
      title: comp.title,
      config: comp.config,
      col,
      today,
      colors,
      field: (key) => (key ? col.fields.find((f) => f.key === key) : undefined),
    });
  }

  if (thumb) {
    return (
      <div inert aria-hidden style={style}>
        <ScaledBox width={THUMB_WIDTH} className="aspect-[16/10] w-full">
          <div className="p-4">
            <StaticBento tiles={tiles} columns={4} scaled />
          </div>
        </ScaledBox>
      </div>
    );
  }
  return (
    <div style={style}>
      <StaticBento tiles={tiles} />
    </div>
  );
}

function Problem({ children }: { children: ReactNode }) {
  return <div className="surface p-5 text-sm text-bad">{children}</div>;
}
