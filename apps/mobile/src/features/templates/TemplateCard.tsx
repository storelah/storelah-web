// A template in the gallery (web src/components/templates/TemplateCard.tsx): its name in large type, one small line
// on what it is for, a picture of its Overview drawn from sample entries, and a meta row with who made it on the left
// (Storelah's avatar, its name and the verified badge for one of its own; someone's initial and name, never a badge,
// for theirs) and how often it was used on the right ("14 uses", or "Draft"). The whole card opens the template's page.
import { memo } from "react";
import { StyleSheet, View } from "react-native";

import { bylineOf as sharedByline, cardMeta } from "@storelah/shared/templates/gallery";

import { StorelahAvatar, VerifiedBadge } from "@/ui/BrandMarks";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { FONTS, RADII, SPACE, useThemedStyles, type ThemeLook } from "@/ui/tokens";

import { specKey, specOf, type Template } from "./preview";
import { TemplatePreview, THUMB_ASPECT } from "./TemplatePreview";

const AVATAR = 20;

/** The line under a template's name on its page: "Storelah · New", "Ada · New" or "Draft by Ada". */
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
  /** A picked card: said first in its label. */
  picked?: boolean;
  hint?: string;
}) {
  const spec = specOf(template);
  const meta = cardMeta(template);
  const { author } = meta;
  const credit = `by ${author.name}${author.official ? ", verified" : ""}`;
  const themed = useThemedStyles(makeThemed);
  return (
    <PressableScale
      onPress={() => onOpen(template.slug)}
      accessibilityRole="button"
      accessibilityLabel={[template.name + (picked ? " (picked)" : ""), template.description, credit, meta.uses]
        .filter(Boolean)
        .join(", ")}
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
        // A template with its own sample day (Lim's week, Aina's pay month) is drawn on it, as its page is.
        <TemplatePreview spec={spec} today={spec.preview?.today ?? today} variant="thumb" memoKey={specKey(template)} />
      ) : (
        <View style={[styles.blank, themed.blank]} />
      )}
      <View style={styles.meta}>
        <View style={styles.author}>
          {author.official ? (
            <StorelahAvatar size={AVATAR} testID="storelah-mark" />
          ) : (
            <View style={[styles.initial, themed.initial]}>
              {/* One letter in a fixed 20 pt circle: it stays put at large text sizes, as an app tile's name does. */}
              <Text
                variant="caption"
                tone="ink2"
                allowFontScaling={false}
                style={styles.initialText}
                testID="author-initial"
              >
                {author.initial}
              </Text>
            </View>
          )}
          <Text variant="caption" tone="ink2" numberOfLines={1} style={styles.authorName}>
            {author.name}
          </Text>
          {author.official ? <VerifiedBadge size={14} testID="verified-badge" /> : null}
        </View>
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
        <Skeleton height="100%" radius={RADII.sm} />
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
    borderRadius: RADII.sm,
    borderCurve: "continuous",
    borderWidth: 1,
  },
  meta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
    paddingHorizontal: 2,
  },
  author: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 },
  authorName: { fontFamily: FONTS.medium, flexShrink: 1 },
  initial: {
    width: AVATAR,
    height: AVATAR,
    borderRadius: AVATAR / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  initialText: { fontFamily: FONTS.medium, fontSize: 10, lineHeight: 12 },
});

// Colour only, one set per scheme (useThemedStyles): the blank picture's grey and edge, the initial's circle.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    blank: { borderColor: t.ink.lineStrong, backgroundColor: t.ink.surface },
    initial: { backgroundColor: t.ink.surface2 },
  });
