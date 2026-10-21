// No apps yet (web apps/page.tsx NoAppsYet + StarterCard): Storelah's three featured templates, each opening Build with
// it picked, and a way on to the whole gallery.
import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";

import type { TemplatesResponse } from "@storelah/shared/api/contracts";
import { featured } from "@storelah/shared/templates/gallery";

import { useTemplates } from "@/lib/api/queries/templates";
import { LINKS } from "@/lib/links";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { label } from "@/ui/copy";
import { Text } from "@/ui/Text";
import { COLORS, RADII, SPACE } from "@/ui/tokens";

type Starter = TemplatesResponse["templates"][number];

const PER_ROW = 2;
const SKELETON_ROWS = [0, 1];

/** Two starters a row, like AppsGrid, so both columns reach the content edges at any width. */
function rowsOf<T>(items: T[]): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += PER_ROW) rows.push(items.slice(i, i + PER_ROW));
  return rows;
}

function StarterCard({ template }: { template: Starter }) {
  const router = useRouter();
  return (
    <PressableScale
      onPress={() => router.push(LINKS.buildFrom(template.slug))}
      accessibilityRole="button"
      accessibilityLabel={template.name}
      accessibilityHint="Builds an app from this template"
      testID={`starter-${template.slug}`}
      style={styles.card}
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
  const router = useRouter();
  const { data, isPending, isError, refetch } = useTemplates();
  const starters = data ? featured(data.templates) : [];
  return (
    <View style={styles.section}>
      <View style={styles.intro}>
        <Text variant="heading">{label("Start with a template")}</Text>
        <Text tone="ink2">No apps yet. Pick a template, then create it as it is or customise it.</Text>
      </View>
      {isPending ? (
        <View testID="starters-loading" style={styles.grid}>
          {SKELETON_ROWS.map((r) => (
            <View key={r} style={styles.row}>
              <Skeleton height={88} radius={RADII.lg} style={styles.cell} />
              <Skeleton height={88} radius={RADII.lg} style={styles.cell} />
            </View>
          ))}
        </View>
      ) : null}
      {isError ? (
        <Banner
          tone="warn"
          title="Templates did not load"
          action={{ label: "Try Again", onPress: () => void refetch() }}
        />
      ) : null}
      {starters.length > 0 ? (
        <View style={styles.grid}>
          {rowsOf(starters).map((row) => (
            <View key={row[0].slug} style={styles.row}>
              {row.map((t) => (
                <StarterCard key={t.slug} template={t} />
              ))}
              {/* An odd last starter keeps its column width instead of stretching across. */}
              {row.length < PER_ROW ? <View style={styles.cell} /> : null}
            </View>
          ))}
        </View>
      ) : null}
      <Button
        label="Browse All Templates"
        variant="secondary"
        onPress={() => router.push(LINKS.templates)}
        style={styles.browse}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: SPACE.lg },
  intro: { gap: SPACE.xs },
  grid: { gap: SPACE.md },
  row: { flexDirection: "row", gap: SPACE.md },
  cell: { flex: 1, width: undefined },
  card: {
    flex: 1,
    gap: SPACE.xs,
    padding: SPACE.md,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
  },
  browse: { alignSelf: "flex-start" },
});
