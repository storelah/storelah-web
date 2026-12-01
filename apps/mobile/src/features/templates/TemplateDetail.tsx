// One template (web src/app/(app)/templates/[slug]/page.tsx + TemplateOverview + TemplateAbout): its author (and its
// description beside a "good for" line only, templateCopy), what the reader can do with it (TemplateActions), its
// story and the things to say to it, and the whole Overview drawn from sample entries, as an app made from it would
// look once it has entries. The name is the screen's large title. Only Storelah's published templates open.
import { useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { templateCopy } from "@storelah/shared/templates/describe";
import { needsSetup, type TemplateSpec } from "@storelah/shared/templates/spec";

import { openSetup } from "@/features/setup/draft";
import { BoldLine, Cta, Foot, FLOW_TEXT, GlassBack, Hint } from "@/features/setup/parts";
import { ReadOnlyNotice } from "@/features/shell/ReadOnlyNotice";
import { ApiFailure, failureText } from "@/lib/api/client";
import { useAdoptTemplate, useTemplate, yoursNow } from "@/lib/api/queries/templates";
import { useSession } from "@/lib/auth/session";
import { LINKS } from "@/lib/links";
import { useHomeStore } from "@/store/home";
import { Banner } from "@/ui/Banner";
import { haptic } from "@/ui/haptics";
import { Screen } from "@/ui/Screen";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { FONTS, RADII, SPACE, useThemedStyles, type ThemeLook } from "@/ui/tokens";

import { bylineOf } from "./TemplateCard";
import { TemplateActions } from "./TemplateActions";
import { HomePreview } from "./HomePreview";
import { TemplatePreview } from "./TemplatePreview";
import { previewToday, specKey, specOf } from "./preview";

/**
 * Its story, one person's use of it (else its "good for" line, else its description, for a template anyone
 * publishes), and "Say it like this": the things to say to it, each as a quote, left out when it has none.
 */
function TemplateStory({ story, examples }: { story: string; examples: readonly string[] }) {
  const themed = useThemedStyles(makeThemed);
  if (!story && !examples.length) return null;
  return (
    <View style={[styles.about, themed.line]} testID="template-story">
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
 * Storelah's own template (`poc.html` SCREENS.template, SCREENS.todoTpl): its name, "Storelah · New", a phone with Home on
 * it, the Story with its figures in bold, "Say it like this", then "Use this template" held at the foot: its setup, or
 * for one with none (To-do) the app made as it is, landing on its app page over the Shelf (docs/design/todo-template
 * README: "lands on To-do's app page"). Someone who already has its app (`yours`: one each) gets "Open Expenses" there
 * instead, which opens their app's page the same way: another would only be refused.
 */
function StorelahTemplatePage({
  template,
  spec,
  canWrite,
  yours,
}: {
  template: NonNullable<ReturnType<typeof useTemplate>["data"]>["template"];
  spec: TemplateSpec;
  canWrite: boolean;
  yours: { slug: string; name: string } | null;
}) {
  const router = useRouter();
  const client = useQueryClient();
  const selectAppsPage = useHomeStore((s) => s.selectAppsPage);
  const adopt = useAdoptTemplate();
  const [problem, setProblem] = useState("");
  const { top } = useSafeAreaInsets();
  const themed = useThemedStyles(makeThemed);
  const copy = templateCopy(template);
  const today = spec.preview?.today ?? previewToday();
  const first = spec.setup?.steps[0]?.id;
  // The template screens close onto Home's Shelf and the app's page opens over it (`poc.html` td-use: stack home, todo),
  // so its back comes to the Shelf, never to the retired app Home page. One routing action: POP_TO the Apps tab's app
  // route, which pushes it over Home there. A dismiss to Home then a push in the same tick would have the push worked
  // out before the dismiss's nested params reach the tabs (React Navigation reads them as the navigators render).
  const openApp = (slug: string) => {
    selectAppsPage();
    router.dismissTo(LINKS.app(slug));
  };
  // No setup: the app as it is. One made meanwhile (409, one each) is opened instead.
  const use = async () => {
    setProblem("");
    try {
      const made = await adopt.mutateAsync(template.slug);
      haptic.success();
      openApp(made.slug);
    } catch (e) {
      const had = e instanceof ApiFailure && e.status === 409 ? await yoursNow(client, template.slug) : null;
      if (had) return openApp(had.slug);
      haptic.error();
      setProblem(failureText(e));
    }
  };
  return (
    <View style={[styles.setupPage, themed.page, { paddingTop: top }]} testID="template-screen">
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView contentContainerStyle={styles.setupBody}>
        <View style={styles.setupTop}>
          <GlassBack onPress={() => router.back()} testID="BackButton" />
        </View>
        <Text style={[styles.setupTitle, themed.ink]} accessibilityRole="header">
          {template.name}
        </Text>
        <Text style={[styles.setupByline, themed.ink2]}>{bylineOf(template)}</Text>
        <HomePreview spec={spec} today={today} memoKey={specKey(template)} templateSlug={template.slug} />
        <View style={[styles.setupAbout, themed.line]} testID="template-story">
          {copy.story ? <BoldLine text={copy.story} style={FLOW_TEXT.body} /> : null}
          {copy.examples.length > 0 ? (
            <View style={styles.setupSay} testID="template-examples">
              <Text style={[styles.setupEyebrow, themed.secondary]} accessibilityRole="header">
                Say it like this
              </Text>
              {copy.examples.map((e, i) => (
                <Text key={`${i}-${e}`} style={FLOW_TEXT.body}>{`“${e}”`}</Text>
              ))}
            </View>
          ) : null}
        </View>
      </ScrollView>
      {yours ? (
        <Foot>
          <Cta label={`Open ${yours.name}`} onPress={() => openApp(yours.slug)} testID="template-open" />
        </Foot>
      ) : canWrite ? (
        <Foot>
          {problem ? <Hint text={problem} bad center testID="template-use-problem" /> : null}
          <Cta
            label="Use this template"
            loading={adopt.isPending}
            onPress={() => (first ? openSetup(router, template.slug, first) : void use())}
            testID="template-use"
          />
        </Foot>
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

  const copy = template ? templateCopy(template) : null;
  // Storelah's own designs: a template with setup, or one whose layout is the template's (Expenses, To-do).
  if (template && spec && (needsSetup(spec) || spec.layout?.fixed))
    return (
      <StorelahTemplatePage
        template={template}
        spec={spec}
        canWrite={state === "ready"}
        yours={query.data?.yours ?? null}
      />
    );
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
            {state === "ready" ? <TemplateActions slug={template.slug} /> : null}
            {copy ? <TemplateStory story={copy.story} examples={copy.examples} /> : null}
            {spec ? (
              <>
                <View style={styles.preview}>
                  <Text variant="eyebrow">Shown with sample entries</Text>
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
  },
  section: { gap: SPACE.sm },
  preview: { gap: SPACE.sm },
  setupPage: { flex: 1 },
  setupBody: { gap: SPACE.md, paddingHorizontal: SPACE.md, paddingBottom: SPACE.md },
  setupTop: { flexDirection: "row", minHeight: 44 },
  setupTitle: { fontFamily: FONTS.semibold, fontSize: 32, lineHeight: 38, letterSpacing: -0.6 },
  setupByline: { marginTop: -12, fontFamily: FONTS.medium, fontSize: 16, lineHeight: 22 },
  setupAbout: {
    gap: SPACE.lg,
    paddingVertical: SPACE.lg,
    borderTopWidth: 1,
    borderBottomWidth: 1,
  },
  setupSay: { gap: SPACE.sm },
  setupEyebrow: { fontFamily: FONTS.medium, fontSize: 14, lineHeight: 18 },
});

// Colour only, one set per scheme (useThemedStyles): the page, the title and byline, the hairlines, the eyebrow.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    page: { backgroundColor: t.ink.bg },
    ink: { color: t.ink.ink },
    ink2: { color: t.ink.ink2 },
    line: { borderColor: t.ink.line },
    secondary: { color: t.secondaryText },
  });
