// Designing a view for an app (web DesignViewBox.tsx). At the end of the Overview, "Add Component" opens the design
// sheet (app/apps/[slug]/design.tsx): what the person asks for is composed on the server from the standard blocks,
// previewed here with example or real data (ViewPreview) and added from the preview. The model runs on the existing
// backend; the app only sends the request and draws the answer.
import { useRouter, type Href } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Keyboard, StyleSheet, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { MAX_PROMPT_CHARS, MIN_DESIGN_REQUEST_CHARS } from "@storelah/shared/ai/prompt-limits";
import { activeTheme } from "@storelah/shared/theme/palettes";

import { ApiFailure } from "@/lib/api/client";
import { useAppBundle } from "@/lib/api/queries/apps";
import { useDesignView } from "@/lib/api/queries/views";
import { label } from "@/ui/copy";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { AppThemeProvider, COLORS, FONTS, PLACEHOLDER, RADII, SPACE, TYPE } from "@/ui/tokens";

import { ViewPreview } from "./ViewPreview";

/** What the server is doing while it designs (web DesignViewBox STEPS), one every STEP_S seconds, holding the last. */
export const DESIGN_STEPS = [
  "Reading your app's tables",
  "Composing the view",
  "Checking every field and number it uses",
];
const STEP_S = 3;

/** The sheet of an app, by slug. */
export const designHref = (slug: string) => `/apps/${encodeURIComponent(slug)}/design` as Href;

/** The dashed button at the end of the Overview that opens the design sheet. */
export function AddComponentButton({ slug }: { slug: string }) {
  const router = useRouter();
  return (
    <PressableScale
      onPress={() => router.push(designHref(slug))}
      accessibilityRole="button"
      accessibilityLabel={label("Add Component")}
      accessibilityHint="Describe a view and AI designs it from your tables"
      testID="add-component"
      style={styles.add}
    >
      <Icon name="add" size={18} tone="ink2" strokeWidth={2} />
      <Text variant="label" tone="ink2" system>
        {label("Add Component")}
      </Text>
    </PressableScale>
  );
}

/** Seconds since mount, ticking once a second. */
function useElapsed(): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const id = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(id);
  }, []);
  return seconds;
}

/** Mounted while the server designs: what it is doing and for how long. */
function Working() {
  const elapsed = useElapsed();
  const step = DESIGN_STEPS[Math.min(Math.floor(elapsed / STEP_S), DESIGN_STEPS.length - 1)];
  return (
    <View
      style={styles.working}
      accessible
      accessibilityLiveRegion="polite"
      accessibilityLabel={`Designing your component. ${step}`}
      testID="design-working"
    >
      <ActivityIndicator color={COLORS.ink2} />
      <View style={styles.grow}>
        <Text variant="label" system>
          Designing your component
        </Text>
        <Text variant="caption" tone="ink3" numberOfLines={1}>
          {step}
        </Text>
      </View>
      <Text variant="caption" tone="ink3" tabular>
        {`${elapsed}s`}
      </Text>
    </View>
  );
}

export function DesignViewBox({ slug, onClose }: { slug: string; onClose: () => void }) {
  const { data: bundle } = useAppBundle(slug);
  const theme = useMemo(() => (bundle ? activeTheme(bundle.app) : null), [bundle]);
  const design = useDesignView(slug);
  const text = useRef("");
  const [ready, setReady] = useState(false);
  const busy = design.isPending;

  const onChangeText = (next: string) => {
    text.current = next;
    const ok = next.trim().length >= MIN_DESIGN_REQUEST_CHARS;
    setReady((was) => (was === ok ? was : ok));
  };

  const submit = () => {
    const request = text.current.trim();
    if (request.length < MIN_DESIGN_REQUEST_CHARS || busy) return;
    Keyboard.dismiss();
    design.mutate(request, { onSuccess: () => haptic.success(), onError: () => haptic.error() });
  };

  const failure = design.error
    ? design.error instanceof ApiFailure
      ? design.error.message
      : "Check your connection, then try again."
    : null;

  return (
    <AppThemeProvider theme={theme}>
      <KeyboardAwareScrollView
        testID="design-sheet"
        bottomOffset={SPACE.lg}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
      >
        <View style={styles.header}>
          <Text variant="title" style={styles.grow}>
            {label("Add Component")}
          </Text>
          <PressableScale
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
            testID="design-close"
            style={styles.close}
          >
            <Icon name="close" size={20} tone="ink2" />
          </PressableScale>
        </View>
        <Text tone="ink2" style={styles.lede}>
          Say what you want to see. It is designed from this app&apos;s tables, and you see it before it is added.
        </Text>
        <View style={styles.field}>
          <TextInput
            autoFocus
            defaultValue=""
            onChangeText={onChangeText}
            onSubmitEditing={submit}
            submitBehavior="submit"
            returnKeyType="send"
            enablesReturnKeyAutomatically
            multiline
            editable={!busy}
            maxLength={MAX_PROMPT_CHARS}
            placeholder="What do you want to see?"
            placeholderTextColor={PLACEHOLDER}
            accessibilityLabel="Describe the component"
            testID="design-input"
            style={styles.input}
          />
          <PressableScale
            onPress={submit}
            disabled={!ready || busy}
            accessibilityRole="button"
            accessibilityLabel="Create"
            accessibilityState={{ disabled: !ready || busy, busy }}
            haptic="light"
            testID="design-create"
            style={[styles.send, (!ready || busy) && styles.sendOff]}
          >
            <Icon name="send" size={18} tone="onStrong" strokeWidth={1.8} />
          </PressableScale>
        </View>
        {busy ? <Working /> : null}
        {failure ? (
          <Text variant="label" tone="bad" accessibilityRole="alert" testID="design-error" style={styles.regular}>
            {failure}
          </Text>
        ) : null}
        {design.data && !busy ? (
          <ViewPreview
            key={design.submittedAt}
            view={design.data}
            slug={slug}
            colors={theme?.chart}
            onAdded={onClose}
          />
        ) : null}
      </KeyboardAwareScrollView>
    </AppThemeProvider>
  );
}

const styles = StyleSheet.create({
  add: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: SPACE.sm,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: COLORS.lineStrong,
  },
  content: { padding: SPACE.md, paddingTop: SPACE.lg, gap: SPACE.md },
  header: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  close: { width: 44, height: 44, marginRight: -SPACE.sm, alignItems: "center", justifyContent: "center" },
  lede: { fontSize: TYPE.md, lineHeight: 20 },
  grow: { flex: 1, minWidth: 0 },
  field: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: SPACE.sm,
    padding: 6,
    paddingLeft: SPACE.md,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.line,
    backgroundColor: COLORS.bg,
  },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    maxHeight: 132,
    paddingTop: 11,
    paddingBottom: 11,
    fontFamily: FONTS.regular,
    fontSize: TYPE.lg,
    lineHeight: 22,
    color: COLORS.ink,
  },
  send: {
    width: 44,
    height: 44,
    borderRadius: RADII.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.accent,
  },
  sendOff: { opacity: 0.4 },
  working: { flexDirection: "row", alignItems: "center", gap: SPACE.sm + 4, paddingHorizontal: SPACE.xs },
  regular: { fontFamily: FONTS.regular, paddingHorizontal: SPACE.xs },
});
