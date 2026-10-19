// A template in the gallery (web src/components/templates/TemplateCard.tsx): its name in large type, one small line
// on what it is for, a picture of its Overview drawn from sample entries, and a meta row with Storelah's mark on the
// left (an author's initial for someone's own) and how often it was used on the right ("14 uses", or "Draft"). The
// whole card opens the template's page.
import { Image } from "expo-image";
import { memo } from "react";
import { StyleSheet, View } from "react-native";

import { bylineOf as sharedByline, cardMeta } from "@storelah/shared/templates/gallery";

import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, RADII, SPACE } from "@/ui/tokens";

import { specKey, specOf, type Template } from "./preview";
import { TemplatePreview, THUMB_ASPECT } from "./TemplatePreview";

const SPHERE = require("../../../assets/brand/sphere.png");
const MARK = 18;

/** The line under a template's name on its page and in Build's preview: "14 uses", "Ada · 3 uses" or "Draft by Ada". */
export function bylineOf(t: Pick<Template, "isDefault" | "authorName" | "status" | "adoptCount">): string {
  return sharedByline(t);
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
  const meta = cardMeta(template);
  return (
    <PressableScale
      onPress={() => onOpen(template.slug)}
      accessibilityRole="button"
      accessibilityLabel={`${template.name}${picked ? " (picked)" : ""}, ${template.description}, ${meta.uses}`}
      accessibilityHint={hint}
      accessibilityState={picked ? { selected: true } : undefined}
      testID={`template-card-${template.slug}`}
      style={styles.card}
    >
      <View style={styles.head}>
        <Text variant="heading" numberOfLines={1} style={styles.name}>
          {template.name}
        </Text>
        {template.description ? (
          <Text variant="caption" tone="ink3" numberOfLines={1}>
            {template.description}
          </Text>
        ) : null}
      </View>
      {spec ? (
        <TemplatePreview spec={spec} today={today} variant="thumb" memoKey={specKey(template)} />
      ) : (
        <View style={styles.blank} />
      )}
      <View style={styles.meta}>
        {meta.mark === "storelah" ? (
          <Image source={SPHERE} style={styles.mark} contentFit="contain" accessible={false} testID="storelah-mark" />
        ) : (
          <View style={[styles.mark, styles.initial]}>
            <Text variant="caption" tone="ink2" style={styles.initialText}>
              {meta.initial}
            </Text>
          </View>
        )}
        <Text variant="caption" tone="ink3" tabular numberOfLines={1}>
          {meta.uses}
        </Text>
      </View>
    </PressableScale>
  );
}

export const TemplateCard = memo(TemplateCardImpl);

/** A card's shape while the gallery loads. */
export function TemplateCardSkeleton() {
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Skeleton width="45%" height={18} />
        <Skeleton width="70%" height={12} />
      </View>
      <View style={styles.frame}>
        <Skeleton height="100%" radius={RADII.lg} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flex: 1, gap: SPACE.sm + SPACE.xs },
  head: { gap: 2, paddingHorizontal: 2 },
  name: { fontSize: 19, lineHeight: 24, letterSpacing: -0.2 },
  frame: { width: "100%", aspectRatio: THUMB_ASPECT },
  blank: {
    width: "100%",
    aspectRatio: THUMB_ASPECT,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
    backgroundColor: COLORS.surface,
  },
  meta: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 2 },
  mark: { width: MARK, height: MARK },
  initial: {
    borderRadius: MARK / 2,
    backgroundColor: COLORS.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  initialText: { fontFamily: FONTS.medium, fontSize: 10, lineHeight: 12 },
});
