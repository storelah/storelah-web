// The Build screen (web src/app/(app)/build/page.tsx + BuildPrompt.tsx). Templates come first: Storelah's three
// featured ones (FEATURED_TEMPLATE_SLUGS), in that order, as the pick grid; a card opens the template's preview in a
// sheet (app/build/preview/[slug].tsx) with "Use This Template" and "Customise". Picked, the template stands at the
// top with two ways on:
//  - "Create App": the template is used as it is (POST /api/templates/:slug/adopt, the same request as "Use Template"
//    on its page); the screen shows the app being made, then Build closes and the new app opens in the Apps tab.
//  - "Customise": the prompt comes up on the keyboard with the template as a chip, the text box and the model picker.
//    What the words start (the conversation with the builder) is handed in as `onSend`.
// `template` is the pick it opens with (/build?template=<slug>, a template page's "Customise Template"). Build sits
// outside the tabs, so the tab bar and the dock are not on screen here.
import { FlashList, type FlashListRef } from "@shopify/flash-list";
import { useIsFocused, useNavigation, useRoute, useRouter } from "expo-router";
import type { NavigationProp, RouteProp } from "expo-router/react-navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type TextInput,
} from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { builtIn } from "@storelah/shared/templates/gallery";

import { ReadOnlyNotice } from "@/features/shell/ReadOnlyNotice";
import { openSetup } from "@/features/setup/draft";
import { previewToday, specOf, type Template } from "@/features/templates/preview";
import { needsSetup } from "@storelah/shared/templates/spec";
import { failureText } from "@/lib/api/client";
import { useAdoptTemplate, useTemplate, useTemplates } from "@/lib/api/queries/templates";
import { useSession } from "@/lib/auth/session";
import { LINKS } from "@/lib/links";
import { useBuildPick, type TemplateChoice } from "@/store/build-pick";
import { Banner } from "@/ui/Banner";
import { label } from "@/ui/copy";
import { haptic } from "@/ui/haptics";
import { FADE_IN } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, RADII, SPACE } from "@/ui/tokens";

import { Chosen, PickCard, PickEmpty, PickHeading, PickSkeleton } from "./Pick";
import { Prompt } from "./Prompt";

/** From this width the grid has two columns, as the gallery does. */
const TWO_UP = 700;

/** Build's own route (app/build/index.tsx) and the param it opens with. */
type BuildParams = { index: { template?: string } };

/** Using a template as it is: the adopt request, then into the new app. */
export type Adoption = { state: "working" | "error"; template: TemplateChoice; error?: string };

const keyOf = (t: Template) => t.slug;
const choiceOf = (t: Pick<Template, "slug" | "name">): TemplateChoice => ({ slug: t.slug, name: t.name });

/** The app being made from the template, or why it could not be (web BuildPrompt's Thinking, in the same words). */
function AdoptionCard({ adoption, onRetry }: { adoption: Adoption; onRetry: () => void }) {
  if (adoption.state === "error") {
    return (
      <Banner
        tone="bad"
        title="Could not build the app"
        message={adoption.error}
        action={{ label: "Try Again", onPress: onRetry }}
        testID="build-adopt-error"
      />
    );
  }
  const title = "Building your app";
  const step = `Making your app from ${adoption.template.name}`;
  return (
    <View
      testID="build-adopt-working"
      // One element, read as it shows: the heading, then the step.
      accessible
      accessibilityLabel={`${title}. ${step}`}
      accessibilityLiveRegion="polite"
      style={styles.adopting}
    >
      <ActivityIndicator color={COLORS.ink3} />
      <View style={styles.adoptingText}>
        <Text variant="label">{title}</Text>
        <Text variant="caption" tone="ink3" numberOfLines={1}>
          {step}
        </Text>
      </View>
    </View>
  );
}

/**
 * The ?template= pick, once read: the template's name comes with it. Unknown slugs pick nothing.
 * Applied, the param is taken off Build's route. Build is singular (RootStack.tsx): a later /build?template=<slug>
 * brings this same screen forward with that param, and only a changed param picks again, so after an un-pick or
 * another pick, "Customise Template" on the same template must come in as a change.
 */
function useInitialPick(slug: string | undefined, listed: Template[] | undefined) {
  // This screen's own route: router.setParams would set the focused route's, a sheet's if one is over Build.
  const navigation = useNavigation<NavigationProp<BuildParams, "index">>();
  const route = useRoute<RouteProp<BuildParams, "index">>();
  const choose = useBuildPick((s) => s.choose);
  const known = slug ? listed?.find((t) => t.slug === slug) : undefined;
  // A template not in Build's grid (a community template, or the reader's own draft) is read on its own.
  const one = useTemplate(slug && listed && !known ? slug : "");
  const found = known ?? one.data?.template;
  useEffect(() => {
    if (!slug || !found) return;
    choose(choiceOf(found), "choose");
    // The param comes off on the next frame: brought forward, Build is handed it in a state its navigator commits
    // after this screen's effects run, which would put back a param taken off here.
    const frame = requestAnimationFrame(() => {
      // Replaced, not merged: setParams would keep the key, as `?template=undefined`. The route's other params stay.
      const { template: _template, ...rest } = route.params ?? {};
      navigation.replaceParams(rest);
    });
    return () => cancelAnimationFrame(frame);
  }, [slug, found, choose, navigation, route.params]);
}

export function BuildScreen({ template, onSend }: { template?: string; onSend?: (text: string) => void }) {
  const router = useRouter();
  const focused = useIsFocused();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const columns = width >= TWO_UP ? 2 : 1;
  const { state } = useSession();
  const canWrite = state === "ready";
  const query = useTemplates({ detail: true });
  const adopt = useAdoptTemplate();
  const picked = useBuildPick((s) => s.picked);
  const mode = useBuildPick((s) => s.mode);
  const choose = useBuildPick((s) => s.choose);
  const unpick = useBuildPick((s) => s.unpick);
  const [adoption, setAdoption] = useState<Adoption | null>(null);
  const [composer, setComposer] = useState(0);
  const input = useRef<TextInput>(null);
  const list = useRef<FlashListRef<Template>>(null);
  // Where the list rests at its top, and where it is. Under iOS's large title the top is above 0 (minus the header's
  // full height), set by iOS itself before anyone scrolls: read from the scroll events up to the first drag, the
  // lowest offset seen then. Going back to 0 instead leaves the list under an expanded title that no longer tracks it
  // (Create App behind the bar, out of reach). 0 on Android.
  const restTop = useRef(0);
  const offset = useRef<number | null>(null);
  const dragged = useRef(false);
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    offset.current = y;
    if (!dragged.current) restTop.current = Math.min(restTop.current, y);
  }, []);
  const onScrollBeginDrag = useCallback(() => {
    dragged.current = true;
  }, []);
  const today = useMemo(() => previewToday(), []);
  const templates = useMemo(() => (query.data ? builtIn(query.data.templates) : undefined), [query.data]);
  useInitialPick(template, query.data ? [...query.data.templates, ...query.data.mine] : undefined);

  // Each visit to Build starts afresh: the pick lives only as long as the screen.
  useEffect(() => () => useBuildPick.getState().unpick(), []);

  // A pick (from a card far down the grid, through its preview sheet) shows its Create App / Customise, or the
  // prompt's words, at the top of the list: the list goes back up to them, or they would be out of sight above. Not
  // animated: the preview sheet still covers Build when the pick is made, so the jump is never seen, and Create App is
  // already in place (not still moving under a tap) when the sheet has gone.
  const pickedSlug = picked?.slug;
  useEffect(() => {
    // Not when it is already there, or has not been scrolled at all (a pick from a link, as Build opens).
    if (!pickedSlug || offset.current === null || offset.current <= restTop.current + 1) return;
    list.current?.scrollToOffset({ offset: restTop.current, animated: false });
  }, [pickedSlug, mode]);

  // A template with setup goes into its setup: it can't be made as it is or customised.
  const pickedTemplate = query.data
    ? [...query.data.templates, ...query.data.mine].find((t) => t.slug === pickedSlug)
    : undefined;
  const pickedSpec = pickedTemplate ? specOf(pickedTemplate) : null;
  const setupFirst = pickedSpec && needsSetup(pickedSpec) ? pickedSpec.setup?.steps[0]?.id : undefined;

  const customising = !!picked && mode === "customise" && adoption === null && canWrite;
  // The prompt gets the keyboard when it opens and whenever Build is back on top (its sheets closed).
  useEffect(() => {
    if (focused && customising) input.current?.focus();
  }, [focused, customising]);

  const onOpen = useCallback((slug: string) => router.push(LINKS.buildPreview(slug)), [router]);
  const renderItem = useCallback(
    ({ item }: { item: Template }) => (
      <View style={styles.cell}>
        <PickCard template={item} today={today} picked={picked?.slug === item.slug} onOpen={onOpen} />
      </View>
    ),
    [today, picked?.slug, onOpen],
  );

  async function create(t: TemplateChoice) {
    if (adoption?.state === "working") return;
    setAdoption({ state: "working", template: t });
    try {
      const made = await adopt.mutateAsync(t.slug);
      haptic.success();
      // Build closes and the new app opens in the Apps tab.
      router.dismissTo(LINKS.app(made.slug));
    } catch (e) {
      haptic.error();
      setAdoption({ state: "error", template: t, error: failureText(e) });
    }
  }

  function drop() {
    setAdoption(null);
    unpick();
  }

  // Under the heading while there are no cards: their shape as they load, a line when Storelah has none to offer.
  const noCards = adoption ? null : query.isPending ? <PickSkeleton /> : templates?.length === 0 ? <PickEmpty /> : null;

  const header = (
    <View style={styles.header}>
      <ReadOnlyNotice />
      {adoption ? (
        <Animated.View entering={FADE_IN} style={styles.block}>
          <AdoptionCard adoption={adoption} onRetry={() => void create(adoption.template)} />
          {adoption.state === "error" ? (
            <PressableScale
              onPress={drop}
              accessibilityRole="button"
              accessibilityLabel={label("Pick Another Template")}
              testID="build-adopt-other"
              style={styles.other}
            >
              <Text variant="label" system tone="accent">
                {label("Pick Another Template")}
              </Text>
            </PressableScale>
          ) : null}
        </Animated.View>
      ) : picked ? (
        <Animated.View key={`${picked.slug}-${mode}`} entering={FADE_IN} style={styles.block}>
          {mode === "customise" && canWrite ? (
            <Text tone="ink2">
              {`Tell the builder how you'll use ${picked.name}: what you track, how often, and what you want to see.`}
            </Text>
          ) : (
            <Chosen
              picked={picked}
              disabled={!canWrite}
              onPreview={() => onOpen(picked.slug)}
              onUnpick={unpick}
              setup={!!setupFirst}
              onCreate={() => (setupFirst ? openSetup(router, picked.slug, setupFirst) : void create(picked))}
              onCustomise={() => choose(picked, "customise")}
            />
          )}
        </Animated.View>
      ) : (
        <Text tone="ink2">
          What&apos;s your new app like? Pick a template, then use it as it is or tell the builder how you&apos;ll use
          it.
        </Text>
      )}
      {adoption ? null : (
        <>
          <PickHeading onBrowse={() => router.push(LINKS.templates)} />
          {query.isError && !query.data ? (
            <Banner
              tone="bad"
              title="Templates did not load"
              message="Check your connection, then try again."
              action={{ label: "Try Again", onPress: () => void query.refetch() }}
            />
          ) : null}
        </>
      )}
    </View>
  );

  return (
    <View testID="build-screen" style={styles.root}>
      <FlashList
        ref={list}
        onScroll={onScroll}
        onScrollBeginDrag={onScrollBeginDrag}
        // Lets the list go back to its resting top above 0 (iOS, under the large title): see `restTop`.
        scrollToOverflowEnabled
        key={columns}
        testID="build-pick"
        data={adoption ? [] : (templates ?? [])}
        numColumns={columns}
        renderItem={renderItem}
        keyExtractor={keyOf}
        extraData={picked?.slug}
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: SPACE.md - SPACE.sm,
          paddingBottom: (customising ? composer : 0) + SPACE.xl,
        }}
        ListHeaderComponent={header}
        ListEmptyComponent={noCards}
      />
      {customising ? (
        <KeyboardStickyView
          offset={{ closed: 0, opened: insets.bottom }}
          style={[styles.composer, { paddingBottom: insets.bottom + SPACE.sm }]}
          onLayout={(e) => setComposer(e.nativeEvent.layout.height)}
        >
          <Prompt picked={picked} onUnpick={unpick} onSend={onSend} inputRef={input} />
        </KeyboardStickyView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  header: { gap: SPACE.lg, paddingHorizontal: SPACE.sm, paddingTop: SPACE.sm, paddingBottom: SPACE.lg },
  block: { gap: SPACE.sm },
  other: { alignSelf: "flex-start", minHeight: 44, justifyContent: "center" },
  cell: { flex: 1, paddingHorizontal: SPACE.sm, paddingBottom: SPACE.xl },
  adopting: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.md,
    padding: SPACE.md,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
    backgroundColor: COLORS.surface,
  },
  adoptingText: { flex: 1, minWidth: 0, gap: 2 },
  composer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: SPACE.sm,
    paddingHorizontal: SPACE.sm + 4,
    backgroundColor: COLORS.bg,
  },
});
