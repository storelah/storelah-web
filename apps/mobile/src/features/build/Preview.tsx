// A template looked at from Build before it is chosen (web TemplatePreviewSheet.tsx + templatePreview): its name,
// byline, what it is good for, what an app made from it stores and shows (TemplateAbout below), and the Overview drawn
// from sample entries, in a sheet over Build so the person never leaves it. The template's own page tells its story
// instead (TemplateDetail); here, picking what to build, the person sees what the new app will hold. Its foot holds the
// two ways on: "Use This Template" (picked, back to Build's Create App / Customise) and "Customise" (picked, straight to
// the prompt). Both stay off until the template has loaded; a template the reader cannot see says so. The "x" at the
// top right closes it in every state, as every formSheet does, so a read-only session or a template that is gone still
// has a visible way back. A template with setup has one way on, "Use this template", into its setup.
import { useRouter } from "expo-router";
import { useMemo, type ReactNode } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { overviewCards, storedTables } from "@storelah/shared/templates/describe";
import { needsSetup, type TemplateSpec } from "@storelah/shared/templates/spec";

import { openSetup } from "@/features/setup/draft";
import { bylineOf } from "@/features/templates/TemplateCard";
import { TemplatePreview } from "@/features/templates/TemplatePreview";
import { previewToday, specKey, specOf } from "@/features/templates/preview";
import { ApiFailure } from "@/lib/api/client";
import { useTemplate } from "@/lib/api/queries/templates";
import { useSession } from "@/lib/auth/session";
import { useBuildPick, type PickMode, type TemplateChoice } from "@/store/build-pick";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { SheetClose } from "@/ui/SheetClose";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { COLORS, RADII, SPACE } from "@/ui/tokens";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text variant="eyebrow" accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

/**
 * "Good for" (its own line, else its description), "What you'll store" (each table with its columns and a simple type
 * hint) and "What you'll see" (the Overview's cards and their kind), all but the first read off the spec.
 */
function TemplateAbout({ goodFor, spec }: { goodFor: string; spec: TemplateSpec }) {
  const tables = storedTables(spec);
  const { cards } = overviewCards(spec);
  return (
    <View style={styles.about} testID="template-about">
      {goodFor ? (
        <Section title="Good for">
          <Text>{goodFor}</Text>
        </Section>
      ) : null}
      <Section title="What you'll store">
        {tables.map((t) => (
          <View key={t.key} style={styles.table}>
            <Text variant="label">{t.label}</Text>
            <Text variant="caption" tone="ink2" style={styles.fields}>
              {t.fields.map((f) => `${f.label} (${f.hint})`).join(", ")}
            </Text>
          </View>
        ))}
      </Section>
      {cards.length > 0 ? (
        <Section title="What you'll see">
          <View>
            {cards.map((c, i) => (
              <View key={`${c.title}-${i}`} style={[styles.seen, i > 0 && styles.seenRule]}>
                <Text variant="label" numberOfLines={1} style={styles.seenTitle}>
                  {c.title}
                </Text>
                <Text variant="caption" tone="ink3">
                  {c.kind}
                </Text>
              </View>
            ))}
          </View>
        </Section>
      ) : null}
    </View>
  );
}

function Loading() {
  return (
    <View testID="build-preview-loading" style={styles.loading}>
      <Skeleton width="60%" height={28} />
      <Skeleton height={96} radius={RADII.lg} />
      <Skeleton height={220} radius={RADII.lg} />
    </View>
  );
}

export function BuildPreview({ slug }: { slug: string }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { state } = useSession();
  const choose = useBuildPick((s) => s.choose);
  const query = useTemplate(slug);
  const today = useMemo(() => previewToday(), []);
  const template = query.data?.template;
  const spec = template ? specOf(template) : null;
  const missing = query.error instanceof ApiFailure && query.error.status === 404;
  // Someone else's draft is never offered, as on the web; a read-only session looks but cannot pick.
  const usable = !!template && (template.status === "published" || template.isMine) && state === "ready";

  // A template with setup can't be made as it is or customised: its one way on is setup.
  const setupFirst = spec && needsSetup(spec) ? spec.setup?.steps[0]?.id : undefined;

  function pick(mode: PickMode) {
    if (!template) return;
    const choice: TemplateChoice = { slug: template.slug, name: template.name };
    choose(choice, mode);
    router.back();
  }

  return (
    // One view the sheet holds (never flattened away): react-native-screens lays out a formSheet's ScrollView itself
    // when it is one of the sheet's own subviews, with any sibling above it as a header, which left the template's
    // overview unseen (zero height) beside the foot. Inside this view the ScrollView and the foot share it by flex.
    <View testID="build-preview" collapsable={false} style={styles.root}>
      <ScrollView
        testID="build-preview-scroll"
        contentContainerStyle={styles.content}
        accessibilityLabel={template?.name ?? "Template"}
      >
        <View style={styles.top}>
          <Text variant="caption" tone="ink3" style={styles.shrink}>
            Template
          </Text>
          <SheetClose onPress={() => router.back()} testID="build-preview-close" />
        </View>
        {query.isPending ? <Loading /> : null}
        {query.error && !template ? (
          missing ? (
            <Banner
              tone="warn"
              title="This template is not available"
              message="Pick another one."
              testID="build-preview-missing"
            />
          ) : (
            <Banner
              tone="bad"
              title="This template could not be loaded"
              message="Check your connection, then try again."
              action={{ label: "Try Again", onPress: () => void query.refetch() }}
              testID="build-preview-error"
            />
          )
        ) : null}
        {template ? (
          <>
            <View style={styles.head}>
              <Text variant="title" numberOfLines={2}>
                {template.name}
              </Text>
              <Text variant="caption" tone="ink2" tabular numberOfLines={1}>
                {bylineOf(template)}
              </Text>
            </View>
            {template.goodFor && template.description ? <Text tone="ink2">{template.description}</Text> : null}
            {spec ? (
              <>
                <TemplateAbout goodFor={template.goodFor || template.description} spec={spec} />
                <Text variant="caption" tone="ink3" style={styles.sample}>
                  Shown with sample entries
                </Text>
                <TemplatePreview spec={spec} today={today} memoKey={specKey(template)} />
              </>
            ) : null}
          </>
        ) : null}
      </ScrollView>
      <View style={[styles.foot, { paddingBottom: Math.max(insets.bottom, SPACE.md) }]}>
        {setupFirst && template ? (
          <Button
            label="Use this template"
            verbatim
            onPress={() => {
              router.back();
              openSetup(router, template.slug, setupFirst);
            }}
            disabled={!usable}
            haptic="selection"
            accessibilityHint="Asks a few questions, then makes the app"
            testID="build-preview-setup"
            style={styles.footButton}
          />
        ) : (
          <>
            <Button
              label="Use This Template"
              onPress={() => pick("choose")}
              disabled={!usable}
              haptic="selection"
              accessibilityHint="Picks it, then make the app as it is or customise it"
              testID="build-preview-use"
              style={styles.footButton}
            />
            <Button
              label="Customise"
              variant="secondary"
              onPress={() => pick("customise")}
              disabled={!usable}
              haptic="selection"
              accessibilityHint="Picks it and opens the prompt to say how you will use it"
              testID="build-preview-customise"
              style={styles.footButton}
            />
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: SPACE.md, paddingTop: SPACE.lg, gap: SPACE.lg, paddingBottom: SPACE.xl },
  top: { flexDirection: "row", alignItems: "center", gap: SPACE.sm, marginBottom: -SPACE.sm },
  shrink: { flex: 1 },
  loading: { gap: SPACE.md },
  head: { gap: SPACE.xs },
  about: {
    gap: SPACE.lg,
    paddingVertical: SPACE.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.line,
  },
  section: { gap: SPACE.sm },
  table: { gap: 2 },
  fields: { lineHeight: 18 },
  seen: { flexDirection: "row", alignItems: "baseline", gap: SPACE.md, paddingVertical: SPACE.sm },
  seenRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: COLORS.line },
  seenTitle: { flex: 1, minWidth: 0 },
  sample: { marginBottom: -SPACE.sm },
  foot: {
    flexDirection: "row",
    gap: SPACE.sm,
    paddingTop: SPACE.sm + 4,
    paddingHorizontal: SPACE.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.line,
    backgroundColor: COLORS.bg,
  },
  footButton: { flex: 1 },
});
