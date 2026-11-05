// One template (web src/app/(app)/templates/[slug]/page.tsx + TemplateOverview + TemplateAbout): its author (and its
// description beside a "good for" line only, templateCopy), what the reader can do with it (TemplateActions), its
// story and the things to say to it, a draft's note, and the whole Overview drawn from sample entries, as an app made
// from it would look once it has entries. The name is the screen's large title. A draft is the publish preview: only
// its author can open it.
import { Stack } from "expo-router";
import { useMemo, useState } from "react";
import { RefreshControl, StyleSheet, View } from "react-native";

import { templateCopy } from "@storelah/shared/templates/describe";

import { ReadOnlyNotice } from "@/features/shell/ReadOnlyNotice";
import { ApiFailure } from "@/lib/api/client";
import { useTemplate } from "@/lib/api/queries/templates";
import { useSession } from "@/lib/auth/session";
import { Banner } from "@/ui/Banner";
import { Screen } from "@/ui/Screen";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { COLORS, RADII, SPACE } from "@/ui/tokens";

import { bylineOf } from "./TemplateCard";
import { TemplateActions } from "./TemplateActions";
import { TemplatePreview } from "./TemplatePreview";
import { previewToday, specKey, specOf } from "./preview";

/**
 * Its story, one person's use of it (else its "good for" line, else its description, for a template anyone
 * publishes), and "Say it like this": the things to say to it, each as a quote, left out when it has none.
 */
function TemplateStory({ story, examples }: { story: string; examples: readonly string[] }) {
  if (!story && !examples.length) return null;
  return (
    <View style={styles.about} testID="template-story">
      {story ? <Text>{story}</Text> : null}
      {examples.length > 0 ? (
        <View style={styles.section} testID="template-examples">
          <Text variant="eyebrow" accessibilityRole="header">
            Say it like this
          </Text>
          {examples.map((e, i) => (
            <Text key={`${i}-${e}`}>{`“${e}”`}</Text>
          ))}
        </View>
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
  const copy = template ? templateCopy(template) : null;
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
              <Text variant="label" tone="ink2" tabular>
                {bylineOf(template)}
              </Text>
              {copy?.lead ? <Text tone="ink2">{copy.lead}</Text> : null}
            </View>
            {state === "ready" ? (
              <TemplateActions slug={template.slug} name={template.name} draft={draft} mine={template.isMine} />
            ) : null}
            {copy ? <TemplateStory story={copy.story} examples={copy.examples} /> : null}
            {spec ? (
              <>
                {draft ? <DraftNote warnings={query.data?.warnings ?? []} /> : null}
                <View style={styles.preview}>
                  {draft ? null : <Text variant="eyebrow">Shown with sample entries</Text>}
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
  head: { gap: SPACE.xs },
  about: {
    gap: SPACE.lg,
    paddingVertical: SPACE.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.line,
  },
  section: { gap: SPACE.sm },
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
