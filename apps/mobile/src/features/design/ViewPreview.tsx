// A designed view drawn with the data the design route sent (web ViewPreview.tsx), what it is drawn from, the AI
// disclosure, and the button that adds it to the app's Overview. The card is the Overview's own custom card, so the
// preview is exactly what will land there.
import { StyleSheet, View } from "react-native";

import { VIEW_AI_DISCLOSURE } from "@storelah/shared/build/disclosure";

import { ApiFailure } from "@/lib/api/client";
import { useSaveView, type DesignedView } from "@/lib/api/queries/views";
import { CardBoundary } from "@/renderer/Problem";
import { CustomCard } from "@/renderer/views/custom";
import { Button } from "@/ui/Button";
import { label } from "@/ui/copy";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/Icon";
import { Text } from "@/ui/Text";
import { SPACE } from "@/ui/tokens";

/** Said under every designed view (04-DESIGN-SYSTEM.md: AI disclosure on designed views); the wording is shared. */
export const AI_DISCLOSURE = VIEW_AI_DISCLOSURE;

export function ViewPreview({
  view,
  slug,
  colors,
  onAdded,
}: {
  view: DesignedView;
  slug: string;
  /** The app palette's series colours, as the Overview hands its cards. */
  colors?: string[];
  onAdded?: () => void;
}) {
  const save = useSaveView(slug);
  // A saved conversation may still hold a view of the retired "code" kind; it can no longer be drawn or added.
  if (view.kind !== "blocks") {
    return (
      <Text variant="label" tone="ink3" style={styles.regular}>
        This view was made with a design mode that is no longer available.
      </Text>
    );
  }
  const add = () =>
    save.mutate(view, {
      onSuccess: () => {
        haptic.success();
        onAdded?.();
      },
      onError: () => haptic.error(),
    });
  const failure = save.error
    ? save.error instanceof ApiFailure
      ? save.error.message
      : "Check your connection, then try again."
    : null;

  return (
    <View style={styles.preview} testID="view-preview">
      <CardBoundary title={view.title}>
        <CustomCard
          title={view.title}
          config={{ ...view.config, wide: false }}
          fields={view.collection.fields}
          data={view.preview}
          colors={colors}
          testID="view-preview-card"
        />
      </CardBoundary>
      <View style={styles.notes}>
        <Text variant="caption" tone="ink3" testID="view-preview-source">
          {view.example ? "Example numbers until you add entries." : "Drawn with your entries."}
        </Text>
        <View style={styles.disclosure} testID="ai-disclosure">
          <Icon name="info" size={14} tone="ink3" />
          <Text variant="caption" tone="ink3" style={styles.grow}>
            {AI_DISCLOSURE}
          </Text>
        </View>
      </View>
      {save.isSuccess ? (
        <View style={styles.added} accessible accessibilityLiveRegion="polite" testID="view-added">
          <Icon name="checkCircle" size={18} tone="ok" />
          <Text variant="label" tone="ok">
            {label("Added to the Overview")}
          </Text>
        </View>
      ) : (
        <Button label="Add to Overview" onPress={add} loading={save.isPending} testID="view-add" />
      )}
      {failure ? (
        <Text variant="label" tone="bad" style={styles.regular} accessibilityRole="alert">
          {failure}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  preview: { gap: SPACE.sm + 4 },
  notes: { gap: SPACE.xs, paddingHorizontal: SPACE.xs },
  disclosure: { flexDirection: "row", alignItems: "flex-start", gap: 6 },
  grow: { flex: 1 },
  added: { flexDirection: "row", alignItems: "center", gap: SPACE.sm, minHeight: 44 },
  regular: { paddingHorizontal: SPACE.xs },
});
