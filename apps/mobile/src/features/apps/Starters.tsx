// Home with no apps yet (web apps/page.tsx NoAppsYet + StarterCard): Storelah's featured templates, Expenses and To-do,
// each opening its template page. Nothing else: Settings' Templates row is the way to the gallery.
import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";

import type { TemplatesResponse } from "@storelah/shared/api/contracts";
import { featured } from "@storelah/shared/templates/gallery";

import { useTemplates } from "@/lib/api/queries/templates";
import { LINKS } from "@/lib/links";
import { Banner } from "@/ui/Banner";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { label } from "@/ui/copy";
import { Text } from "@/ui/Text";
import { RADII, SPACE, useTheme } from "@/ui/tokens";

type Starter = TemplatesResponse["templates"][number];

function StarterCard({ template }: { template: Starter }) {
  const router = useRouter();
  const { ink } = useTheme();
  return (
    <PressableScale
      onPress={() => router.push(LINKS.template(template.slug))}
      accessibilityRole="button"
      accessibilityLabel={template.name}
      accessibilityHint="Opens the template"
      testID={`starter-${template.slug}`}
      style={[styles.card, { backgroundColor: ink.surface }]}
    >
      <Text variant="label" numberOfLines={1}>
        {template.name}
      </Text>
      <Text variant="caption" tone="ink3" numberOfLines={2}>
        {template.description}
      </Text>
    </PressableScale>
  );
}

export function Starters() {
  const { data, isPending, isError, refetch } = useTemplates();
  const starters = data ? featured(data.templates) : [];
  return (
    <View style={styles.section}>
      <View style={styles.intro}>
        <Text variant="heading">{label("Start with a template")}</Text>
        <Text tone="ink2">No apps yet.</Text>
      </View>
      {isPending ? (
        <View testID="starters-loading">
          <Skeleton height={88} radius={RADII.lg} />
        </View>
      ) : null}
      {isError ? (
        <Banner
          tone="warn"
          title="Templates did not load"
          action={{ label: "Try Again", onPress: () => void refetch() }}
        />
      ) : null}
      {starters.map((t) => (
        <StarterCard key={t.slug} template={t} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: SPACE.lg },
  intro: { gap: SPACE.xs },
  card: {
    alignSelf: "stretch",
    gap: SPACE.xs,
    padding: SPACE.md,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
  },
});
