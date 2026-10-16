// What the reader can do with a template (web src/app/(app)/templates/[slug]/TemplateActions.tsx). Anyone: "Customise
// Template" (Build with it picked, where the builder fits it to how they work) and "Use Template" (a new app exactly
// like it, then straight to that app). Its author: Publish while it is a draft, Unpublish once it is listed, and
// Delete (or Discard Draft) either way, behind a destructive confirmation. A read-only session sees none of them.
import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, StyleSheet, View } from "react-native";

import { ApiFailure } from "@/lib/api/client";
import {
  useAdoptTemplate,
  useDeleteTemplate,
  usePublishTemplate,
  useUnpublishTemplate,
} from "@/lib/api/queries/templates";
import { LINKS } from "@/lib/links";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { haptic } from "@/ui/haptics";
import { SPACE } from "@/ui/tokens";

type Action = "adopt" | "publish" | "unpublish" | "delete";

/** What failed, in words that say what to do (the server's message when it sent one). */
export function failureText(e: unknown): string {
  // A request that never got an answer (offline, a dropped connection) throws a plain error, not an ApiFailure.
  if (!(e instanceof ApiFailure) || e.action === "retry") return "Check your connection, then try again.";
  return e.message || "Something went wrong. Try again.";
}

/** The confirmation before a delete: a draft is discarded, a published template stops being listed. */
export function deleteCopy(name: string, draft: boolean): { title: string; message: string; confirm: string } {
  return draft
    ? { title: "Discard This Draft?", message: "Your app stays as it is.", confirm: "Discard" }
    : {
        title: `Delete “${name}”?`,
        message: "It is no longer listed for anyone. Apps already made from it, yours included, stay.",
        confirm: "Delete",
      };
}

export function TemplateActions({
  slug,
  name,
  draft,
  mine,
}: {
  slug: string;
  name: string;
  draft: boolean;
  mine: boolean;
}) {
  const router = useRouter();
  const adopt = useAdoptTemplate();
  const publish = usePublishTemplate();
  const unpublish = useUnpublishTemplate();
  const remove = useDeleteTemplate();
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(action: Action) {
    if (busy) return;
    setBusy(action);
    setError(null);
    try {
      if (action === "adopt") {
        const made = await adopt.mutateAsync(slug);
        haptic.success();
        // The template screens close and the new app opens in the Apps tab.
        router.dismissTo(LINKS.app(made.slug));
        return;
      }
      if (action === "delete") {
        await remove.mutateAsync(slug);
        haptic.success();
        // Back to the gallery, which is always below a template page (app/templates/_layout.tsx's anchor).
        router.dismissTo(LINKS.templates);
        return;
      }
      await (action === "publish" ? publish : unpublish).mutateAsync(slug);
      haptic.success();
      setBusy(null);
    } catch (e) {
      haptic.error();
      setError(failureText(e));
      setBusy(null);
    }
  }

  function confirmDelete() {
    const copy = deleteCopy(name, draft);
    Alert.alert(copy.title, copy.message, [
      { text: "Cancel", style: "cancel" },
      { text: copy.confirm, style: "destructive", onPress: () => void run("delete") },
    ]);
  }

  return (
    <View style={styles.root}>
      {draft ? (
        <Button
          label="Publish"
          onPress={() => void run("publish")}
          loading={busy === "publish"}
          disabled={!!busy && busy !== "publish"}
          accessibilityHint="Lists it in the gallery under your name"
          testID="template-publish"
        />
      ) : (
        <>
          <Button
            label="Customise Template"
            onPress={() => router.push(LINKS.buildFrom(slug))}
            disabled={!!busy}
            accessibilityHint="Opens Build with this template picked"
            testID="template-customise"
          />
          <Button
            label="Use Template"
            variant="secondary"
            onPress={() => void run("adopt")}
            loading={busy === "adopt"}
            disabled={!!busy && busy !== "adopt"}
            accessibilityHint="Makes a new app exactly like it"
            testID="template-adopt"
          />
        </>
      )}
      {mine && !draft ? (
        <Button
          label="Unpublish"
          variant="secondary"
          onPress={() => void run("unpublish")}
          loading={busy === "unpublish"}
          disabled={!!busy && busy !== "unpublish"}
          accessibilityHint="Takes it out of the gallery; only you can see it"
          testID="template-unpublish"
        />
      ) : null}
      {mine ? (
        <Button
          label={draft ? "Discard Draft" : "Delete"}
          variant="ghost"
          onPress={confirmDelete}
          loading={busy === "delete"}
          disabled={!!busy && busy !== "delete"}
          testID="template-delete"
        />
      ) : null}
      {error ? <Banner tone="bad" title="That did not work" message={error} testID="template-action-error" /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: SPACE.sm },
});
