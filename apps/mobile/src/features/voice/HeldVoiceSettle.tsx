// A held capture settled by talking (web HeldCaptureDrawer.tsx `Settle`): the held sheet's mic opens a voice session on
// the capture from the tap, and the agent joins already asking where it goes ("Expenses or Workouts?"), so the person
// just answers. The sheet shows, live: the decision model's distribution over the candidate apps (a tap on one picks
// it), the entry as it would be saved (a tap on a value edits it), and at the foot the mic, what was last said, and
// Save. As soon as the agent is confident (a clear reply, or Save) it files the entry and confirms the capture; the
// sheet then shows how it ended. Swiped away, the session (and the mic) closes and the entry stays waiting. If the
// session cannot start, the sheet goes back to the one-tap picker and says why.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { tableChoices, type TableOption } from "@storelah/shared/capture/distribution";
import { heldMissing } from "@storelah/shared/capture/held-reason";
import type { CaptureResponse } from "@storelah/shared/domain/dto";
import { heldTurnId, reviseData, type IngestEvent } from "@storelah/shared/voice/contracts";
import { createEditPatch } from "@storelah/shared/voice/edit-patch";

import { skipLocate } from "@/features/capture/location";
import {
  changedValues,
  eventOptions,
  eventPlace,
  pickedPlace,
  settleEvent,
  settledBy,
  settleFromCapture,
  unsentEdits,
  type SettlePlace,
} from "@storelah/shared/voice/held-settle";
import { HELD_AGENT_STATE_LABEL, lastSaid, shownAgentState } from "@storelah/shared/voice/session";

import { Distribution } from "@/features/capture/held/Distribution";
import { EntryFields } from "@/features/capture/held/EntryFields";
import { HeldHeading } from "@/features/capture/held/HeldConfirm";
import { Button } from "@/ui/Button";
import { label } from "@/ui/copy";
import { Text } from "@/ui/Text";
import { SPACE } from "@/ui/tokens";

import { Level, MicToggle } from "./controls";
import { MicMeter } from "./MicMeter";
import type { VoiceDeps } from "./session";
import { useVoiceRoom } from "./useVoiceRoom";

/** Edits are sent to the agent this long after the last keystroke. */
const SEND_EDITS_MS = 500;

export function HeldVoiceSettle({
  captureId,
  result,
  heard,
  kind,
  aside,
  onSettled,
  onUnavailable,
  deps,
}: {
  captureId: string;
  result: CaptureResponse;
  heard?: string;
  kind: "voice" | "text";
  /** Beside the question: the sheet's close button. */
  aside?: ReactNode;
  /** The agent filed the entry. */
  onSettled: () => void;
  /** The session could not start: back to the picker, with why. */
  onUnavailable: (why: string) => void;
  deps?: VoiceDeps;
}) {
  const { session: s, state: v } = useVoiceRoom(deps);
  const turnId = heldTurnId(captureId);
  const title =
    (result.collection && heldMissing(result.capture, result.collection.fields)?.question) || "Which app is this for?";
  const [initial] = useState(() => settleFromCapture(result));
  const [options, setOptions] = useState(initial.options);
  /** A table tapped, shown at once until the agent's answer for it arrives. */
  const [picked, setPicked] = useState<SettlePlace | null>(null);
  /** Values typed here and not yet echoed back by the agent: they show over its copy of the entry. */
  const [edits, setEdits] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Unsent edits, per picked table (a pick starts a new generation: a failed send of the old table never comes back).
  const [patch] = useState(createEditPatch);
  /** Tables (by id) whose place the person set, changed or cleared in this drawer. */
  const placeTouched = useRef(new Set<string>());
  const sendTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ onSettled, onUnavailable });
  useEffect(() => {
    latest.current = { onSettled, onUnavailable };
  });

  // Opened by the mic tap that mounted this: the session starts at once, on this capture.
  useEffect(() => {
    void s.connect({ captureId });
  }, [s, captureId]);

  const event = settleEvent(v.events, captureId);
  const settled = settledBy(event);

  // Could not start, or the session ended before the agent settled it: back to the picker.
  const [joined, setJoined] = useState(false);
  if (v.phase === "connected" && !joined) setJoined(true);
  const ended = v.phase === "idle" && !settled && (v.error != null || joined);
  useEffect(() => {
    if (ended) latest.current.onUnavailable(v.error ?? "The voice session ended.");
  }, [ended, v.error]);
  const settledIn = settled ? (event?.collection_id ?? null) : null;
  useEffect(() => {
    if (!settled) return;
    // Saved by voice or by Save into a table whose place the person touched here: the phone's position is never
    // attached (the agent marks the capture placeSet too).
    if (settledIn && placeTouched.current.has(settledIn)) skipLocate(captureId);
    latest.current.onSettled();
  }, [settled, settledIn, captureId]);

  // A new word from the agent: its ranking replaces the last one (a reply with no table vote keeps it), and a tap is
  // answered once it names a table.
  const [seen, setSeen] = useState<IngestEvent | null>(null);
  if (event !== seen) {
    setSeen(event);
    const ranked = eventOptions(event);
    if (ranked) setOptions(ranked);
    if (event?.collection_id) setPicked(null);
  }
  const named = eventPlace(event);
  const place = picked ?? named ?? initial.place;
  const draft = { ...(named && event ? event.fields : initial.data), ...edits };

  useEffect(
    () => () => {
      if (sendTimer.current) clearTimeout(sendTimer.current);
    },
    [],
  );

  const ready = v.phase === "connected" && !!v.agent;

  function pick(o: TableOption) {
    if (!ready || o.collectionId === place?.collectionId) return;
    setPicked(pickedPlace(result, o));
    // Values belong to a table: unsent edits for the old one are dropped.
    if (sendTimer.current) clearTimeout(sendTimer.current);
    patch.clear();
    setEdits({});
    setProblem(null);
    s.revise({ turn_id: turnId, collection_id: o.collectionId }).catch((e: Error) => setProblem(e.message));
  }

  async function flushEdits(): Promise<void> {
    if (sendTimer.current) clearTimeout(sendTimer.current);
    sendTimer.current = null;
    const batch = patch.take();
    const { data } = batch;
    if (!Object.keys(data).length) return;
    try {
      await patch.track(s.revise({ turn_id: turnId, data: reviseData(data) }));
    } catch (e) {
      // Refused or not sent: the edits stay pending (typed-over values win), so Save does not drop them; unless
      // another table was picked meanwhile, whose entry they do not belong to.
      patch.restore(batch);
      throw e;
    }
    // Echoed back in the agent's event now: drop what was sent unless it was typed over meanwhile.
    setEdits((cur) => unsentEdits(cur, data));
  }

  function edit(next: Record<string, unknown>) {
    const changed = changedValues(next, draft);
    // A place set, changed or cleared here is the person's, in the table it was set in: decided at Save (placeTouched).
    if (place && Object.keys(changed).some((k) => place.columns.some((c) => c.key === k && c.type === "location")))
      placeTouched.current.add(place.collectionId);
    patch.add(changed);
    setEdits((cur) => ({ ...cur, ...changed }));
    if (sendTimer.current) clearTimeout(sendTimer.current);
    sendTimer.current = setTimeout(() => void flushEdits().catch((e: Error) => setProblem(e.message)), SEND_EDITS_MS);
  }

  async function save() {
    setSaving(true);
    setProblem(null);
    try {
      // A send still on its way settles first: if it fails, its edits are pending again and go with this flush.
      await patch.idle();
      await flushEdits();
      // Saved to a table whose place the person touched: the phone's position is never attached (the agent marks it).
      if (place && placeTouched.current.has(place.collectionId)) skipLocate(captureId);
      await s.confirm(turnId);
    } catch (e) {
      setProblem((e as Error).message);
      setSaving(false);
    }
  }

  const choices = tableChoices(options);
  const state = shownAgentState(v.agent?.state ?? null, v.speaking);
  const said = lastSaid(v.lines);

  return (
    <View style={styles.wrap} testID="held-voice">
      <HeldHeading text={title} heard={heard} kind={kind} aside={aside} />

      <Distribution
        title="Which app should this go to?"
        probabilities={choices.probabilities}
        chosen={choices.label(place?.collectionId)}
        disabled={!ready || saving}
        onPick={(label) => {
          const o = options.find((x) => x.collectionId === choices.idOf(label));
          if (o) pick(o);
        }}
        testID="held-voice-distribution"
      />

      {place && place.columns.length > 0 ? (
        <EntryFields
          fields={place.columns}
          rows={[draft]}
          editable={ready && !saving}
          onChange={([row]) => edit(row)}
          testID="held-voice-entry"
        />
      ) : null}

      <View style={styles.live}>
        <MicToggle on={v.micOn} disabled={!ready} onPress={() => void s.toggleMic()} testID="held-voice-mic" />
        <Level level={v.micOn ? v.level : 0} testID="held-voice-level" />
        {v.micOn && v.micTrack ? <MicMeter track={v.micTrack} onLevel={s.reportLevel} /> : null}
        <View style={styles.said} accessibilityLiveRegion="polite">
          <Text variant="caption" tone="ink3" testID="held-voice-status">
            {ready ? (state ? HELD_AGENT_STATE_LABEL[state] : "Listening") : "Connecting…"}
          </Text>
          <Text variant="body" numberOfLines={2} testID="held-voice-said">
            {said ? (said.who === "you" ? `“${said.text}”` : said.text) : " "}
          </Text>
        </View>
      </View>

      {problem ? (
        <Text variant="caption" tone="bad" testID="held-voice-problem">
          {problem}
        </Text>
      ) : null}

      <Button
        label={saving ? "Saving…" : place ? label`Save to ${place.app || place.table}` : "Save"}
        // The app or table it is saved to is shown by its own name.
        verbatim
        loading={saving}
        disabled={!ready || !place || saving}
        onPress={() => void save()}
        testID="held-voice-save"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: SPACE.md + 4 },
  live: { flexDirection: "row", alignItems: "center", gap: SPACE.sm + 4 },
  said: { flex: 1, gap: 2 },
});
