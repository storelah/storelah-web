// Sharing an app's structure as a template (web PublishTemplateSection + the draft page's TemplateActions). On the
// Settings view, above Delete, "Publish as Template" opens the publish sheet (app/apps/[slug]/publish.tsx): a name and
// a description (the app's, to start with), a category and, optionally, who it is for make a draft
// (POST /api/templates). The sheet then shows the draft (only its author sees it, and what the export left out) and
// publishes it (POST .../publish) or discards it (DELETE). Entries never leave the account: the export carries tables,
// columns and views only.
import { useRouter, type Href } from "expo-router";
import { useMemo, useState } from "react";
import { AccessibilityInfo, Keyboard, StyleSheet, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { TEMPLATE_GOOD_FOR_MAX, type TemplateCategory } from "@storelah/shared/domain/enums";
import { TEMPLATE_CATEGORY_LABELS, categoryOptions } from "@storelah/shared/templates/gallery";
import { activeTheme } from "@storelah/shared/theme/palettes";

import { deleteCopy } from "@/features/templates/TemplateActions";
import { failureText } from "@/lib/api/client";
import { useAppBundle, type AppBundle } from "@/lib/api/queries/apps";
import {
  useCreateTemplate,
  useDeleteTemplate,
  usePublishTemplate,
  type TemplateDetail,
} from "@/lib/api/queries/templates";
import { confirmDestructive } from "@/ui/alerts";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { label } from "@/ui/copy";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { AppThemeProvider, COLORS, RADII, SPACE } from "@/ui/tokens";

import { OptionPills, TextField } from "./inputs";

/** The publish sheet of an app, by slug. */
export const publishHref = (slug: string) => `/apps/${encodeURIComponent(slug)}/publish` as Href;

/** The Settings view's row that opens the publish sheet. */
export function PublishTemplateSection({ slug }: { slug: string }) {
  const router = useRouter();
  return (
    <View style={styles.section} testID="publish-template">
      <View style={styles.text}>
        <Text variant="heading">{label("Publish as a Template")}</Text>
        <Text tone="ink2">Anyone can start an app from its tables and views. Your entries stay private.</Text>
      </View>
      <Button
        label="Publish as Template…"
        variant="secondary"
        onPress={() => router.push(publishHref(slug))}
        testID="publish-template-open"
      />
    </View>
  );
}

type Draft = { template: TemplateDetail["template"]; warnings: string[]; skipped: string[] };

/** The sheet's own title, the app's copy: sentence case on Android like a stack header's (ui/copy.ts). */
function SheetHeader({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <View style={styles.header}>
      <Text variant="title" style={styles.grow}>
        {label(title)}
      </Text>
      <PressableScale
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Close"
        testID="publish-close"
        style={styles.close}
      >
        <Icon name="close" size={20} tone="ink2" />
      </PressableScale>
    </View>
  );
}

function PublishForm({
  app,
  onDraft,
}: {
  app: Pick<AppBundle["app"], "slug" | "name" | "description">;
  onDraft: (draft: Draft) => void;
}) {
  const create = useCreateTemplate();
  const [name, setName] = useState(app.name.slice(0, 60));
  const [description, setDescription] = useState(app.description.slice(0, 300));
  const [category, setCategory] = useState<TemplateCategory | null>(null);
  const [goodFor, setGoodFor] = useState("");
  const busy = create.isPending;
  const ready = name.trim().length > 0 && category !== null;

  const submit = () => {
    if (!ready || busy || category === null) return;
    Keyboard.dismiss();
    create.mutate(
      {
        appSlug: app.slug,
        name: name.trim(),
        description: description.trim(),
        goodFor: goodFor.trim(),
        category,
      },
      {
        onSuccess: (res) => {
          haptic.success();
          onDraft({ template: res.template, warnings: res.warnings, skipped: res.skipped });
        },
        onError: () => haptic.error(),
      },
    );
  };

  return (
    <>
      <Text tone="ink2">You see it before anything is published.</Text>
      <TextField
        label="Name"
        value={name}
        onChangeText={setName}
        maxLength={60}
        editable={!busy}
        autoComplete="off"
        testID="publish-name"
      />
      <OptionPills
        label="Category"
        options={categoryOptions}
        value={category}
        onChange={setCategory}
        disabled={busy}
        testID="publish-category"
      />
      <TextField
        label="Description"
        value={description}
        onChangeText={setDescription}
        placeholder="What it tracks"
        maxLength={300}
        multiline
        editable={!busy}
        testID="publish-description"
      />
      <TextField
        label="Good for (optional)"
        value={goodFor}
        onChangeText={setGoodFor}
        placeholder="Who it suits, e.g. small cafés that take catering orders"
        maxLength={TEMPLATE_GOOD_FOR_MAX}
        editable={!busy}
        autoComplete="off"
        testID="publish-good-for"
      />
      {create.error ? (
        <Text variant="label" tone="bad" accessibilityRole="alert" testID="publish-error">
          {failureText(create.error, "The template was not made. Check your connection, then try again.")}
        </Text>
      ) : null}
      <Button
        label="Preview"
        onPress={submit}
        disabled={!ready}
        loading={busy}
        accessibilityHint={category === null ? "Pick a category first" : undefined}
        testID="publish-preview"
      />
    </>
  );
}

function DraftReview({
  draft,
  onPublished,
  onDiscarded,
}: {
  draft: Draft;
  onPublished: () => void;
  onDiscarded: () => void;
}) {
  const publish = usePublishTemplate();
  const discard = useDeleteTemplate();
  const t = draft.template;
  const busy = publish.isPending || discard.isPending;
  const notes = [...draft.skipped.map((s) => `Left out: ${s}`), ...draft.warnings];
  const error = publish.error ?? discard.error;
  const counts = [
    `${t.collections} ${t.collections === 1 ? "table" : "tables"}`,
    `${t.components} ${t.components === 1 ? "view" : "views"}`,
  ].join(" · ");

  const onPublish = () =>
    publish.mutate(t.slug, {
      onSuccess: () => {
        haptic.success();
        AccessibilityInfo.announceForAccessibility(`${t.name} published`);
        onPublished();
      },
      onError: () => haptic.error(),
    });

  const onDiscard = async () => {
    const copy = deleteCopy(t.name, true);
    const ok = await confirmDestructive(copy.title, copy.message, copy.confirm, { verbatim: true });
    if (!ok) return;
    discard.mutate(t.slug, { onSuccess: onDiscarded, onError: () => haptic.error() });
  };

  return (
    <>
      <View style={styles.preview} testID="publish-draft">
        <Text variant="heading">{t.name}</Text>
        <Text variant="caption" tone="ink2">
          {`${TEMPLATE_CATEGORY_LABELS[t.category]} · ${counts}`}
        </Text>
        {t.description ? <Text tone="ink2">{t.description}</Text> : null}
        {t.goodFor ? <Text variant="caption" tone="ink2">{`Good for: ${t.goodFor}`}</Text> : null}
      </View>
      <View style={styles.text}>
        <Text variant="label">Only you can see this draft.</Text>
        <Text tone="ink2">
          Publishing lists the app&apos;s tables, columns and views under your name. Your entries are never included.
        </Text>
      </View>
      {notes.length > 0 ? (
        <View style={styles.notes} testID="publish-notes">
          <Text variant="label" tone="ink2">
            {notes.length === 1 ? "1 note on how it was exported" : `${notes.length} notes on how it was exported`}
          </Text>
          {notes.map((n) => (
            <Text key={n} variant="caption" tone="ink2">
              {`• ${n}`}
            </Text>
          ))}
        </View>
      ) : null}
      {error ? (
        <Text variant="label" tone="bad" accessibilityRole="alert" testID="publish-error">
          {failureText(error, "Something went wrong. Check your connection, then try again.")}
        </Text>
      ) : null}
      <Button
        label="Publish"
        onPress={onPublish}
        loading={publish.isPending}
        disabled={busy}
        testID="publish-confirm"
      />
      <Button
        label="Discard Draft"
        variant="ghost"
        onPress={() => void onDiscard()}
        loading={discard.isPending}
        disabled={busy}
        testID="publish-discard"
      />
    </>
  );
}

export function PublishSheet({ slug, onClose }: { slug: string; onClose: () => void }) {
  const { data: bundle, error, refetch } = useAppBundle(slug);
  const theme = useMemo(() => (bundle ? activeTheme(bundle.app) : null), [bundle]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [published, setPublished] = useState(false);

  let body;
  if (published && draft) {
    body = (
      <Banner
        tone="ok"
        testID="publish-done"
        title={label`“${draft.template.name}” is published`}
        verbatim
        message="Anyone can start an app from it in Templates. It is listed under Your Templates in your profile."
        action={{ label: "Done", onPress: onClose }}
      />
    );
  } else if (draft) {
    body = <DraftReview draft={draft} onPublished={() => setPublished(true)} onDiscarded={onClose} />;
  } else if (bundle) {
    body = <PublishForm app={bundle.app} onDraft={setDraft} />;
  } else if (error) {
    body = (
      <Banner
        tone="bad"
        title="This app did not load"
        message="Check your connection, then try again."
        action={{ label: "Try Again", onPress: () => void refetch() }}
      />
    );
  } else {
    body = <Skeleton height={220} radius={RADII.lg} />;
  }

  return (
    <AppThemeProvider theme={theme}>
      <KeyboardAwareScrollView
        testID="publish-sheet"
        bottomOffset={SPACE.lg}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
      >
        <SheetHeader title={draft ? "Your Draft" : "Publish as a Template"} onClose={onClose} />
        {body}
      </KeyboardAwareScrollView>
    </AppThemeProvider>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: SPACE.md,
    padding: SPACE.md,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
    backgroundColor: COLORS.surface,
  },
  text: { gap: SPACE.xs },
  content: { padding: SPACE.md, paddingTop: SPACE.lg, gap: SPACE.md },
  header: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  close: { width: 44, height: 44, marginRight: -SPACE.sm, alignItems: "center", justifyContent: "center" },
  grow: { flex: 1, minWidth: 0 },
  preview: {
    gap: SPACE.xs,
    padding: SPACE.md,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.line,
    backgroundColor: COLORS.bg,
  },
  notes: { gap: SPACE.xs, padding: SPACE.md, borderRadius: RADII.md, backgroundColor: COLORS.surface },
});
