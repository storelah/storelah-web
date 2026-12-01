// A template's Overview drawn from made-up entries (web src/components/templates/TemplatePreview.tsx): the same native
// views as a real app, each handed the data the shared previewOverview computed from the spec's sample entries, laid
// out in the same bento, in the template's palette. A template never carries anyone's entries.
//
// - "full": the Overview an app made from it opens on (forms and tables left out; filter chips drawn but inert).
// - "thumb": a picture of the top of that page for a gallery card: laid out at a wide page's width, scaled down to
//   the card, clipped to 16:10, untouchable and hidden from assistive tech (the card around it names the template).
import { memo, useMemo, useState } from "react";
import { StyleSheet, useWindowDimensions, View, type LayoutChangeEvent } from "react-native";

import { tileOf } from "@storelah/shared/layout/bento";
import { activeTheme } from "@storelah/shared/theme/palettes";
import { previewOverview, wireCollection, type PreviewCard } from "@storelah/shared/templates/preview-overview";
import type { TemplateSpec } from "@storelah/shared/templates/spec";

import { Bento, bentoColumns, type BentoTile } from "@/renderer/Bento";
import { Fit } from "@/renderer/Fit";
import { CardBoundary, Problem } from "@/renderer/Problem";
import { viewFor, type Collection, type RenderCtx } from "@/renderer/views";
import { AppThemeProvider, RADII, SPACE, useThemedStyles, type ThemeLook } from "@/ui/tokens";

/** The width a thumb's page is laid out at (two lanes, as on a wide screen) before it is scaled to the card. */
export const THUMB_WIDTH = 760;
/** A thumb's frame: width over height. */
export const THUMB_ASPECT = 16 / 10;

const NO_FILTERS: readonly string[] = [];

/** One card of the preview: its view with the sample data, or why it cannot be drawn. */
function tileFor(card: PreviewCard, today: string, colors: string[] | undefined): BentoTile {
  const { comp, col, result } = card;
  const { size, fit } = tileOf(comp);
  const view = viewFor(comp.type);
  let node;
  if (!result.ok) node = <Problem message={result.error} />;
  else if (!view || !col) node = <Problem message={`No preview for ${comp.type}`} />;
  else {
    const collection = wireCollection(col) as Collection;
    const ctx: RenderCtx<unknown> = {
      componentId: comp.id,
      slug: "",
      title: comp.title,
      config: comp.config,
      col: collection,
      today,
      colors,
      field: (k) => (k ? collection.fields.find((x) => x.key === k) : undefined),
      filters: [],
      f: NO_FILTERS,
    };
    node = (
      <CardBoundary title={comp.title}>
        <view.Render data={result.data} ctx={ctx} />
      </CardBoundary>
    );
  }
  return { id: comp.id, size, node: fit ? <Fit width={fit}>{node}</Fit> : node };
}

type Props = {
  spec: TemplateSpec;
  today: string;
  variant?: "full" | "thumb";
  /** Names this spec for the session memo (slug@updatedAt); without one the cards are computed afresh. */
  memoKey?: string;
};

function TemplatePreviewImpl({ spec, today, variant = "full", memoKey }: Props) {
  const thumb = variant === "thumb";
  const { width } = useWindowDimensions();
  const theme = activeTheme({ color: spec.app.color ?? null, themed: spec.app.themed ?? true });
  const tiles = useMemo(
    () => previewOverview(spec, today, { thumb, memoKey }).map((c) => tileFor(c, today, theme?.chart)),
    [spec, today, thumb, memoKey, theme],
  );

  if (thumb) {
    return (
      <AppThemeProvider theme={theme}>
        <Thumb tiles={tiles} />
      </AppThemeProvider>
    );
  }
  return (
    <AppThemeProvider theme={theme}>
      <View testID="template-preview" pointerEvents="box-none">
        <Bento tiles={tiles} columns={bentoColumns(width)} />
      </View>
    </AppThemeProvider>
  );
}

export const TemplatePreview = memo(TemplatePreviewImpl);

/** The page at THUMB_WIDTH, scaled down to the frame's measured width, from the top left. */
function Thumb({ tiles }: { tiles: BentoTile[] }) {
  const [frame, setFrame] = useState(0);
  const onFrame = (e: LayoutChangeEvent) => setFrame(e.nativeEvent.layout.width);
  const scale = frame > 0 ? frame / THUMB_WIDTH : 0;
  const themed = useThemedStyles(makeThemed);
  return (
    <View
      testID="template-thumb"
      onLayout={onFrame}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.frame, themed.frame]}
    >
      {/* Drawn only once the frame is measured, so it never paints at full size first. */}
      {scale > 0 ? (
        <View style={[styles.page, { transform: [{ scale }] }]}>
          <Bento tiles={tiles} columns={4} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    width: "100%",
    aspectRatio: THUMB_ASPECT,
    overflow: "hidden",
    borderRadius: RADII.sm,
    borderCurve: "continuous",
    borderWidth: 1,
  },
  page: {
    position: "absolute",
    top: 0,
    left: 0,
    width: THUMB_WIDTH,
    padding: SPACE.md,
    transformOrigin: "left top",
  },
});

// Colour only, one set per scheme (useThemedStyles): the thumb's page and its edge.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({ frame: { backgroundColor: t.ink.bg, borderColor: t.ink.lineStrong } });
