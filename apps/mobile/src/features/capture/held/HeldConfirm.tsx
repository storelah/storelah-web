// A held entry, settled in one tap (web HeldConfirm.tsx). An entry is held almost always because the app it belongs to
// was unclear, so the sheet asks that and nothing else: "Which app is this for?" over the places offered (shared
// offeredPlaces: most likely first, no percentages), then "Another app…", which opens every other app of the person's
// (with its tables when it has several). A tap on a place saves the entry there at once (POST /api/captures/:id); what
// would be saved is folded away under "What will be saved", still editable, and its edits go with that place.
//
// A known table waiting on a detail (heldMissing: the voice agent's question, or an entry routed to a table whose values
// could not be filled in) asks its question instead ("How much was it?", "What should be saved?") with only those
// inputs, Save, and a "Saving to" line naming the app. Discard throws the entry away. Saved or discarded elsewhere
// meanwhile (the web, the voice agent), a refused request shows how it ended instead of the error.
import { useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import Animated, { FadeIn, FadeOut, useReducedMotion } from "react-native-reanimated";

import {
  confirmBody,
  DISCARD_BODY,
  offeredPlaces,
  otherPlaces,
  placeFields,
  type PickPlace,
  type Rows,
} from "@storelah/shared/capture/held-places";
import { heldMissing, placeName } from "@storelah/shared/capture/held-reason";
import type { CaptureResponse, FieldDTO } from "@storelah/shared/domain/dto";

import { AppIcon } from "@/features/apps/AppIcon";
import { ApiFailure } from "@/lib/api/client";
import {
  getCaptureView,
  postCaptureAction,
  type CaptureAction,
  type CaptureActionReply,
} from "@/lib/api/queries/captures";
import { Button } from "@/ui/Button";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, RADII, SPACE } from "@/ui/tokens";

import { EntryFields, FieldValueInput } from "./EntryFields";

const ROW_MIN_HEIGHT = 56;
const ICON = 32;

/**
 * A failed request in words: the server's when it answered (every validation message), else `offline`, which says
 * what did not happen and how to fix it (the request never reached the server).
 */
export function failureText(e: unknown, offline: string): string {
  if (e instanceof ApiFailure) return e.errors.length ? e.errors.join("; ") : e.message;
  return offline;
}

const NOT_SAVED = "Not saved. Check your connection, then try again.";
const NOT_DISCARDED = "Not discarded. Check your connection, then try again.";

export function HeldConfirm({
  result,
  onChange,
  heard,
  kind = "voice",
  aside,
}: {
  result: CaptureResponse;
  /** The capture as it now stands, after a save, a discard, or finding it settled elsewhere. */
  onChange: (r: CaptureResponse) => void;
  /** What was said or typed, under the question. */
  heard?: string;
  kind?: "voice" | "text";
  /** Beside the question: the sheet's close button. */
  aside?: ReactNode;
}) {
  const reduced = useReducedMotion();
  const { capture } = result;
  const offered = offeredPlaces(result);
  const fieldsOf = (id: string): FieldDTO[] => placeFields(result, id);
  const missing = result.collection ? heldMissing(capture, result.collection.fields) : null;

  /** The rows as edited here, per table; a table not edited saves what was built for it. */
  const [edits, setEdits] = useState<Record<string, Rows>>({});
  const previewable = offered.filter((p) => p.rows?.length && fieldsOf(p.collectionId).length);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const preview = previewable.find((p) => p.collectionId === previewId) ?? previewable[0];
  const [showFields, setShowFields] = useState(false);
  // Nothing offered (an open question): every app is shown straight away.
  const [more, setMore] = useState(offered.length === 0);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rowsOf = (p: Pick<PickPlace, "collectionId" | "rows">): Rows => edits[p.collectionId] ?? p.rows ?? [];
  /** One request at a time, set before the re-render that disables the rows: a quick second tap is ignored. */
  const inFlight = useRef(false);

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
        setError(failureText(e, busy === "discard" ? NOT_DISCARDED : NOT_SAVED));
      }
      return null;
    }
  }

  /** One tap: saved into that table. The rows edited here go with it; else the server uses or builds its own. */
  async function saveTo(place: PickPlace) {
    const reply = await post(confirmBody(place.collectionId, edits[place.collectionId]), place.collectionId);
    if (!reply) return;
    haptic.success();
    // Narrowed, not cast: only the saved reply carries the table's fields and entries.
    const saved = "fields" in reply ? reply : null;
    onChange({
      ...result,
      // The table's fields from the server: a table picked from "Another app…" has none here.
      collection: {
        id: place.collectionId,
        key: "",
        label: place.label,
        appSlug: place.appSlug,
        appName: place.appName,
        appIcon: place.appIcon,
        appIconColor: place.appIconColor,
        // The wire field leaves out its owners; they are this capture's tenant and the table just saved into.
        fields:
          saved?.fields.map((f) => ({ ...f, tenantId: capture.tenantId, collectionId: place.collectionId })) ??
          fieldsOf(place.collectionId),
      },
      capture: {
        ...capture,
        status: "confirmed",
        collectionId: place.collectionId,
        entries: saved?.entries ?? rowsOf(place),
      },
    });
  }

  async function discard() {
    if (!(await post(DISCARD_BODY, "discard"))) return;
    haptic.light();
    onChange({ ...result, capture: { ...capture, status: "discarded" } });
  }

  const fade = reduced ? FadeIn.duration(1) : FadeIn.duration(180);
  const errorLine = error ? (
    <Text variant="caption" tone="bad" accessibilityRole="alert" testID="held-error">
      {error}
    </Text>
  ) : null;
  const discardButton = (
    <Button
      label={saving === "discard" ? "Discarding…" : "Discard"}
      variant="ghost"
      onPress={() => void discard()}
      disabled={!!saving}
      accessibilityHint="Throws this entry away"
      testID="held-discard"
      style={styles.discard}
    />
  );
  const disclosure = (body: ReactNode) => (
    <View style={styles.disclosure}>
      <PressableScale
        onPress={() => setShowFields((o) => !o)}
        accessibilityRole="button"
        accessibilityLabel="What will be saved"
        accessibilityState={{ expanded: showFields }}
        feedback="opacity"
        testID="held-preview-toggle"
        style={styles.disclosureHead}
      >
        <Text variant="label" tone="ink2">
          What will be saved
        </Text>
        <View style={showFields && styles.flipped}>
          <Icon name="chevronDown" size={16} tone="ink3" strokeWidth={1.8} />
        </View>
      </PressableScale>
      {showFields ? (
        <Animated.View entering={fade} exiting={FadeOut.duration(100)} style={styles.disclosureBody}>
          {body}
        </Animated.View>
      ) : null}
    </View>
  );

  // A known table waiting on a detail: the question, its inputs, and Save.
  if (missing && result.collection) {
    const col = result.collection;
    // One row to answer into, even when the hold stored none (an entry the job gave up on after routing it).
    const rows = edits[col.id] ?? (capture.entries?.length ? capture.entries : [{}]);
    const row = rows[0] ?? {};
    const fields = missing.keys.flatMap((k) => col.fields.find((f) => f.key === k) ?? []);
    const set = (next: Rows) => setEdits((cur) => ({ ...cur, [col.id]: next }));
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
    return (
      <View style={styles.body} testID="held-missing">
        <HeldHeading text={missing.question} heard={heard} kind={kind} aside={aside} />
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
                onChange={(v) => set(rows.map((r, i) => (i === 0 ? { ...r, [f.key]: v } : r)))}
              />
            </View>
          ))}
        </View>
        <View style={styles.savingTo}>
          <Text variant="caption" tone="ink3">
            Saving to
          </Text>
          <AppIcon app={{ slug: col.appSlug, name: col.appName, icon: col.appIcon }} size={18} />
          <Text variant="caption" tone="ink2" numberOfLines={1} style={styles.shrink}>
            {placeName(col.appName, col.label)}
          </Text>
        </View>
        {disclosure(<EntryFields fields={col.fields} rows={rows} editable={!saving} onChange={set} />)}
        {errorLine}
        <Button
          label="Save"
          loading={saving === col.id}
          disabled={!!saving || !answered}
          onPress={() => void saveTo(place)}
          accessibilityHint={`Saves it to ${placeName(col.appName, col.label)}`}
          testID="held-save"
        />
        {discardButton}
      </View>
    );
  }

  const others = otherPlaces(result, offered);
  const choice = (p: PickPlace, opts: { icon?: boolean; name?: string } = {}) => (
    <Choice
      key={p.collectionId}
      icon={
        opts.icon === false ? undefined : (
          <AppIcon app={{ slug: p.appSlug, name: p.appName, icon: p.appIcon }} size={ICON} />
        )
      }
      name={opts.name ?? (p.appName || p.label)}
      sub={opts.name ? undefined : p.appName && p.label !== p.appName ? p.label : undefined}
      saving={saving === p.collectionId}
      disabled={!!saving}
      onPick={() => void saveTo(p)}
      testID={`held-place-${p.collectionId}`}
    />
  );

  return (
    <View style={styles.body} testID="held-picker">
      <HeldHeading text="Which app is this for?" heard={heard} kind={kind} aside={aside} />
      <View style={styles.choices}>
        {offered.map((p) => choice(p))}
        {others.length > 0 ? (
          <Choice
            icon={
              <View style={styles.moreIcon}>
                <Icon name="apps" size={20} tone="ink3" strokeWidth={1.8} />
              </View>
            }
            name="Another app…"
            expanded={more}
            disabled={!!saving}
            onPick={() => setMore((m) => !m)}
            testID="held-more"
          />
        ) : null}
        {more ? (
          <Animated.View entering={fade} style={styles.others} testID="held-others">
            {others.map((app) =>
              app.tables.length === 1 ? (
                choice(app.tables[0])
              ) : (
                <View key={app.appId} style={styles.appGroup}>
                  <View style={styles.appHead} accessibilityRole="header">
                    <AppIcon app={{ slug: app.appSlug, name: app.appName, icon: app.appIcon }} size={18} />
                    <Text variant="caption" tone="ink3">
                      {app.appName}
                    </Text>
                  </View>
                  {app.tables.map((p) => choice(p, { icon: false, name: p.label }))}
                </View>
              ),
            )}
          </Animated.View>
        ) : null}
      </View>
      {preview
        ? disclosure(
            <>
              {previewable.length > 1 ? (
                <View style={styles.tabs} accessibilityRole="tablist">
                  {previewable.map((p) => {
                    const on = p.collectionId === preview.collectionId;
                    return (
                      <PressableScale
                        key={p.collectionId}
                        onPress={() => setPreviewId(p.collectionId)}
                        haptic="selection"
                        accessibilityRole="tab"
                        accessibilityLabel={`In ${placeName(p.appName, p.label)}`}
                        accessibilityState={{ selected: on }}
                        testID={`held-preview-${p.collectionId}`}
                        style={[styles.tab, on && styles.tabOn]}
                      >
                        <Text variant="caption" tone={on ? "ink" : "ink3"}>
                          In {placeName(p.appName, p.label)}
                        </Text>
                      </PressableScale>
                    );
                  })}
                </View>
              ) : null}
              <EntryFields
                fields={fieldsOf(preview.collectionId)}
                rows={rowsOf(preview)}
                editable={!saving}
                onChange={(rows) => setEdits((cur) => ({ ...cur, [preview.collectionId]: rows }))}
              />
            </>,
          )
        : null}
      {errorLine}
      {discardButton}
    </View>
  );
}

/**
 * A held entry's heading: the question, `aside` beside it, then smaller and grey what was heard or typed. Also the
 * voice session's heading (T46).
 */
export function HeldHeading({
  text,
  heard,
  kind = "voice",
  aside,
}: {
  text: string;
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
      {heard ? (
        <Text variant="body" tone="ink3" testID="held-heard">
          {kind === "text" ? "You typed" : "You said"} “{heard}”
        </Text>
      ) : null}
    </View>
  );
}

/** A place to tap, at least 56pt tall: its icon, its name and (muted) its table. While it saves, it says so. */
function Choice({
  icon,
  name,
  sub,
  saving,
  expanded,
  disabled,
  onPick,
  testID,
}: {
  icon?: ReactNode;
  name: string;
  sub?: string;
  saving?: boolean;
  /** Set for "Another app…": it opens a list rather than saving. */
  expanded?: boolean;
  disabled?: boolean;
  onPick: () => void;
  testID?: string;
}) {
  const opens = expanded !== undefined;
  return (
    <PressableScale
      onPress={onPick}
      disabled={disabled}
      haptic={opens ? "selection" : "light"}
      accessibilityRole="button"
      accessibilityLabel={sub ? `${name}, ${sub}` : name}
      accessibilityHint={opens ? undefined : "Saves the entry here"}
      accessibilityState={{ disabled: !!disabled, busy: !!saving, ...(opens ? { expanded } : {}) }}
      testID={testID}
      style={[styles.choice, !icon && styles.choiceBare, saving && styles.choiceBusy]}
    >
      {icon}
      <View style={styles.choiceText}>
        <Text variant="body" numberOfLines={1} tone={disabled && !saving ? "ink3" : "ink"}>
          {name}
        </Text>
        {sub ? (
          <Text variant="caption" tone="ink3" numberOfLines={1}>
            {sub}
          </Text>
        ) : null}
      </View>
      {saving ? (
        <View style={styles.savingNow}>
          <ActivityIndicator size="small" color={COLORS.ink2} />
          <Text variant="caption" tone="ink2">
            Saving…
          </Text>
        </View>
      ) : (
        <View style={expanded && styles.flipped}>
          <Icon name={opens ? "chevronDown" : "chevronRight"} size={16} tone="ink3" strokeWidth={1.8} />
        </View>
      )}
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
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm + 4,
    minHeight: ROW_MIN_HEIGHT,
    paddingHorizontal: SPACE.sm + 4,
    paddingVertical: SPACE.sm,
    borderRadius: RADII.md,
    borderCurve: "continuous",
    backgroundColor: COLORS.surface,
  },
  choiceBare: { paddingLeft: SPACE.md },
  choiceBusy: { backgroundColor: COLORS.surface2 },
  choiceText: { flex: 1, minWidth: 0 },
  savingNow: { flexDirection: "row", alignItems: "center", gap: 6 },
  moreIcon: { width: ICON, height: ICON, alignItems: "center", justifyContent: "center" },
  others: { gap: SPACE.sm, paddingTop: SPACE.xs },
  appGroup: { gap: 6 },
  appHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    paddingHorizontal: SPACE.xs,
    paddingTop: SPACE.xs,
  },
  flipped: { transform: [{ rotate: "180deg" }] },
  disclosure: { gap: SPACE.sm },
  disclosureHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 44,
    paddingHorizontal: SPACE.xs,
  },
  disclosureBody: { gap: SPACE.sm },
  tabs: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  tab: {
    minHeight: 32,
    justifyContent: "center",
    paddingHorizontal: SPACE.sm + 4,
    borderRadius: RADII.pill,
    borderCurve: "continuous",
  },
  tabOn: { backgroundColor: COLORS.surface2 },
  discard: { alignSelf: "center" },
});
