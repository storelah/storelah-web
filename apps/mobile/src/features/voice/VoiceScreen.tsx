// The Voice screen (web src/app/(app)/voice, VoiceSession.tsx): start a live session with the ingest agent, talk (or
// type), and watch each entry land with its table and how sure the agent was. Confirm, Undo and Move go back to the
// agent. Needs a build with LiveKit (never Expo Go: it says so instead); a read-only (simulated) session cannot start.
import { useCallback, useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";

import { AGENT_STATE_LABEL, sessionTables, shownAgentState } from "@storelah/shared/voice/session";

import { MAX_TEXT_CHARS } from "@/store/dock";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { Chip, type ChipTone } from "@/ui/Chip";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Screen } from "@/ui/Screen";
import { label } from "@/ui/copy";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, PLACEHOLDER, RADII, SPACE, TYPE } from "@/ui/tokens";

import { Level, MicToggle } from "./controls";
import { IngestEventCard } from "./IngestEventCard";
import { unavailableText, voiceAvailability, type VoiceAvailability } from "./livekit";
import { MicMeter } from "./MicMeter";
import { Transcript } from "./Transcript";
import { useVoiceRoom } from "./useVoiceRoom";
import { VoicePicker } from "./VoicePicker";
import type { VoiceDeps } from "./session";

export function VoiceScreen({
  readOnly,
  availability = voiceAvailability(),
  deps,
}: {
  readOnly: boolean;
  availability?: VoiceAvailability;
  deps?: VoiceDeps;
}) {
  const { session: s, state: v } = useVoiceRoom(deps);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const connected = v.phase === "connected";
  const canAct = connected && v.agent != null && !readOnly;
  const unavailable = unavailableText(availability);
  const tables = sessionTables(v.events);
  const agentState = shownAgentState(v.agent?.state ?? null, v.speaking);
  const status = !connected
    ? null
    : v.agent == null
      ? "Waiting for the agent"
      : agentState
        ? AGENT_STATE_LABEL[agentState]
        : "Joined";
  const tone: ChipTone =
    agentState === "speaking" || agentState === "listening" ? "ok" : agentState === "thinking" ? "warn" : "neutral";
  const phoneVoice = connected && v.agent?.tts === "browser";

  /** Runs an agent action; its error lands in the banner instead of being thrown. */
  const act = useCallback(
    async (fn: () => Promise<void>) => {
      try {
        await fn();
      } catch (e) {
        s.reportError(e);
      }
    },
    [s],
  );
  const onConfirm = useCallback((turnId: string) => act(() => s.confirm(turnId)), [act, s]);
  const onUndo = useCallback((recordId: string) => act(() => s.undo(recordId)), [act, s]);
  const onReassign = useCallback((recordId: string, t: string) => act(() => s.reassign(recordId, t)), [act, s]);

  async function send() {
    const value = text.trim();
    if (!value || !canAct || sending) return;
    setSending(true);
    await act(() => s.submitText(value));
    setText("");
    setSending(false);
  }

  return (
    <Screen testID="voice-screen">
      <Card style={styles.session}>
        {unavailable ? (
          <Banner tone="info" title="Voice isn't available here" message={unavailable} testID="voice-unavailable" />
        ) : (
          <View style={styles.controls}>
            {connected ? (
              <Button label="End Session" variant="secondary" onPress={() => void s.disconnect()} testID="voice-end" />
            ) : (
              <Button
                label="Start Talking"
                loading={v.phase === "connecting"}
                disabled={readOnly}
                onPress={() => void s.connect()}
                testID="voice-start"
              />
            )}
            {connected ? <MicToggle on={v.micOn} onPress={() => void s.toggleMic()} /> : null}
            {connected && v.micOn ? <Level level={v.level} /> : null}
            {connected && v.micOn && v.micTrack ? <MicMeter track={v.micTrack} onLevel={s.reportLevel} /> : null}
            <View style={styles.flex} />
            {status ? (
              <View accessibilityLiveRegion="polite">
                <Chip tone={tone} testID="voice-status">
                  {status}
                </Chip>
              </View>
            ) : null}
          </View>
        )}

        {readOnly ? (
          <Text variant="caption" tone="ink3">
            Read-only while simulating an account: a voice session would write to this workspace.
          </Text>
        ) : !connected && !unavailable ? (
          <Text variant="body" tone="ink2">
            Say an entry, like “forty ringgit petrol” or “ran 5 km this morning”. The agent files it and tells you where
            it went.
          </Text>
        ) : null}

        {v.error ? (
          <Banner tone="bad" title="Voice session" message={v.error} onDismiss={s.clearError} testID="voice-error" />
        ) : null}

        {v.lines.length > 0 ? <Transcript lines={v.lines} /> : null}

        {unavailable ? null : (
          <View style={styles.compose}>
            <TextInput
              value={text}
              onChangeText={setText}
              onSubmitEditing={() => void send()}
              submitBehavior="submit"
              returnKeyType="send"
              enablesReturnKeyAutomatically
              editable={canAct && !sending}
              maxLength={MAX_TEXT_CHARS}
              placeholder={canAct ? "Or type an entry…" : "Start a session to type an entry"}
              placeholderTextColor={PLACEHOLDER}
              accessibilityLabel="Type an entry"
              testID="voice-text"
              style={styles.input}
            />
            <PressableScale
              onPress={() => void send()}
              disabled={!canAct || sending || !text.trim()}
              accessibilityRole="button"
              accessibilityLabel="Send"
              testID="voice-send"
              style={[styles.send, !canAct || !text.trim() ? styles.sendOff : null]}
            >
              <Icon name="send" size={18} tone="onStrong" strokeWidth={1.8} />
            </PressableScale>
          </View>
        )}
      </Card>

      {phoneVoice ? (
        <VoicePicker
          voices={v.voices}
          settings={v.settings}
          samples={v.samples}
          speaking={v.speaking}
          onVoice={s.setVoice}
          onEchoGuard={s.setEchoGuard}
          onStop={s.bargeIn}
        />
      ) : null}

      <View style={styles.entries}>
        <Text variant="heading">{label("This Session")}</Text>
        {v.events.length === 0 ? (
          <Text variant="body" tone="ink3" testID="voice-empty">
            Entries you say or type in this session appear here, with the table they went to.
          </Text>
        ) : (
          v.events.map((e) => (
            <IngestEventCard
              key={`${e.turn_id}:${e.record_id ?? ""}`}
              event={e}
              tables={tables}
              disabled={!canAct}
              onConfirm={onConfirm}
              onUndo={onUndo}
              onReassign={onReassign}
            />
          ))
        )}
      </View>
    </Screen>
  );
}

const INPUT = 44;

const styles = StyleSheet.create({
  session: { gap: SPACE.md, padding: SPACE.md },
  controls: { flexDirection: "row", alignItems: "center", gap: SPACE.sm + 4 },
  flex: { flex: 1 },
  compose: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  input: {
    flex: 1,
    height: INPUT,
    paddingHorizontal: SPACE.md - 2,
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.lineStrong,
    backgroundColor: COLORS.bg,
    color: COLORS.ink,
    fontFamily: FONTS.regular,
    fontSize: TYPE.lg,
  },
  send: {
    width: INPUT,
    height: INPUT,
    borderRadius: INPUT / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.ink,
  },
  sendOff: { backgroundColor: COLORS.lineStrong },
  entries: { gap: SPACE.sm + 4 },
});
