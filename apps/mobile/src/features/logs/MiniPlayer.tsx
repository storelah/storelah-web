// An entry's recording as one soft grey pill (web logs/MiniPlayer.tsx): "Play audio", and while it plays, pause with
// the time. Not the accent colour, so it does not read as the sheet's action. No seek track: these recordings are a few
// seconds long.
//
// The audio is GET /api/captures/:id/audio, which needs the session. The native player fetches it itself, so it is
// handed the same headers apiFetch sends (the session Cookie and x-client) with the source. Nothing is fetched until
// the first press (the web's preload="none"). It plays through the silent switch, mixing with other apps, like the
// recorder's idle mode; a recording starting in the dock pauses it and the pill stays off until it ends, and leaving
// the sheet releases the player.
import {
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  type AudioPlayer,
  type AudioSource,
} from "expo-audio";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";

import { routes } from "@storelah/shared/api/routes";

import { IDLE_AUDIO_MODE } from "@/features/capture/recorder-config";
import { API_URL, authHeaders } from "@/lib/api/client";
import { useDockStore } from "@/store/dock";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { onDark, RADII, SPACE, useInk } from "@/ui/tokens";

/** m:ss, as the web player shows it. */
export const clock = (s: number) =>
  Number.isFinite(s) && s > 0 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "0:00";

/** The source for one capture's recording: its URL with the session's headers, for the player to send. */
export async function recordingSource(captureId: string): Promise<AudioSource> {
  const headers: Record<string, string> = {};
  (await authHeaders()).forEach((value, name) => {
    headers[name] = value;
  });
  return { uri: `${API_URL}${routes.captureAudio(captureId)}`, headers };
}

export function MiniPlayer({ captureId }: { captureId: string }) {
  const player = useAudioPlayer(null, { updateInterval: 250 });
  const status = useAudioPlayerStatus(player);
  const [failed, setFailed] = useState(false);
  /** Asking for the source (the cookie from SecureStore) and waiting for the first frames. */
  const [starting, setStarting] = useState(false);
  /** Which press is starting; a later press (a cancel) or leaving makes an earlier one's late play() a no-op. */
  const attempt = useRef(0);
  const sourced = useRef(false);
  // While the dock records, the recording owns the audio session: playing now would go out of the speaker into it.
  const recording = useDockStore((s) => s.phase === "recording");
  // Its pill takes the raised grey on a dark sheet (an entry's detail), the page's grey on a light one.
  const ground = useInk();

  // Started once it plays; given up once the player reports a source it could not load (a 404 for an expired file, a
  // dropped connection). Adjusted while rendering, as React prefers to an effect.
  if (starting && (status.playing || status.error)) setStarting(false);
  const unplayable = failed || !!status.error;
  // A recording starting in the dock takes the audio session: stop talking over it, and drop a start in flight.
  useEffect(
    () =>
      useDockStore.subscribe((s) => {
        if (s.phase !== "recording") return;
        attempt.current += 1;
        setStarting(false);
        pauseQuietly(player);
      }),
    [player],
  );
  useEffect(
    () => () => {
      attempt.current += 1;
    },
    [],
  );

  async function toggle() {
    if (status.playing) {
      player.pause();
      return;
    }
    // A second press while it is still starting gives up on that start (a stalled stream would otherwise keep the
    // spinner up and swallow every later press).
    if (starting) {
      attempt.current += 1;
      pauseQuietly(player, true);
      setStarting(false);
      return;
    }
    if (useDockStore.getState().phase === "recording") return;
    const id = ++attempt.current;
    setStarting(true);
    try {
      if (!sourced.current) {
        const source = await recordingSource(captureId);
        if (id !== attempt.current) return;
        player.replace(source);
        sourced.current = true;
      } else if (status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration - 0.05)) {
        await player.seekTo(0);
      }
      await setAudioModeAsync(IDLE_AUDIO_MODE).catch(() => {});
      // Cancelled meanwhile, or a recording began: never play under it.
      if (id !== attempt.current || useDockStore.getState().phase === "recording") return;
      player.play();
    } catch {
      if (id !== attempt.current) return;
      setFailed(true);
      setStarting(false);
    }
  }

  if (unplayable) {
    return (
      <Text variant="caption" tone="ink3" testID="mini-player-failed">
        The recording could not be played.
      </Text>
    );
  }

  const playing = status.playing;
  // Off is drawn in colour, not opacity (as Button does): the press feedback owns the opacity channel.
  const ink = recording ? "ink3" : "ink2";
  return (
    <PressableScale
      onPress={() => void toggle()}
      accessibilityRole="button"
      accessibilityLabel={playing ? "Pause recording" : "Play recording"}
      accessibilityHint={recording ? "Plays once the new recording ends" : undefined}
      accessibilityState={{ busy: starting, disabled: recording }}
      disabled={recording}
      testID="mini-player"
      style={[styles.pill, { backgroundColor: onDark(ground) ? ground.surface2 : ground.surface }]}
    >
      <View style={styles.glyph}>
        {starting && !playing ? (
          <ActivityIndicator size="small" color={ground.ink3} />
        ) : (
          <Icon name={playing ? "pause" : "play"} size={15} tone={ink} strokeWidth={2} />
        )}
      </View>
      {playing ? (
        <Text variant="label" tone={ink} tabular testID="mini-player-time">
          {clock(status.currentTime)} / {clock(status.duration)}
        </Text>
      ) : (
        <Text variant="label" tone={ink}>
          Play audio
        </Text>
      )}
    </PressableScale>
  );
}

/** Pause if it plays (or, `always`, a start still buffering that does not report playing yet). */
function pauseQuietly(player: AudioPlayer, always = false) {
  try {
    if (always || player.playing) player.pause();
  } catch {
    // Released already: nothing is playing.
  }
}

const styles = StyleSheet.create({
  pill: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    paddingHorizontal: SPACE.md - 2,
    borderRadius: RADII.pill,
    borderCurve: "continuous",
  },
  glyph: { width: 16, height: 16, alignItems: "center", justifyContent: "center" },
});
