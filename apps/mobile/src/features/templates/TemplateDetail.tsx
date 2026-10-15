// One template (web src/app/(app)/templates/[slug]/page.tsx + TemplateOverview + TemplateAbout): its icon, author and
// description, what the reader can do with it (TemplateActions), what it is good for, stores and shows, a draft's note,
// and the whole Overview drawn from sample entries, as an app made from it would look once it has entries. The name
// is the screen's large title. A draft is the publish preview: only its author can open it.
import { Stack } from "expo-router";
import { useMemo, useState, type ReactNode } from "react";
import { RefreshControl, StyleSheet, View } from "react-native";

import { overviewCards, storedTables } from "@storelah/shared/templates/describe";
import type { TemplateSpec } from "@storelah/shared/templates/spec";

import { AppIcon } from "@/features/apps/AppIcon";
import { ReadOnlyNotice } from "@/features/shell/ReadOnlyNotice";
import { ApiFailure } from "@/lib/api/client";
import { useTemplate } from "@/lib/api/queries/templates";
import { useSession } from "@/lib/auth/session";
import { Banner } from "@/ui/Banner";
import { Screen } from "@/ui/Screen";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, RADII, SPACE } from "@/ui/tokens";

import { bylineOf } from "./TemplateCard";
import { TemplateActions } from "./TemplateActions";
import { TemplatePreview } from "./TemplatePreview";
import { previewToday, specKey, specOf } from "./preview";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text variant="caption" tone="ink3" accessibilityRole="header" style={styles.sectionTitle}>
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
export function TemplateAbout({ goodFor, spec }: { goodFor: string; spec: TemplateSpec }) {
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

/**
 * Above a draft's preview: who can see it, what publishing shares and that the preview is sample data, then the build
 * rules the app does not follow (it still works).
 */
export function DraftNote({ warnings }: { warnings: readonly string[] }) {
  return (
    <View style={styles.note} testID="template-draft-note">
      <Text variant="label">Only you can see this draft.</Text>
      <Text variant="caption" tone="ink2">
        Publishing lists the app’s tables, columns and views under your name. Your entries are never included: the
        preview below is made-up sample data.
      </Text>
      {warnings.length > 0 ? (
        <View style={styles.warnings}>
          <Text variant="caption" tone="ink3">
            {warnings.length === 1
              ? "1 note on how it was exported"
              : `${warnings.length} notes on how it was exported`}
          </Text>
          {warnings.map((w) => (
            <Text key={w} variant="caption" tone="ink2">
              {`• ${w}`}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function Loading() {
  return (
    <View testID="template-loading" style={styles.loading}>
      <Skeleton width={56} height={56} radius={RADII.md} />
      <Skeleton width="70%" height={16} />
      <Skeleton height={44} radius={RADII.md} />
      <Skeleton height={44} radius={RADII.md} />
      <Skeleton height={220} radius={RADII.lg} />
    </View>
  );
}

export function TemplateDetail({ slug, onMissing }: { slug: string; onMissing: () => void }) {
  const { state } = useSession();
  const query = useTemplate(slug);
  const [pulling, setPulling] = useState(false);
  const today = useMemo(() => previewToday(), []);
  const template = query.data?.template;
  const spec = template ? specOf(template) : null;
  const missing = query.error instanceof ApiFailure && query.error.status === 404;

  async function onRefresh() {
    setPulling(true);
    try {
      await query.refetch();
    } finally {
      setPulling(false);
    }
  }

  const draft = template?.status === "draft";
  return (
    <>
      <Stack.Screen options={{ title: template?.name ?? "" }} />
      <Screen
        testID="template-screen"
        contentContainerStyle={styles.content}
        refreshControl={
          template ? <RefreshControl refreshing={pulling} onRefresh={() => void onRefresh()} /> : undefined
        }
      >
        <ReadOnlyNotice />
        {query.isPending ? <Loading /> : null}
        {query.error && !template ? (
          missing ? (
            <Banner
              tone="warn"
              title="This template is not available"
              message="It may have been unpublished or deleted. Other templates are in the gallery."
              action={{ label: "See Templates", onPress: onMissing }}
              testID="template-missing"
            />
          ) : (
            <Banner
              tone="bad"
              title="This template did not load"
              message="Check your connection, then try again."
              action={{ label: "Try Again", onPress: () => void query.refetch() }}
            />
          )
        ) : null}
        {template ? (
          <>
            <View style={styles.head}>
              <AppIcon app={template} size={56} />
              <View style={styles.headLines}>
                <Text variant="label" tone="ink2" tabular>
                  {draft ? `Draft by ${template.authorName}` : bylineOf(template)}
                </Text>
                {template.goodFor && template.description ? <Text tone="ink2">{template.description}</Text> : null}
              </View>
            </View>
            {state === "ready" ? (
              <TemplateActions slug={template.slug} name={template.name} draft={draft} mine={template.isMine} />
            ) : null}
            {spec ? (
              <>
                <TemplateAbout goodFor={template.goodFor || template.description} spec={spec} />
                {draft ? <DraftNote warnings={query.data?.warnings ?? []} /> : null}
                <View style={styles.preview}>
                  {draft ? null : (
                    <Text variant="caption" tone="ink3" style={styles.sectionTitle}>
                      Shown with sample entries
                    </Text>
                  )}
                  <TemplatePreview spec={spec} today={today} memoKey={specKey(template)} />
                </View>
              </>
            ) : null}
          </>
        ) : null}
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  content: { gap: SPACE.lg, paddingBottom: SPACE.xl * 2 },
  loading: { gap: SPACE.md },
  head: { flexDirection: "row", alignItems: "flex-start", gap: SPACE.md },
  headLines: { flex: 1, minWidth: 0, gap: SPACE.xs, paddingTop: SPACE.xs },
  about: {
    gap: SPACE.lg,
    paddingVertical: SPACE.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.line,
  },
  section: { gap: SPACE.sm },
  sectionTitle: { fontFamily: FONTS.medium },
  table: { gap: 2 },
  fields: { lineHeight: 18 },
  seen: { flexDirection: "row", alignItems: "baseline", gap: SPACE.md, paddingVertical: SPACE.sm },
  seenRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: COLORS.line },
  seenTitle: { flex: 1, minWidth: 0 },
  note: {
    gap: SPACE.sm,
    padding: SPACE.md,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
  },
  warnings: { gap: SPACE.xs, paddingTop: SPACE.xs },
  preview: { gap: SPACE.sm },
});
