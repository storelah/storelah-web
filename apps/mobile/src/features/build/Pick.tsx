// Build's templates (web TemplatePickGrid.tsx + BuildPrompt's `chosen`): Storelah's three featured, as the same
// cards as the gallery, each opening its preview in a sheet over Build; the picked one carries a quiet ring in the
// data blue. Once picked, the template stands at the top with Preview, ✕ to un-pick, and the two ways on: "Create
// App" (made as it is, then straight into it) and "Customise" (the prompt opens for how they will use it).
import { memo } from "react";
import { StyleSheet, View } from "react-native";

import { TemplateCard, TemplateCardSkeleton } from "@/features/templates/TemplateCard";
import type { Template } from "@/features/templates/preview";
import type { TemplateChoice } from "@/store/build-pick";
import { Button } from "@/ui/Button";
import { label } from "@/ui/copy";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { RADII, SPACE, useAppTheme } from "@/ui/tokens";

/** The ring's gap from the card and its width, in pt (web ring-2 ring-offset-[6px]). */
const RING_GAP = 6;
const RING = 2;

function PickCardImpl({
  template,
  today,
  picked,
  onOpen,
}: {
  template: Template;
  today: string;
  picked: boolean;
  onOpen: (slug: string) => void;
}) {
  const theme = useAppTheme();
  return (
    <View
      testID={picked ? `build-pick-picked-${template.slug}` : undefined}
      style={[styles.ring, { borderColor: picked ? theme.data : "transparent" }]}
    >
      <TemplateCard template={template} today={today} onOpen={onOpen} picked={picked} hint="Opens its preview" />
    </View>
  );
}

/** One card of the pick grid. */
export const PickCard = memo(PickCardImpl);

/** The grid's shape while the templates load. */
export function PickSkeleton() {
  return (
    <View testID="build-pick-loading" style={styles.skeleton}>
      <TemplateCardSkeleton />
      <TemplateCardSkeleton />
    </View>
  );
}

/** The grid when Storelah has none of its own to offer: the rest of the gallery is under "Browse All". */
export function PickEmpty() {
  return (
    <Text testID="build-pick-empty" tone="ink2" style={styles.empty}>
      {label("No templates yet. Browse All for more.")}
    </Text>
  );
}

/** The grid's heading, with the way to the whole gallery (Templates is not in the tab bar). */
export function PickHeading({ onBrowse }: { onBrowse: () => void }) {
  return (
    <View style={styles.heading}>
      <Text variant="heading" style={styles.headingText}>
        {label("Pick a Template")}
      </Text>
      <PressableScale
        onPress={onBrowse}
        accessibilityRole="link"
        accessibilityLabel={label("Browse All Templates")}
        testID="build-browse"
        style={styles.browse}
      >
        <Text variant="label" system tone="accent">
          {label("Browse All")}
        </Text>
        <Icon name="chevronRight" size={16} tone="accent" strokeWidth={2} />
      </PressableScale>
    </View>
  );
}

/** The picked template and the two ways on. No text box or model picker until "Customise". */
export function Chosen({
  picked,
  onPreview,
  onUnpick,
  onCreate,
  onCustomise,
  disabled = false,
  setup = false,
}: {
  picked: TemplateChoice;
  onPreview: () => void;
  onUnpick: () => void;
  onCreate: () => void;
  onCustomise: () => void;
  /** A read-only session sees the pick but cannot make an app from it. */
  disabled?: boolean;
  /** A template with setup: `onCreate` goes into its setup, and it can't be customised. */
  setup?: boolean;
}) {
  return (
    <View testID="build-chosen" style={styles.chosen}>
      <View style={styles.chosenHead}>
        <View style={styles.chosenName}>
          <Text variant="caption" tone="ink3">
            Template
          </Text>
          <Text variant="heading" numberOfLines={1}>
            {picked.name}
          </Text>
        </View>
        <PressableScale
          onPress={onPreview}
          accessibilityRole="button"
          accessibilityLabel={`Preview ${picked.name}`}
          testID="build-chosen-preview"
          style={styles.textButton}
        >
          <Text variant="label" system tone="accent">
            Preview
          </Text>
        </PressableScale>
        <PressableScale
          onPress={onUnpick}
          accessibilityRole="button"
          accessibilityLabel={`Remove the template ${picked.name}`}
          testID="build-unpick"
          style={styles.close}
        >
          <Icon name="close" size={16} tone="ink3" strokeWidth={2} />
        </PressableScale>
      </View>
      <View style={styles.ways}>
        <Button
          label={setup ? "Use this template" : "Create App"}
          verbatim={setup}
          onPress={onCreate}
          disabled={disabled}
          accessibilityHint={
            setup
              ? "Asks a few questions, then makes the app"
              : "Makes a new app exactly like the template, then opens it"
          }
          testID="build-create"
          style={styles.way}
        />
        {setup ? null : (
          <Button
            label="Customise"
            variant="secondary"
            onPress={onCustomise}
            disabled={disabled}
            haptic="selection"
            accessibilityHint="Opens the prompt to say how you will use it"
            testID="build-customise"
            style={styles.way}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  ring: {
    flex: 1,
    padding: RING_GAP - RING,
    margin: -(RING_GAP - RING) - RING,
    borderWidth: RING,
    borderRadius: RADII.lg + RING_GAP,
    borderCurve: "continuous",
  },
  skeleton: { gap: SPACE.xl },
  // In line with the heading above it (the header's inset).
  empty: { paddingHorizontal: SPACE.sm },
  heading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.md },
  headingText: { flexShrink: 1 },
  browse: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 2 },
  chosen: { gap: SPACE.md },
  chosenHead: { flexDirection: "row", alignItems: "center", gap: SPACE.sm + 4 },
  chosenName: { flex: 1, minWidth: 0 },
  textButton: { minHeight: 44, justifyContent: "center", paddingHorizontal: SPACE.xs },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  ways: { flexDirection: "row", gap: SPACE.sm },
  way: { flex: 1 },
});
