// A template in the gallery (web src/components/templates/TemplateCard.tsx): a picture of its Overview drawn from
// sample entries, and under it the name, the author with how often it was adopted (or "Draft"), and
// the tables it makes ("Stores workouts, weigh-ins"). The whole card opens the template's page.
import { memo } from "react";
import { StyleSheet, View } from "react-native";

import { storesLine } from "@storelah/shared/templates/describe";
import { adoptedLabel } from "@storelah/shared/templates/gallery";

import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { COLORS, RADII, SPACE } from "@/ui/tokens";

import { specKey, specOf, type Template } from "./preview";
import { TemplatePreview, THUMB_ASPECT } from "./TemplatePreview";

/** "Storelah · Adopted 12 times", or "Ada · Draft". */
export function bylineOf(t: Pick<Template, "authorName" | "status" | "adoptCount">): string {
  return `${t.authorName} · ${t.status === "draft" ? "Draft" : adoptedLabel(t.adoptCount)}`;
}

function TemplateCardImpl({
  template,
  today,
  onOpen,
  picked = false,
  hint = "Opens the template",
}: {
  template: Template;
  today: string;
  onOpen: (slug: string) => void;
  /** Build's pick grid: the template picked there, said first in its label. */
  picked?: boolean;
  hint?: string;
}) {
  const spec = specOf(template);
  const byline = bylineOf(template);
  return (
    <PressableScale
      onPress={() => onOpen(template.slug)}
      accessibilityRole="button"
      accessibilityLabel={`${template.name}${picked ? " (picked)" : ""}, ${byline}`}
      accessibilityHint={hint}
      accessibilityState={picked ? { selected: true } : undefined}
      testID={`template-card-${template.slug}`}
      style={styles.card}
    >
      {spec ? (
        <TemplatePreview spec={spec} today={today} variant="thumb" memoKey={specKey(template)} />
      ) : (
        <View style={styles.blank} />
      )}
      <View style={styles.meta}>
        <Text variant="label" numberOfLines={1}>
          {template.name}
        </Text>
        <Text variant="caption" tone="ink3" tabular numberOfLines={1}>
          {byline}
        </Text>
        {spec ? (
          <Text variant="caption" tone="ink3" numberOfLines={1}>
            {`Stores ${storesLine(spec)}`}
          </Text>
        ) : null}
      </View>
    </PressableScale>
  );
}

export const TemplateCard = memo(TemplateCardImpl);

/** A card's shape while the gallery loads. */
export function TemplateCardSkeleton() {
  return (
    <View style={styles.card}>
      <View style={styles.frame}>
        <Skeleton height="100%" radius={RADII.lg} />
      </View>
      <View style={styles.meta}>
        <Skeleton width="60%" height={14} />
        <Skeleton width="40%" height={12} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flex: 1, gap: SPACE.sm + SPACE.xs },
  frame: { width: "100%", aspectRatio: THUMB_ASPECT },
  blank: {
    width: "100%",
    aspectRatio: THUMB_ASPECT,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
    backgroundColor: COLORS.surface,
  },
  meta: { gap: 2, paddingHorizontal: 2 },
});
