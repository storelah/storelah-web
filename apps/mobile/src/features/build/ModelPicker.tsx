// The model the builder runs on (web ModelPicker.tsx), with how much of each model's free quota is left by this app's
// own count (Model Studio has no API for it). The button sits in the Build prompt and names the model a build sends;
// it opens the list in a sheet over Build (app/build/model.tsx), grouped by provider, each row with its note, quota and
// a tick on the current one, and the sheet's "x" to leave without picking. The list reloads the figures each time it
// opens, as the web reloads them on open.
import { useRouter } from "expo-router";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { modelLabel, modelNote, offeredModels, quotaPercent, quotaTone } from "@storelah/shared/build/models";

import { quotaOf, type Models } from "@/lib/api/queries/models";
import { LINKS } from "@/lib/links";
import { useBuildModel, useBuildModelStore } from "@/store/build-model";
import { Banner } from "@/ui/Banner";
import { Chip } from "@/ui/Chip";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { SheetClose } from "@/ui/SheetClose";
import { label } from "@/ui/copy";
import { Text } from "@/ui/Text";
import { COLORS, RADII, SPACE } from "@/ui/tokens";

function QuotaChip({ models, id }: { models: Models | undefined; id: string }) {
  const q = quotaOf(models, id);
  if (!q) return null;
  return <Chip tone={quotaTone(q.left)}>{quotaPercent(q.left)}</Chip>;
}

/** The prompt's button: the model a build sends and its quota left. Hidden while none is offered. */
export function ModelPickerButton({ disabled = false }: { disabled?: boolean }) {
  const router = useRouter();
  const { models, model } = useBuildModel();
  if (!model) return null;
  const q = quotaOf(models, model);
  const name = modelLabel(model);
  return (
    <PressableScale
      onPress={() => router.push(LINKS.buildModel)}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={`Model: ${name}${q ? `, ${quotaPercent(q.left)} of free quota left` : ""}`}
      accessibilityHint="Picks the model that builds the app"
      testID="build-model-button"
      style={styles.button}
    >
      <Text variant="label" tone="ink2" numberOfLines={1} style={styles.buttonLabel}>
        {name}
      </Text>
      <QuotaChip models={models} id={model} />
      <Icon name="chevronDown" size={14} tone="ink3" strokeWidth={2} />
    </PressableScale>
  );
}

/** The sheet's list: every offered model by provider; a tap picks it and closes the sheet. */
export function ModelList() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { query, models, model } = useBuildModel();
  const pick = useBuildModelStore((s) => s.pick);
  // Ids this build of the app does not know (a model added on the server after this release) are left out.
  const offered = offeredModels(models?.models ?? []);

  function choose(id: string) {
    pick(id);
    router.back();
  }

  return (
    <ScrollView
      testID="build-model-list"
      style={styles.sheet}
      contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + SPACE.md }]}
      accessibilityRole="radiogroup"
      accessibilityLabel="Model"
    >
      <View style={[styles.title, styles.head]}>
        <Text variant="heading" style={styles.shrink}>
          {label("Model")}
        </Text>
        <SheetClose onPress={() => router.back()} testID="build-model-close" />
      </View>
      <Text variant="caption" tone="ink3" style={styles.title}>
        Free quota left, counted by this app
      </Text>
      {query.isPending ? <ActivityIndicator style={styles.loading} color={COLORS.ink3} /> : null}
      {query.isError && !models ? (
        <Banner
          tone="bad"
          title="Models did not load"
          message="Check your connection, then try again."
          action={{ label: "Try Again", onPress: () => void query.refetch() }}
        />
      ) : null}
      {models && offered.length === 0 ? (
        <Text tone="ink2" style={styles.title}>
          The builder runs on its default model.
        </Text>
      ) : null}
      {offered.map((m, i) => {
        const on = m.id === model;
        const heading = i === 0 || offered[i - 1].provider !== m.provider;
        return (
          <View key={m.id}>
            {heading ? (
              <Text variant="caption" tone="ink3" style={styles.provider} accessibilityRole="header">
                {m.provider.toUpperCase()}
              </Text>
            ) : null}
            <PressableScale
              onPress={() => choose(m.id)}
              accessibilityRole="radio"
              accessibilityLabel={m.label}
              accessibilityHint={modelNote(m, quotaOf(models, m.id))}
              accessibilityState={{ checked: on }}
              haptic="selection"
              feedback="opacity"
              testID={`build-model-${m.id}`}
              style={[styles.row, on && styles.rowOn]}
            >
              <View style={styles.rowText}>
                <Text variant="label" numberOfLines={1}>
                  {m.label}
                </Text>
                <Text variant="caption" tone="ink3" numberOfLines={1}>
                  {modelNote(m, quotaOf(models, m.id))}
                </Text>
              </View>
              <QuotaChip models={models} id={m.id} />
              <View style={!on && styles.hidden}>
                <Icon name="check" size={16} strokeWidth={2} />
              </View>
            </PressableScale>
          </View>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 36,
    maxWidth: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.xs + 2,
    paddingLeft: SPACE.sm + 4,
    paddingRight: SPACE.sm,
    borderRadius: RADII.pill,
  },
  buttonLabel: { flexShrink: 1 },
  sheet: { flex: 1, backgroundColor: COLORS.bg },
  list: { paddingTop: SPACE.lg, paddingHorizontal: SPACE.sm },
  title: { paddingHorizontal: SPACE.sm, paddingBottom: SPACE.xs },
  head: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  shrink: { flex: 1 },
  loading: { paddingVertical: SPACE.lg },
  provider: { paddingHorizontal: SPACE.sm, paddingTop: SPACE.md, paddingBottom: SPACE.xs, letterSpacing: 0.4 },
  row: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm + 4,
    paddingHorizontal: SPACE.sm + 4,
    paddingVertical: SPACE.sm,
    borderRadius: RADII.md,
    borderCurve: "continuous",
  },
  rowOn: { backgroundColor: COLORS.surface },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  hidden: { opacity: 0 },
});
