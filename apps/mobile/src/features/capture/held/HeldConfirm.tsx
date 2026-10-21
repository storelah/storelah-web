// Where a held entry goes, asked one plain question at a time (the Expo app's choose-where-to-save drawer): "Which
// app?" over every app of the person's (pickApps: the server's best guesses first), names only, under the entry in
// quotes and its time; then "Which table?" only when that app has several, with Back. A choice hands the place to the
// parent, which closes the drawer and saves it in the background (save.ts: "Saving…", "Saved to Money", "Couldn't
// save"). Swiped away, it stays Unsaved.
//
// A known table waiting on a detail (heldMissing: the voice agent's question, or an entry routed to a table whose values
// could not be filled in) asks its question instead ("How much was it?", "What should be saved?") with only those
// inputs, Save, and a "Saving to" line naming the app. One whose details could not be read at all (unreadHold) says so
// first, plainly ("Couldn't read this one, fill it in."), over the same question and its empty fields. Discard throws the entry away. Saved or discarded elsewhere
// meanwhile (the web, the voice agent), a refused request shows how it ended instead of the error.
//
// It follows the ink it sits on (useInk): the held sheet's light page, or an entry's dark detail sheet (logs/Detail.tsx).
import { useRef, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";

import {
  DISCARD_BODY,
  HELD_FAILED,
  confirmBody,
  pickApps,
  type PickPlace,
  type PlaceApp,
  type Rows,
} from "@storelah/shared/capture/held-places";
import { heldMissing, placeName, unreadHold, UNREAD_NOTE } from "@storelah/shared/capture/held-reason";
import type { CaptureResponse, FieldDTO } from "@storelah/shared/domain/dto";
import { timeOfDay } from "@storelah/shared/logs/days";

import { failureText } from "@/lib/api/client";
import {
  getCaptureView,
  postCaptureAction,
  type CaptureAction,
  type CaptureActionReply,
} from "@/lib/api/queries/captures";
import { Button } from "@/ui/Button";
import { haptic } from "@/ui/haptics";
import { FADE_IN } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, onDark, RADII, SPACE, useInk } from "@/ui/tokens";

import { FieldValueInput } from "./EntryFields";
import { savedResult } from "./save";
import { touchesPlace } from "@storelah/shared/location";
import { skipLocate } from "../location";

const ROW_MIN_HEIGHT = 56;

export function HeldConfirm({
  result,
  onChange,
  onPick,
  heard,
  kind = "voice",
  aside,
}: {
  result: CaptureResponse;
  /** The capture as it now stands, after a save or a discard here, or finding it settled elsewhere. */
  onChange: (r: CaptureResponse) => void;
  /** A place was chosen: the parent closes and saves it in the background (save.ts). */
  onPick: (place: PickPlace) => void;
  /** What was said or typed, in quotes above the list. */
  heard?: string;
  kind?: "voice" | "text";
  /** Beside a missing detail's question: the sheet's close button. */
  aside?: ReactNode;
}) {
  const { capture } = result;
  const missing = result.collection ? heldMissing(capture, result.collection.fields) : null;

  /** The row as typed here, for a missing detail. */
  const [edits, setEdits] = useState<Rows | null>(null);
  /** The person set, changed or cleared the place here: theirs, never filled in from the phone after saving. */
  const [placeSet, setPlaceSet] = useState(false);
  /** The app chosen in step 1 when it has several tables (step 2). */
  const [app, setApp] = useState<PlaceApp | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** One request at a time, set before the re-render that disables the buttons: a quick second tap is ignored. */
  const inFlight = useRef(false);
  /** One choice per drawer: a quick second tap while it closes is ignored. */
  const picked = useRef(false);

  async function post(body: CaptureAction, busy: string): Promise<CaptureActionReply | null> {
    if (inFlight.current) return null;
    inFlight.current = true;
    setSaving(busy);
    setError(null);
    try {
      return await postCaptureAction(capture.id, body);
    } catch (e) {
      // Saved or discarded elsewhere meanwhile: show how it ended instead of the error.
      const now = await getCaptureView(capture.id).catch(() => null);
      inFlight.current = false;
      setSaving(null);
      if (now && now.capture.status !== "needs_confirmation") onChange(now);
      else {
        haptic.error();
        setError(failureText(e, busy === "discard" ? HELD_FAILED.discard : HELD_FAILED.confirm));
      }
      return null;
    }
  }

  // A known table waiting on a detail: the question, its inputs, Save and Discard.
  if (missing && result.collection) {
    const col = result.collection;
    // One row to answer into, even when the hold stored none (an entry the job gave up on after routing it).
    const rows = edits ?? (capture.entries?.length ? capture.entries : [{}]);
    const row = rows[0] ?? {};
    const fields = missing.keys.flatMap((k) => col.fields.find((f) => f.key === k) ?? []);
    const filledIn = (f: FieldDTO) => row[f.key] != null && row[f.key] !== "";
    // A routed entry the pipeline could not fill in needs one value to be worth saving; the agent's question, all of them.
    const answered = missing.any ? fields.some(filledIn) : fields.every(filledIn);
    const place: PickPlace = {
      collectionId: col.id,
      appName: col.appName,
      label: col.label,
      appSlug: col.appSlug,
      appIcon: col.appIcon ?? null,
      appIconColor: col.appIconColor ?? null,
      rows,
    };
    const save = async () => {
      const reply = await post(confirmBody(col.id, edits ?? undefined, { placeSet }), col.id);
      if (!reply) return;
      haptic.success();
      onChange(savedResult(result, place, reply));
    };
    const discard = async () => {
      if (!(await post(DISCARD_BODY, "discard"))) return;
      haptic.light();
      onChange({ ...result, capture: { ...capture, status: "discarded" } });
    };
    return (
      <View style={styles.body} testID="held-missing">
        <HeldHeading
          text={missing.question}
          note={unreadHold(capture) ? UNREAD_NOTE : undefined}
          heard={heard}
          kind={kind}
          aside={aside}
        />
        <View style={styles.inputs}>
          {fields.map((f, n) => (
            <View key={f.key} style={styles.labelled}>
              <Text variant="label" tone="ink2">
                {f.label}
              </Text>
              <FieldValueInput
                field={f}
                value={row[f.key]}
                autoFocus={n === 0}
                testID={`held-field-${f.key}`}
                onChange={(v) => {
                  const next = rows.map((r, i) => (i === 0 ? { ...r, [f.key]: v } : r));
                  if (touchesPlace(col.fields, rows, next)) {
                    setPlaceSet(true);
                    skipLocate(capture.id);
                  }
                  setEdits(next);
                }}
              />
            </View>
          ))}
        </View>
        <View style={styles.savingTo}>
          <Text variant="caption" tone="ink3">
            Saving to
          </Text>
          <Text variant="caption" tone="ink2" numberOfLines={1} style={styles.shrink}>
            {placeName(col.appName, col.label)}
          </Text>
        </View>
        {error ? (
          <Text variant="caption" tone="bad" accessibilityRole="alert" testID="held-error">
            {error}
          </Text>
        ) : null}
        <Button
          label="Save"
          loading={saving === col.id}
          disabled={!!saving || !answered}
          onPress={() => void save()}
          accessibilityHint={`Saves it to ${placeName(col.appName, col.label)}`}
          testID="held-save"
        />
        <Button
          label={saving === "discard" ? "Discarding…" : "Discard"}
          variant="ghost"
          onPress={() => void discard()}
          disabled={!!saving}
          accessibilityHint="Throws this entry away"
          testID="held-discard"
          style={styles.discard}
        />
      </View>
    );
  }

  // Where it goes, one question at a time: "Which app?", then "Which table?" only for an app with several. A choice
  // hands the place to the parent at once, which closes and saves it in the background.
  const pick = (p: PickPlace) => {
    if (picked.current) return;
    picked.current = true;
    onPick(p);
  };
  const said = heard || capture.transcript || null;
  const at = capture.createdAt ? timeOfDay(capture.createdAt) : null;

  if (app) {
    return (
      <Animated.View entering={FADE_IN} style={styles.body} testID="held-tables">
        <View style={styles.heading}>
          <PressableScale
            onPress={() => setApp(null)}
            feedback="opacity"
            accessibilityRole="button"
            accessibilityLabel="Back"
            accessibilityHint="Back to Which app?"
            testID="held-back"
            style={styles.back}
          >
            <Text variant="body" tone="ink2">
              Back
            </Text>
          </PressableScale>
          <Text variant="heading" testID="held-question">
            Which table?
          </Text>
          <Text variant="body" tone="ink3" numberOfLines={1}>
            {app.appName}
          </Text>
        </View>
        <View style={styles.choices}>
          {app.tables.map((t) => (
            <Choice
              key={t.collectionId}
              name={t.label}
              onPick={() => pick(t)}
              testID={`held-table-${t.collectionId}`}
            />
          ))}
        </View>
      </Animated.View>
    );
  }

  const apps = pickApps(result);
  return (
    <View style={styles.body} testID="held-picker">
      <View style={styles.heading}>
        <Text variant="heading" testID="held-question">
          Which app?
        </Text>
        {said ? (
          <Text variant="body" tone="ink3" numberOfLines={2} testID="held-heard">
            “{said}”{at ? ` · ${at}` : ""}
          </Text>
        ) : null}
      </View>
      <View style={styles.choices}>
        {apps.map((a) => {
          const only = a.tables.length === 1 ? a.tables[0] : null;
          return (
            <Choice
              key={a.appId}
              name={a.appName || only?.label || ""}
              sub={only && only.label !== a.appName ? only.label : undefined}
              onPick={() => (only ? pick(only) : setApp(a))}
              testID={`held-app-${a.appId}`}
            />
          );
        })}
      </View>
    </View>
  );
}

/**
 * A held entry's heading: the question, `aside` beside it, then `note` (why it is asked, when that needs saying) and,
 * smaller and grey, what was heard or typed. Also the voice session's heading (T46).
 */
export function HeldHeading({
  text,
  note,
  heard,
  kind = "voice",
  aside,
}: {
  text: string;
  note?: string;
  heard?: string;
  kind?: "voice" | "text";
  aside?: ReactNode;
}) {
  return (
    <View style={styles.heading}>
      <View style={styles.headingRow}>
        <Text variant="heading" style={styles.shrink} testID="held-question">
          {text}
        </Text>
        {aside}
      </View>
      {note ? (
        <Text variant="body" tone="ink2" testID="held-note">
          {note}
        </Text>
      ) : null}
      {heard ? (
        <Text variant="body" tone="ink3" testID="held-heard">
          {kind === "text" ? "You typed" : "You said"} “{heard}”
        </Text>
      ) : null}
    </View>
  );
}

/** A place to tap, at least 56pt tall: its name and, muted, one short line under it. Names only, no icons. */
function Choice({ name, sub, onPick, testID }: { name: string; sub?: string; onPick: () => void; testID?: string }) {
  // The page's grey on the held sheet's white; on a dark ground (an entry's detail) the raised grey, as SheetClose does.
  const ink = useInk();
  return (
    <PressableScale
      onPress={onPick}
      haptic="light"
      accessibilityRole="button"
      accessibilityLabel={sub ? `${name}, ${sub}` : name}
      testID={testID}
      style={[styles.choice, { backgroundColor: onDark(ink) ? ink.surface2 : COLORS.surface }]}
    >
      <Text variant="body" numberOfLines={1}>
        {name}
      </Text>
      {sub ? (
        <Text variant="caption" tone="ink3" numberOfLines={1}>
          {sub}
        </Text>
      ) : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  body: { gap: SPACE.md },
  heading: { gap: SPACE.xs },
  headingRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm + 4 },
  shrink: { flexShrink: 1 },
  inputs: { gap: SPACE.md - 4 },
  labelled: { gap: SPACE.xs + 2 },
  savingTo: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  choices: { gap: SPACE.sm },
  choice: {
    justifyContent: "center",
    minHeight: ROW_MIN_HEIGHT,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm,
    borderRadius: RADII.md,
    borderCurve: "continuous",
  },
  back: { alignSelf: "flex-start", minHeight: 44, minWidth: 44, justifyContent: "center" },
  discard: { alignSelf: "center" },
});
